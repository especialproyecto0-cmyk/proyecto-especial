import { BadRequestException } from '@nestjs/common';
import { fork } from 'node:child_process';
import { createReadStream } from 'node:fs';

export const UNREADABLE_FILE = 'No pudimos leer el archivo. Asegúrate de que sea un Excel (.xlsx) o un CSV.';
export const HEAVY_FILE = 'El archivo es demasiado pesado o está dañado: revísalo o pártelo en varios.';

// Cuánto puede usar la lectura de un archivo: memoria del proceso aparte, tiempo
// y cuántos así se leen a la vez en este servidor (cada tipo en su propia fila)
export interface ReadLimits {
  maxMb: number;
  timeoutMs: number;
  parallel?: number;
  // Cuánto puede ocupar un .xlsx ya descomprimido (lo que SheetJS guarda fuera del tope de memoria, ver
  // spreadsheet.worker.ts, hallazgo n.º 120): con margen sobre lo que de verdad cabe en maxMb. Sin decir, 1 GB
  inflateMb?: number;
}
// Las cargas masivas del Admin, con margen: medido, 300 mil filas de 20
// columnas (275 MB) usan 2,9 GB y 94 s; 50 mil filas, 313 MB y 5 s. De a una,
// para no juntar dos archivos gigantes en la memoria del servidor.
export const BULK_LIMITS: ReadLimits = { maxMb: 3072, timeoutMs: 240_000, parallel: 1, inflateMb: 1024 };
// El Excel de «Digitar sin internet» (hasta 3.000 filas y 10 MB; 24 mil filas
// usan 193 MB). En su propia fila: no espera detrás de una carga del Admin.
export const SMALL_LIMITS: ReadLimits = { maxMb: 256, timeoutMs: 20_000, parallel: 2, inflateMb: 128 };

export interface ReadSheetOptions {
  // Esa hoja o error; sin ella, preferSheet si existe, si no la primera
  sheetName?: string;
  preferSheet?: string;
  // 'object': una fila = { columna: valor } (con __rowNum__); 'array': [valor, valor…]
  header?: 'object' | 'array';
  defval?: unknown;
  // Nombres de columna sin espacios de más y sin __rowNum__ (las cargas masivas)
  trimKeys?: boolean;
  limits?: ReadLimits;
}

export interface SheetRead<Row> {
  sheetNames: string[];
  sheetName: string;
  rows: Row[];
}

// Una fila de espera por tipo de lectura: el que termina le pasa su puesto al
// siguiente que espera
interface Lane {
  running: number;
  waiting: Array<() => void>;
}
const lanes = new WeakMap<ReadLimits, Lane>();
async function slot<T>(limits: ReadLimits, task: () => Promise<T>): Promise<T> {
  const lane = lanes.get(limits) ?? { running: 0, waiting: [] };
  lanes.set(limits, lane);
  if (lane.running < (limits.parallel ?? 1)) lane.running += 1;
  else await new Promise<void>((resolve) => lane.waiting.push(resolve));
  try {
    return await task();
  } finally {
    const next = lane.waiting.shift();
    if (next) next();
    else lane.running -= 1;
  }
}

// El proceso aparte: en el servidor, el .js compilado; en las pruebas, el .ts.
// Es un proceso del sistema (no un hilo): su límite de memoria se cumple aunque
// el servidor arranque con otro (--max-old-space-size en NODE_OPTIONS, que a
// un hilo se lo quita).
const WORKER_FILE = new URL(`./spreadsheet.worker.${import.meta.url.endsWith('.ts') ? 'ts' : 'js'}`, import.meta.url);

// Lo que manda el proceso aparte: las filas por partes y al final el resto
type WorkerMessage<Row> =
  | { part: Row[] }
  | { done: Omit<SheetRead<Row>, 'rows'> }
  | { error: 'unreadable' }
  | { error: 'heavy' }
  | { error: 'missing-sheet'; sheetNames: string[] };

// Lo que se lee: el archivo subido (en un temporal en disco, ver shared/upload-file.ts) o un Buffer
export type SheetSource = Buffer | { path?: string; size?: number; buffer?: Buffer } | null | undefined;

// El proceso que lee no recibe las variables del servidor (las llaves de la base, de Amazon y del
// pase): solo lo que necesita para correr y para las fechas. Si algún día una falla de la librería
// dejara correr código ahí, no tendría nada que llevarse (observación del área 5 de la auditoría).
const WORKER_ENV_KEYS = ['PATH', 'TZ', 'LANG', 'LC_ALL', 'NODE_ENV'];
export function workerEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { NODE_OPTIONS: '' };
  for (const key of WORKER_ENV_KEYS) if (env[key] !== undefined) out[key] = env[key];
  return out;
}

// Lee un Excel o CSV subido en un proceso aparte (ver spreadsheet.worker.ts):
// un archivo hecho a propósito no puede colgar ni alterar el servidor. Si no
// se puede leer: 400 con un mensaje claro. El archivo en disco le llega al
// proceso por partes, sin pasar entero por la memoria del servidor.
export function readSheet<Row = Record<string, unknown>>(source: SheetSource, options: ReadSheetOptions = {}): Promise<SheetRead<Row>> {
  const buffer = Buffer.isBuffer(source) ? source : source?.buffer;
  const path = !Buffer.isBuffer(source) && source?.path ? source.path : null;
  const empty = path ? source && !Buffer.isBuffer(source) && source.size === 0 : !buffer?.length;
  if (empty) return Promise.reject(new BadRequestException(UNREADABLE_FILE));
  const { limits = BULK_LIMITS, header = 'object', ...rest } = options;
  return slot(
    limits,
    () =>
      new Promise<SheetRead<Row>>((resolve, reject) => {
        const child = fork(WORKER_FILE, [], {
          execArgv: [`--max-old-space-size=${limits.maxMb}`],
          env: workerEnv(),
          serialization: 'advanced',
          stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
        });
        let settled = false;
        const file = path ? createReadStream(path) : null;
        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          file?.destroy();
          fn();
          if (child.exitCode === null) child.kill('SIGKILL');
        };
        // Se pasó del tiempo (o de memoria: el proceso se cae solo) → demasiado pesado
        const timer = setTimeout(() => finish(() => reject(new BadRequestException(HEAVY_FILE))), limits.timeoutMs);
        const rows: Row[] = [];
        child.on('message', (message: WorkerMessage<Row>) => {
          if ('part' in message) {
            for (const row of message.part) rows.push(row);
            return;
          }
          finish(() => {
            if ('done' in message) resolve({ ...message.done, rows });
            else if (message.error === 'missing-sheet') reject(new BadRequestException(`La hoja "${options.sheetName}" no existe en este archivo`));
            else if (message.error === 'heavy') reject(new BadRequestException(HEAVY_FILE));
            else reject(new BadRequestException(UNREADABLE_FILE));
          });
        });
        child.once('error', () => finish(() => reject(new BadRequestException(UNREADABLE_FILE))));
        // Terminó sin responder todo (ej. sin memoria) → demasiado pesado. Con
        // 'close' (no 'exit'): ya llegó todo lo que alcanzó a mandar.
        child.once('close', () => finish(() => reject(new BadRequestException(HEAVY_FILE))));
        // Si se cae antes de recibir todo el archivo, lo responde 'close'
        child.stdin?.on('error', () => undefined);
        child.send({ header, ...rest, inflateMb: limits.inflateMb ?? 1024 });
        if (file) {
          // No se pudo abrir el temporal (se borró, sin permiso): como un archivo que no se lee
          file.once('error', () => finish(() => reject(new BadRequestException(UNREADABLE_FILE))));
          if (child.stdin) file.pipe(child.stdin);
        } else child.stdin?.end(buffer);
      }),
  );
}
