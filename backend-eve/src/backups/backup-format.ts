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
  // Si tenía el cruce con el censo (punto 67). Los respaldos de antes no lo traen: con censo.
  censusEnabled?: boolean;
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
  // Amazon recién cuando este respaldo vence; ver BackupsService.prune).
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
export const GLOBAL_BACKUP_TABLES = ['voting_places', 'census_extra_records', 'neighborhoods'];

export const controlLine = (obj: object) => `#${JSON.stringify(obj)}\n`;

// Las filas de una tanda, juntas en pedazos de hasta ~max letras (cada uno termina en salto de línea), para pasárselas
// al compresor. Juntar la tanda entera en un solo texto fallaba con filas enormes (una nota de varios MB, que en la
// base casi no pesa): pasaba el largo máximo de un texto y con eso fallaba el respaldo y todo borrado que lo pide
// (tanda A2, hallazgo n.º 165).
export function* rowPieces(rows: Iterable<string>, max = 1_000_000): Generator<string> {
  let piece: string[] = [];
  let size = 0;
  for (const row of rows) {
    piece.push(row);
    size += row.length + 1;
    if (size >= max) {
      yield `${piece.join('\n')}\n`;
      piece = [];
      size = 0;
    }
  }
  if (piece.length > 0) yield `${piece.join('\n')}\n`;
}

// Nombre de cada respaldo (su carpeta en Amazon y el archivo al bajarlo):
// fecha y hora de COLOMBIA, de qué tipo es y de qué campaña, para
// reconocerlo de un vistazo — también desde la consola de Amazon, si en una
// emergencia la app no abre. Ordenados por nombre quedan por fecha.
//   2026-10-11_15-59-13_antes-de-cambio_campana-principal_5aae
// Los de antes (20261011-205913-manual-5aae, en hora UTC) siguen sirviendo.
const KIND_SLUG = { auto: 'automatico', manual: 'manual', before: 'antes-de-cambio', subido: 'subido' } as const;
const COLOMBIA_OFFSET_MS = 5 * 3600 * 1000; // Colombia no cambia de hora: siempre UTC-5

export function backupScopeSlug(campaignNames: string[] | 'all'): string {
  if (campaignNames === 'all') return 'todas';
  if (campaignNames.length !== 1) return `${campaignNames.length}-campanas`;
  return (
    campaignNames[0]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30)
      .replace(/-+$/, '') || 'campana'
  );
}

export function newBackupId(
  kind: BackupKind | 'subido',
  scope: string = 'todas',
  now = new Date(),
): string {
  const local = new Date(now.getTime() - COLOMBIA_OFFSET_MS).toISOString();
  const stamp = `${local.slice(0, 10)}_${local.slice(11, 19).replace(/:/g, '-')}`;
  return `${stamp}_${KIND_SLUG[kind]}_${scope}_${randomBytes(2).toString('hex')}`;
}

const OLD_ID = /^(\d{8})-(\d{6})-(auto|manual|before|subido)-[0-9a-f]{4}$/;
const NEW_ID =
  /^(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})_(automatico|manual|antes-de-cambio|subido)_[a-z0-9-]{1,40}_[0-9a-f]{4}$/;

export const BACKUP_ID_PATTERN = {
  test: (id: string) => OLD_ID.test(id) || NEW_ID.test(id),
};

// ¿Es uno que se subió desde el computador (vive aparte unas horas)?
export function isUploadedBackupId(id: string): boolean {
  return OLD_ID.exec(id)?.[3] === 'subido' || NEW_ID.exec(id)?.[3] === 'subido';
}

// Cuándo se creó, según el nombre (null si no es un nombre de respaldo).
export function backupIdTime(id: string): number | null {
  const old = OLD_ID.exec(id);
  if (old) {
    const [d, t] = [old[1], old[2]];
    return Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}Z`);
  }
  const m = NEW_ID.exec(id);
  if (!m) return null;
  return Date.parse(`${m[1]}T${m[2].replace(/-/g, ':')}Z`) + COLOMBIA_OFFSET_MS;
}

// Nombre del archivo al bajarlo al computador.
export function backupFileName(id: string, createdAt: string): string {
  if (NEW_ID.test(id)) return `EVE_${id}.gz`;
  const local = new Date(new Date(createdAt).getTime() - COLOMBIA_OFFSET_MS).toISOString();
  return `respaldo-eve-${local.slice(0, 10)}-${local.slice(11, 13)}${local.slice(14, 16)}.gz`;
}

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

// ---- Cuáles se guardan y cuáles se borran ----

export const KEEP_AUTO = 14; // los últimos 14 de cada noche (dos semanas)
export const KEEP_OTHER_DAYS = 30; // los manuales y los de "antes de…", 30 días
export const KEEP_OTHER_MAX = 60; // …pero no más de 60

const DAY_MS = 24 * 3600 * 1000;

// El último automático que tenía datos se guarda siempre: si un día la base
// queda vacía y nadie lo nota, los de cada noche (vacíos) no se llevan el
// último bueno.
function lastAutoWithData(autoNewestFirst: BackupMeta[]): BackupMeta | undefined {
  return autoNewestFirst.find((b) => b.campaigns.some((c) => c.affiliates > 0));
}

const newestFirst = (list: BackupMeta[]) =>
  [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export function backupsToPrune(
  list: BackupMeta[],
  now = new Date(),
): BackupMeta[] {
  const sorted = newestFirst(list);
  const auto = sorted.filter((b) => b.kind === 'auto');
  const other = sorted.filter((b) => b.kind !== 'auto');
  const limit = now.getTime() - KEEP_OTHER_DAYS * DAY_MS;
  const lastWithData = lastAutoWithData(auto);
  // El de antes de eliminar una campaña no cuenta para el tope de 60: aunque
  // haya muchos «antes de…», se guarda sus 30 días (es la única forma de
  // traerla de vuelta, y al vencer se llevan sus fotos).
  // El tope de 60 es por dueño: los «antes de…» de una campaña cuentan solo
  // contra los de esa campaña, así una campaña no puede empujar fuera los de
  // otra (hallazgo n.º 41); los del Super Admin, entre ellos.
  // Hallazgo n.º 80: con muchos «antes de…» seguidos, un Admin con el código podía empujar fuera del tope el de antes
  // de «Borrar TODO», y la campaña ya no se recuperaba desde ahí. Ahora el más completo de cada campaña (el de más
  // afiliados y el más pesado) tampoco cuenta para el tope: se guarda sus 30 días.
  const fullest = fullestBefore(other);
  const seen = new Map<string, number>();
  const overCap = new Set(
    other.filter((b) => {
      const owner = capOwner(b);
      const position = seen.get(owner) ?? 0;
      seen.set(owner, position + 1);
      return position >= KEEP_OTHER_MAX && !b.deletedCampaignId && !fullest.has(b);
    }),
  );
  return [
    ...auto.slice(KEEP_AUTO).filter((b) => b !== lastWithData),
    ...other.filter(
      (b) => overCap.has(b) || new Date(b.createdAt).getTime() < limit,
    ),
  ];
}

// De cada campaña, sus «antes de…» más completos: el de más afiliados y el más pesado
function fullestBefore(list: BackupMeta[]): Set<BackupMeta> {
  const most = new Map<string, BackupMeta>();
  const heaviest = new Map<string, BackupMeta>();
  for (const b of list) {
    if (b.kind !== 'before' || b.campaigns.length !== 1) continue;
    const owner = capOwner(b);
    const m = most.get(owner);
    if (!m || b.campaigns[0].affiliates > m.campaigns[0].affiliates) most.set(owner, b);
    const h = heaviest.get(owner);
    if (!h || b.bytes > h.bytes) heaviest.set(owner, b);
  }
  return new Set([...most.values(), ...heaviest.values()]);
}

// De quién es un respaldo para el tope: el «antes de…» de una sola campaña es
// de esa campaña; los demás (a mano, de todas), del Super Admin.
export function capOwner(b: BackupMeta): string {
  return b.kind === 'before' && b.campaigns.length === 1
    ? `campaña ${b.campaigns[0].id}`
    : 'plataforma';
}

// Al quitar un respaldo (vencido o a mano): si era la última forma de traer de
// vuelta una campaña eliminada, sus fotos se van con él (devuelve cuál). Una
// copia subida no cuenta (el guardado sigue), ni uno mientras quede otro
// respaldo con esa campaña adentro (hallazgo n.º 44).
export function photosGoneWith(
  removed: BackupMeta,
  remaining: BackupMeta[],
): number | null {
  const id = removed.deletedCampaignId;
  if (!id || isUploadedBackupId(removed.id)) return null;
  const stillThere = remaining.some(
    (b) =>
      b.id !== removed.id &&
      (b.deletedCampaignId === id || b.campaigns.some((c) => c.id === id)),
  );
  return stillThere ? null : id;
}

// Hasta cuándo queda cada uno (para mostrarlo en la lista), con las mismas
// reglas de backupsToPrune. Los de cada noche: el que está de i-ésimo sale
// cuando llegan 14 - i nuevos (uno por noche), contando desde el más nuevo.
// Los demás: 30 días. lastWithData: el último automático con datos, que no se
// borra solo mientras siga siéndolo (expiresAt null).
export function backupExpiry(
  list: BackupMeta[],
): Map<string, { expiresAt: string | null; lastWithData: boolean }> {
  const sorted = newestFirst(list);
  const auto = sorted.filter((b) => b.kind === 'auto');
  const lastWithData = lastAutoWithData(auto);
  const out = new Map<
    string,
    { expiresAt: string | null; lastWithData: boolean }
  >();
  const newestAuto = auto[0] ? new Date(auto[0].createdAt).getTime() : 0;
  auto.forEach((b, i) => {
    const kept = b === lastWithData;
    out.set(b.id, {
      expiresAt: kept
        ? null
        : new Date(newestAuto + Math.max(0, KEEP_AUTO - i) * DAY_MS).toISOString(),
      lastWithData: kept,
    });
  });
  for (const b of sorted.filter((m) => m.kind !== 'auto')) {
    out.set(b.id, {
      expiresAt: new Date(
        new Date(b.createdAt).getTime() + KEEP_OTHER_DAYS * DAY_MS,
      ).toISOString(),
      lastWithData: false,
    });
  }
  return out;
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

// El texto de un error, venga de donde venga (algunas librerías rechazan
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

// El número de cada campaña de un respaldo: un entero de 1 a MAX_CAMPAIGN_NUMBER, sin repetirse, y su tipo, uno de
// los que hay. Un archivo alterado con la campaña n.º 0, un negativo o uno enorme se subía y, al restaurarlo, dejaba
// una campaña a medias en la lista: el Super Admin ya no veía sus campañas y el Admin de una campaña nueva no entraba
// (por validar n.º 5 de la fase 4). Ninguna instalación de EVE llega a un millón de campañas.
export const MAX_CAMPAIGN_NUMBER = 1_000_000;
const CAMPAIGN_KINDS = ['concejal', 'edil'];

export function isCampaignNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_CAMPAIGN_NUMBER;
}

export const WRONG_CAMPAIGN_NUMBER = 'El respaldo trae un número de campaña que no es válido: no se puede usar';

function assertSaneCampaigns(header: BackupHeader, tables: TableHeader[]) {
  const campaigns: unknown = header.campaigns;
  if (!Array.isArray(campaigns)) throw new BackupFormatError(WRONG_CAMPAIGN_NUMBER);
  const ids = campaigns.map((c: { id?: unknown } | null) => c?.id);
  if (!ids.every(isCampaignNumber) || new Set(ids).size !== ids.length) throw new BackupFormatError(WRONG_CAMPAIGN_NUMBER);
  if (campaigns.some((c: { type?: unknown }) => c.type !== undefined && !(typeof c.type === 'string' && CAMPAIGN_KINDS.includes(c.type))))
    throw new BackupFormatError('El respaldo trae una campaña de un tipo que no existe: no se puede usar');
  // Cada tabla, de lo compartido o de una de sus campañas
  const known = new Set<unknown>(ids);
  if (tables.some((t) => t.section !== 'global' && !known.has(t.section))) throw new BackupFormatError(WRONG_CAMPAIGN_NUMBER);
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
  assertSaneCampaigns(header, tables);
  return { header, tables, rows: total };
}
