import { randomBytes } from 'node:crypto';
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';

// Formato de un respaldo de EVE: un archivo .gz con una línea por cosa.
//   #{"header": {...}}                 qué es, de cuándo, qué campañas trae
//   #{"table": {...}}                  empieza una tabla (de dónde, columnas, filas)
//   {"cedula": "...", ...}             cada fila, tal cual la entrega Postgres (row_to_json)
//   #{"end": {...}}                    se terminó bien (si falta, el archivo está cortado)
// Las líneas de control empiezan con "#" y las filas con "{": así nunca se
// confunde una fila con una línea de control, tenga las columnas que tenga.

export const BACKUP_FORMAT = 'eve-respaldo';
export const BACKUP_VERSION = 1;

// auto = el de cada noche; manual = "Hacer respaldo ahora"; before = el que
// se guarda solo, justo antes de una acción que borra o reemplaza datos.
export type BackupKind = 'auto' | 'manual' | 'before';

export interface BackupCampaignInfo {
  id: number;
  name: string;
  type: string;
  active: boolean;
  securityCode: string | null;
  createdAt: string;
  counts: {
    coordinators: number;
    leaders: number;
    affiliates: number;
    users: number;
  };
}

export interface BackupHeader {
  format: typeof BACKUP_FORMAT;
  version: number;
  id: string;
  createdAt: string;
  kind: BackupKind;
  reason: string | null;
  by: string | null;
  // 'all' = todas las campañas + lo compartido; 'campaigns' = solo las de la lista.
  scope: 'all' | 'campaigns';
  campaigns: BackupCampaignInfo[];
  // Si se guardó antes de eliminar una campaña: cuál (sus fotos se borran de
  // Cloudinary recién cuando este respaldo vence; ver BackupsService.prune).
  deletedCampaignId?: number;
}

// section: 'global' = lo compartido (puestos, registros a mano del censo);
// un número = el id de la campaña.
export interface TableHeader {
  section: 'global' | number;
  name: string;
  columns: string[];
  rows: number;
}

export interface BackupEnd {
  tables: number;
  rows: number;
}

// Lo que se guarda junto a cada respaldo para listarlo sin abrirlo.
export interface BackupMeta {
  id: string;
  createdAt: string;
  kind: BackupKind;
  reason: string | null;
  by: string | null;
  scope: 'all' | 'campaigns';
  campaigns: Array<{ id: number; name: string; affiliates: number }>;
  deletedCampaignId?: number;
  bytes: number;
  parts: number;
}

// Lo compartido entre campañas que va en el respaldo. El censo nacional NO:
// son millones de filas que salen tal cual del archivo oficial (se vuelve a
// importar desde Super Admin → Censo). Los puestos sí (tienen la ubicación
// ya buscada en el mapa) y los registros del censo hechos a mano también.
export const GLOBAL_BACKUP_TABLES = ['voting_places', 'census_extra_records'];

export const controlLine = (obj: object) => `#${JSON.stringify(obj)}\n`;

export function newBackupId(kind: BackupKind, now = new Date()): string {
  const stamp = now
    .toISOString()
    .slice(0, 19)
    .replace(/[-:]/g, '')
    .replace('T', '-');
  return `${stamp}-${kind}-${randomBytes(2).toString('hex')}`;
}

export const BACKUP_ID_PATTERN =
  /^\d{8}-\d{6}-(auto|manual|before|subido)-[0-9a-f]{4}$/;

export function metaFromHeader(
  header: BackupHeader,
  bytes: number,
  parts: number,
): BackupMeta {
  return {
    id: header.id,
    createdAt: header.createdAt,
    kind: header.kind,
    reason: header.reason,
    by: header.by,
    scope: header.scope,
    campaigns: header.campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      affiliates: c.counts.affiliates,
    })),
    ...(header.deletedCampaignId
      ? { deletedCampaignId: header.deletedCampaignId }
      : {}),
    bytes,
    parts,
  };
}

// Partes de a lo sumo partSize bytes (Cloudinary no recibe archivos de más
// de 10 MB en el plan gratis). Pegadas en orden vuelven a ser el archivo.
export function splitIntoParts(buffer: Buffer, partSize: number): Buffer[] {
  if (buffer.length === 0) return [buffer];
  const parts: Buffer[] = [];
  for (let start = 0; start < buffer.length; start += partSize)
    parts.push(buffer.subarray(start, start + partSize));
  return parts;
}

// ---- Cuáles se guardan y cuáles se borran ----

export const KEEP_AUTO = 14; // los últimos 14 de cada noche (dos semanas)
export const KEEP_OTHER_DAYS = 30; // los manuales y los de "antes de…", 30 días
export const KEEP_OTHER_MAX = 60; // …pero no más de 60

export function backupsToPrune(
  list: BackupMeta[],
  now = new Date(),
): BackupMeta[] {
  const newestFirst = [...list].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const auto = newestFirst.filter((b) => b.kind === 'auto');
  const other = newestFirst.filter((b) => b.kind !== 'auto');
  const limit = now.getTime() - KEEP_OTHER_DAYS * 24 * 3600 * 1000;
  // El último automático que tenía datos se guarda siempre: si un día la base
  // queda vacía y nadie lo nota, los de cada noche (vacíos) no se llevan el
  // último bueno.
  const lastWithData = auto.find((b) =>
    b.campaigns.some((c) => c.affiliates > 0),
  );
  return [
    ...auto.slice(KEEP_AUTO).filter((b) => b !== lastWithData),
    ...other.filter(
      (b, i) => i >= KEEP_OTHER_MAX || new Date(b.createdAt).getTime() < limit,
    ),
  ];
}

// ---- El de cada noche ----

// Colombia no cambia de hora: siempre UTC-5.
export const bogotaHour = (d: Date) => (d.getUTCHours() + 24 - 5) % 24;

// ¿Toca hacer el de esta noche? Se revisa cada hora: de 2 a 5 de la mañana
// si el último tiene más de 18 horas; a cualquier hora si ya pasó un día
// entero sin respaldo (ej. el servidor estuvo apagado en la madrugada).
export function nightlyDue(
  lastAutoAt: string | null,
  now = new Date(),
): boolean {
  if (!lastAutoAt) return true;
  const hours = (now.getTime() - new Date(lastAutoAt).getTime()) / 3_600_000;
  if (hours >= 24) return true;
  const h = bogotaHour(now);
  return hours >= 18 && h >= 2 && h <= 5;
}

// ---- Orden de las tablas ----

// Primero las tablas de las que dependen otras (ej. persons antes que
// leaders, leaders antes que affiliates): así, al restaurar en ese mismo
// orden, cada fila encuentra a quién apunta. Las que no dependen de nada
// conservan el orden en que vinieron.
export function orderByDependencies(
  tables: string[],
  dependsOn: Array<{ table: string; on: string }>,
): string[] {
  const pending = new Set(tables);
  const ordered: string[] = [];
  while (pending.size > 0) {
    const ready = [...pending].filter(
      (t) =>
        !dependsOn.some(
          (d) => d.table === t && d.on !== t && pending.has(d.on),
        ),
    );
    // Un ciclo (no debería haber): se agregan tal cual para no quedarse dando vueltas.
    const next = ready.length > 0 ? ready : [...pending];
    for (const t of tables) {
      if (!next.includes(t) || !pending.has(t)) continue;
      ordered.push(t);
      pending.delete(t);
    }
  }
  return ordered;
}

// ---- Leer un respaldo ----

export type BackupLine =
  | { kind: 'header'; header: BackupHeader }
  | { kind: 'table'; table: TableHeader }
  | { kind: 'row'; json: string }
  | { kind: 'end'; end: BackupEnd };

export class BackupFormatError extends Error {}

// El texto de un error, venga de donde venga (el SDK de Cloudinary rechaza
// con { error: { message } }, no con un Error).
export function errorText(err: unknown): string {
  const e = err as { message?: unknown; error?: { message?: unknown } } | null;
  const text = e?.message ?? e?.error?.message;
  return typeof text === 'string' && text ? text : String(err);
}

// Recorre el archivo línea por línea, sin cargarlo descomprimido en memoria.
export async function* readBackup(buffer: Buffer): AsyncGenerator<BackupLine> {
  if (buffer.length < 2 || buffer[0] !== 0x1f || buffer[1] !== 0x8b) {
    throw new BackupFormatError(
      'Ese archivo no es un respaldo de EVE (no está comprimido como .gz)',
    );
  }
  const lines = createInterface({
    input: Readable.from([buffer]).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  let first = true;
  try {
    for await (const line of lines) {
      if (line === '') continue;
      if (line[0] === '{') {
        if (first)
          throw new BackupFormatError('Ese archivo no es un respaldo de EVE');
        yield { kind: 'row', json: line };
        continue;
      }
      if (line[0] !== '#')
        throw new BackupFormatError(
          'El respaldo tiene una línea que no se entiende',
        );
      const obj = JSON.parse(line.slice(1)) as {
        header?: BackupHeader;
        table?: TableHeader;
        end?: BackupEnd;
      };
      if (first) {
        if (!obj.header || obj.header.format !== BACKUP_FORMAT)
          throw new BackupFormatError('Ese archivo no es un respaldo de EVE');
        if (obj.header.version > BACKUP_VERSION) {
          throw new BackupFormatError(
            'Ese respaldo es de una versión más nueva de EVE; actualiza la app antes de restaurarlo',
          );
        }
        first = false;
        yield { kind: 'header', header: obj.header };
      } else if (obj.table) yield { kind: 'table', table: obj.table };
      else if (obj.end) yield { kind: 'end', end: obj.end };
    }
  } catch (err) {
    if (err instanceof BackupFormatError) throw err;
    throw new BackupFormatError(
      `El respaldo está dañado o incompleto (${(err as Error).message})`,
    );
  }
  if (first) throw new BackupFormatError('El respaldo está vacío');
}

export interface BackupSummary {
  header: BackupHeader;
  tables: TableHeader[];
  rows: number;
}

// Lee el respaldo completo y comprueba que esté entero: que cada tabla tenga
// las filas que dice y que termine con la marca de fin.
export async function inspectBackup(buffer: Buffer): Promise<BackupSummary> {
  let header: BackupHeader | null = null;
  const tables: TableHeader[] = [];
  let current: TableHeader | null = null;
  let seen = 0;
  let total = 0;
  let ended = false;
  const closeTable = () => {
    if (current && seen !== current.rows) {
      throw new BackupFormatError(
        `El respaldo está incompleto: a la tabla ${current.name} le faltan filas`,
      );
    }
  };
  for await (const line of readBackup(buffer)) {
    if (line.kind === 'header') header = line.header;
    else if (line.kind === 'table') {
      closeTable();
      current = line.table;
      tables.push(current);
      seen = 0;
    } else if (line.kind === 'row') {
      if (!current)
        throw new BackupFormatError('El respaldo tiene filas sin tabla');
      seen++;
      total++;
    } else {
      closeTable();
      current = null;
      ended = true;
    }
  }
  if (!header || !ended)
    throw new BackupFormatError(
      'El respaldo está incompleto (el archivo se cortó)',
    );
  return { header, tables, rows: total };
}
