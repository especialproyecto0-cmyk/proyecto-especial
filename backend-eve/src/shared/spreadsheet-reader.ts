import { BadRequestException } from '@nestjs/common';
import { fork } from 'node:child_process';

export const UNREADABLE_FILE = 'No pudimos leer el archivo. Asegúrate de que sea un Excel (.xlsx) o un CSV.';
export const HEAVY_FILE = 'El archivo es demasiado pesado o está dañado: revísalo o pártelo en varios.';

// Cuánto puede usar la lectura de un archivo: memoria del proceso aparte y tiempo
export interface ReadLimits {
  maxMb: number;
  timeoutMs: number;
}
// Las cargas masivas del Admin (hasta ~100 mil filas)
export const BULK_LIMITS: ReadLimits = { maxMb: 768, timeoutMs: 90_000 };
// El Excel de «Digitar sin internet» (hasta 3.000 filas y 10 MB)
export const SMALL_LIMITS: ReadLimits = { maxMb: 256, timeoutMs: 20_000 };

export interface ReadSheetOptions {
  // Esa hoja o error; sin ella, preferSheet si existe, si no la primera
  sheetName?: string;
  preferSheet?: string;
  // 'object': una fila = { columna: valor } (con __rowNum__); 'array': [valor, valor…]
  header?: 'object' | 'array';
  defval?: unknown;
  limits?: ReadLimits;
}

export interface SheetRead<Row> {
  sheetNames: string[];
  sheetName: string;
  rows: Row[];
}

// Cuántos archivos se leen a la vez en este servidor (cada uno con su memoria aparte)
const MAX_PARALLEL = 2;
let running = 0;
const waiting: Array<() => void> = [];
async function slot<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await task();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

// El proceso aparte: en el servidor, el .js compilado; en las pruebas, el .ts.
// Es un proceso del sistema (no un hilo): su límite de memoria se cumple aunque
// el servidor arranque con otro (--max-old-space-size en NODE_OPTIONS, que a
// un hilo se lo quita).
const WORKER_FILE = new URL(`./spreadsheet.worker.${import.meta.url.endsWith('.ts') ? 'ts' : 'js'}`, import.meta.url);

type WorkerResult<Row> = SheetRead<Row> | { error: 'unreadable' } | { error: 'missing-sheet'; sheetNames: string[] };

// Lee un Excel o CSV subido en un proceso aparte (ver spreadsheet.worker.ts):
// un archivo hecho a propósito no puede colgar ni alterar el servidor. Si no
// se puede leer: 400 con un mensaje claro.
export function readSheet<Row = Record<string, unknown>>(buffer: Buffer | undefined, options: ReadSheetOptions = {}): Promise<SheetRead<Row>> {
  if (!buffer?.length) return Promise.reject(new BadRequestException(UNREADABLE_FILE));
  const { limits = BULK_LIMITS, header = 'object', ...rest } = options;
  return slot(
    () =>
      new Promise<SheetRead<Row>>((resolve, reject) => {
        const child = fork(WORKER_FILE, [], {
          execArgv: [`--max-old-space-size=${limits.maxMb}`],
          env: { ...process.env, NODE_OPTIONS: '' },
          serialization: 'advanced',
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        });
        let settled = false;
        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn();
          if (child.exitCode === null) child.kill('SIGKILL');
        };
        // Se pasó del tiempo (o de memoria: el proceso se cae solo) → demasiado pesado
        const timer = setTimeout(() => finish(() => reject(new BadRequestException(HEAVY_FILE))), limits.timeoutMs);
        child.once('message', (result: WorkerResult<Row>) =>
          finish(() => {
            if (!('error' in result)) resolve(result);
            else if (result.error === 'missing-sheet') reject(new BadRequestException(`La hoja "${options.sheetName}" no existe en este archivo`));
            else reject(new BadRequestException(UNREADABLE_FILE));
          }),
        );
        child.once('error', () => finish(() => reject(new BadRequestException(UNREADABLE_FILE))));
        child.once('exit', () => finish(() => reject(new BadRequestException(HEAVY_FILE))));
        child.send({ buffer, header, ...rest });
      }),
  );
}
