// «Historial» de lo delicado de cada campaña (docs/contexto.md, punto 11; ADR 0012): quién descargó,
// borró, pasó o cambió permisos, cuándo y desde qué equipo. Aquí, lo que no toca la base: qué se
// anota y con qué palabras, para que las pruebas lo puedan revisar sin servidor.
//
// Nunca se guardan cédulas, celulares ni direcciones: solo cuántos, qué columnas, nombres de usuarios
// y de archivos. Por si algo se cuela, cualquier número de 6 cifras o más seguidas se tapa.

export type SensitiveKind = 'descarga' | 'borrado' | 'traspaso' | 'cuenta' | 'config' | 'soporte';
export const KINDS: SensitiveKind[] = ['descarga', 'borrado', 'traspaso', 'cuenta', 'config', 'soporte'];

export const KIND_TEXT: Record<SensitiveKind, string> = {
  descarga: 'Descarga',
  borrado: 'Borrado',
  traspaso: 'Traspaso',
  cuenta: 'Cuenta o permiso',
  config: 'Configuración',
  soporte: 'Soporte',
};

export const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  viewer: 'Visor',
  coordinator: 'Coordinador',
  leader: 'Líder',
  reviewer: 'Revisor de fotos',
  pedagogo: 'Pedagogo de Líderes',
  pedagogo_afiliados: 'Pedagogo de Afiliados',
  llamador: 'Llamador',
  digitador: 'Digitador',
  ayudante: 'Ayudante',
  visor_aux: 'Auxiliar del Visor',
  encargado_punto: 'Encargado de punto',
  superadmin: 'Super Admin',
};

const ROLE_PLURAL: Record<string, string> = {
  admin: 'admins',
  supervisor: 'supervisores',
  viewer: 'visores',
  coordinator: 'coordinadores',
  leader: 'líderes',
  reviewer: 'revisores de fotos',
  pedagogo: 'pedagogos de líderes',
  pedagogo_afiliados: 'pedagogos de afiliados',
  llamador: 'llamadores',
  digitador: 'digitadores',
  ayudante: 'ayudantes',
  visor_aux: 'auxiliares del Visor',
  encargado_punto: 'encargados de punto',
};

export const roleLabel = (role: string | null | undefined) => (role ? (ROLE_LABEL[role] ?? role) : '');
export const rolePlural = (role: string | null | undefined, n: number) =>
  n === 1 ? roleLabel(role).toLowerCase() : role ? (ROLE_PLURAL[role] ?? role) : 'cuentas';

export type Fact = { k: string; v: string };

export interface SensitiveInput {
  kind: SensitiveKind;
  title: string;
  people?: number | null;
  hasPhone?: boolean;
  hasAddress?: boolean;
  hasPasswords?: boolean;
  tags?: Array<string | null | undefined | false>;
  facts?: Array<[string, string | null | undefined] | Fact>;
  fileName?: string | null;
}

export interface CleanEntry {
  kind: SensitiveKind;
  title: string;
  people: number | null;
  hasPhone: boolean;
  hasAddress: boolean;
  hasPasswords: boolean;
  tags: string[];
  facts: Fact[];
  fileName: string | null;
}

// 12430 → "12.430" (igual en todos los servidores, sin depender del idioma de la máquina)
export const es = (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// Cédulas, celulares y cualquier número largo: tapados
export const hideNumbers = (text: string) => text.replace(/\d{6,}/g, '…');

const oneLine = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
// Nunca medio emoji: el Historial se guarda en jsonb, que no acepta un pedazo suelto de un emoji, y la fila se perdía
// entera (un nombre de 399 letras y un emoji dejaba un traspaso sin rastro, hallazgo n.º 108)
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const cut = (v: unknown, max: number): string => {
  let text = hideNumbers(oneLine(v)).slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
  return text.replace(LONE_SURROGATE, '\uFFFD');
};

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.trunc(v), 100_000_000) : null);

export function cleanEntry(input: SensitiveInput): CleanEntry | null {
  if (!input || !KINDS.includes(input.kind)) return null;
  const title = cut(input.title, 200);
  if (!title) return null;
  const facts: Fact[] = [];
  for (const f of input.facts ?? []) {
    const [k, v] = Array.isArray(f) ? f : [f?.k, f?.v];
    const key = cut(k, 40);
    const value = cut(v, 400);
    if (key && value) facts.push({ k: key, v: value });
    if (facts.length >= 12) break;
  }
  const tags = [...new Set((input.tags ?? []).map((t) => cut(t, 60)).filter(Boolean))].slice(0, 8);
  return {
    kind: input.kind,
    title,
    people: count(input.people),
    hasPhone: input.hasPhone === true,
    hasAddress: input.hasAddress === true,
    hasPasswords: input.hasPasswords === true,
    tags,
    facts,
    fileName: cut(input.fileName, 200) || null,
  };
}

// ['Ana Torres', 'Luis Herrera'] de 3 → "Ana Torres, Luis Herrera y 1 más"
export function namesText(names: string[], total = names.length): string {
  const shown = names.filter(Boolean);
  const rest = Math.max(0, total - shown.length);
  if (shown.length === 0) return total > 0 ? `${es(total)} ${total === 1 ? 'persona' : 'personas'}` : '';
  if (rest > 0) return `${shown.join(', ')} y ${es(rest)} más`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(', ')} y ${shown[shown.length - 1]}`;
}

// ---- Descargas, impresiones y «Compartir» (desde la vista previa de la app) ----

export type ExportAction = 'descargar' | 'imprimir' | 'compartir';
const VERB: Record<ExportAction, string> = { descargar: 'Descargó', imprimir: 'Imprimió', compartir: 'Compartió' };
const PHONE = /celular|tel[eé]fono|whats ?app|m[oó]vil/i;
// La dirección de la persona (la del puesto de votación no cuenta)
const ADDRESS = /direcci[oó]n(?!.*puesto)/i;
const PASSWORD = /clave|contrase[nñ]a/i;
const PEOPLE = /c[eé]dula|nombre/i;

// "General_de_Afiliados_2026-11-14.xlsx" → "General de Afiliados"; "afiliados-por-puesto.xlsx" → "Afiliados por puesto"
export function reportName(fileName: string): string {
  const name = oneLine(fileName)
    .replace(/\.(xlsx|xls|csv|pdf)$/i, '')
    .replace(/_+/g, ' ')
    .replace(/[\s-]*\d{4}-\d{2}-\d{2}([\s-]*a[\s-]*\d{4}-\d{2}-\d{2})?[\s-]*$/i, '')
    // "afiliados-por-puesto" → "afiliados por puesto"
    .replace(/(?<=\p{L})-(?=\p{L})/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const clean = cut(name, 120);
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'un archivo';
}

export function contactTag(hasPhone: boolean, hasAddress: boolean): string {
  if (hasPhone && hasAddress) return 'Con celular y dirección';
  if (hasPhone) return 'Con celular';
  if (hasAddress) return 'Con dirección';
  return 'Sin celular ni dirección';
}

export const MAX_COLUMNS = 80;

export function exportEntry(input: unknown): CleanEntry | { error: string } {
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const format = body.format === 'pdf' ? 'pdf' : body.format === 'excel' ? 'excel' : null;
  if (!format) return { error: 'Falta decir si es Excel o PDF' };
  const action = typeof body.action === 'string' && body.action in VERB ? (body.action as ExportAction) : null;
  if (!action) return { error: 'Falta decir qué se hizo con el archivo' };
  const fileName = cut(body.fileName, 200);
  if (!fileName) return { error: 'Falta el nombre del archivo' };
  const columns = [...new Set((Array.isArray(body.columns) ? body.columns : []).map((c) => cut(c, 60)).filter(Boolean))].slice(0, MAX_COLUMNS);
  const rows = count(body.rows);
  const hasPhone = columns.some((c) => PHONE.test(c));
  const hasAddress = columns.some((c) => ADDRESS.test(c));
  const hasPasswords = columns.some((c) => PASSWORD.test(c));
  const unit = columns.some((c) => PEOPLE.test(c)) ? ['persona', 'personas'] : ['fila', 'filas'];
  const name = reportName(fileName);
  const fmt = format === 'pdf' ? 'PDF' : 'Excel';
  const screen = cut(body.screen, 60);
  const entry = cleanEntry({
    kind: 'descarga',
    title: `${VERB[action]} «${name}» en ${fmt}`,
    people: rows,
    hasPhone,
    hasAddress,
    hasPasswords,
    tags: [
      rows !== null ? `${es(rows)} ${rows === 1 ? unit[0] : unit[1]}` : null,
      columns.length ? contactTag(hasPhone, hasAddress) : null,
      hasPasswords ? 'Con claves' : null,
    ],
    facts: [
      ['Qué', `«${name}», en ${fmt}`],
      ['Archivo', fileName],
      rows !== null ? [unit[1] === 'personas' ? 'Cuántas personas' : 'Cuántas filas', es(rows)] : ['Cuántas filas', null],
      ['Columnas', columns.join(', ')],
      ['Desde la pantalla', screen],
    ],
    fileName,
  });
  return entry ?? { error: 'No se pudo anotar' };
}

// ---- El aviso de descargas grandes (en el Inicio del Admin) ----

export const DEFAULT_ALERT_FROM = 1000;
export const MAX_ALERT_FROM = 1_000_000;

// 0 = no avisar
export function cleanAlertFrom(input: unknown): number | { error: string } {
  const n = typeof input === 'string' && input.trim() !== '' ? Number(input) : input;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_ALERT_FROM)
    return { error: `Escribe un número entre 0 y ${es(MAX_ALERT_FROM)} (0 es no avisar)` };
  return n;
}

export function isBigDownload(e: { kind: string; people: number | null; hasPhone: boolean; hasAddress: boolean }, from: number): boolean {
  return from > 0 && e.kind === 'descarga' && (e.people ?? 0) > from && (e.hasPhone || e.hasAddress);
}

// ---- Cuentas ----

// «Le cambió la clave a Ana Torres (Coordinador)» / «Les cambió la clave a 3 cuentas»
export function accountsEntry(
  one: (who: string) => string,
  many: (n: string) => string,
  people: Array<{ name: string; role: string | null }>,
  total: number,
  extra: Partial<SensitiveInput> = {},
): SensitiveInput | null {
  if (total <= 0) return null;
  const first = people[0];
  const title = total === 1 && first ? one(first.role ? `${first.name} (${roleLabel(first.role)})` : first.name) : many(es(total));
  const names = namesText(
    people.slice(0, 3).map((p) => p.name),
    total,
  );
  return {
    kind: 'cuenta',
    ...extra,
    title,
    tags: [...(total > 1 && names ? [names] : []), ...(extra.tags ?? [])],
    facts: [...(total > 1 ? ([['A quién', names]] as Array<[string, string]>) : []), ...(extra.facts ?? [])],
  };
}

// «Creó 25 cuentas: 20 líderes y 5 coordinadores»
export function createdEntry(byRole: Record<string, number>, names: string[]): SensitiveInput | null {
  const roles = Object.entries(byRole).filter(([, n]) => n > 0);
  const total = roles.reduce((s, [, n]) => s + n, 0);
  if (total === 0) return null;
  const parts = roles.map(([r, n]) => `${es(n)} ${rolePlural(r, n)}`);
  const what = roles.length === 1 ? rolePlural(roles[0][0], total) : null;
  const title =
    total === 1 && names[0]
      ? `Creó la cuenta de ${names[0]} (${roleLabel(roles[0][0])})`
      : what
        ? `Creó ${es(total)} cuentas de ${what}`
        : `Creó ${es(total)} cuentas: ${namesText(parts)}`;
  return {
    kind: 'cuenta',
    title,
    tags: [total > 1 ? `${es(total)} cuentas` : null, total > 1 ? namesText(names.slice(0, 3), total) : null],
    facts: [['Cuáles', namesText(parts)], ...(total > 1 ? ([['Quiénes', namesText(names.slice(0, 3), total)]] as Array<[string, string]>) : [])],
  };
}

// ---- Permisos de los coordinadores (Digitadores › Coordinadores) ----

const ACCESS_TEXT: Record<string, string> = {
  digitEnabled: '«Digitar»',
  showRejected: '«Ver lo que no entró»',
  showLeaders: '«Mis Líderes»',
};

export function dayText(d: Date): string {
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const local = new Date(d.getTime() - 5 * 3_600_000);
  return `${local.getUTCDate()} ${months[local.getUTCMonth()]} ${local.getUTCFullYear()}`;
}

export function accessEntry(
  set: Record<string, unknown>,
  total: number,
  names: string[],
  verifierName: string | null,
): SensitiveInput | null {
  if (total <= 0) return null;
  const who = total === 1 && names[0] ? names[0] : `${es(total)} coordinadores`;
  const facts: Array<[string, string]> = [];
  for (const [key, label] of Object.entries(ACCESS_TEXT))
    if (typeof set[key] === 'boolean') facts.push([label, set[key] ? 'Prendido' : 'Apagado']);
  if ('digitUntil' in set) facts.push(['Plazo para digitar', set.digitUntil instanceof Date ? `Hasta el ${dayText(set.digitUntil)}` : 'Sin fecha límite']);
  if ('verifier' in set) facts.push(['Quién lo verifica', set.verifier === null ? 'Nadie (lo verificas tú)' : (verifierName ?? 'Un digitador')]);
  const booleans = Object.keys(ACCESS_TEXT).filter((k) => typeof set[k] === 'boolean');
  let title = `Cambió los permisos de ${who}`;
  if (booleans.length === 1 && facts.length === 1) title = `Le ${set[booleans[0]] ? 'prendió' : 'apagó'} ${ACCESS_TEXT[booleans[0]]} a ${who}`;
  else if (booleans.length === 0 && 'verifier' in set && facts.length === 1) title = `Cambió quién verifica a ${who}`;
  return {
    kind: 'cuenta',
    title,
    tags: total > 1 ? [namesText(names.slice(0, 3), total)] : [],
    facts: [...facts, ...(total > 1 ? ([['A quién', namesText(names.slice(0, 3), total)]] as Array<[string, string]>) : [])],
  };
}

// ---- Configuración ----

export const SETTING_TEXT: Record<string, string> = {
  hideNotFoundFromLeaders: 'Ocultar a los Líderes los afiliados sin censo',
  leadersOnlyNameAndCedula: 'Los líderes solo ven nombre y cédula',
  requireLocation: 'Exigir ubicación a los Pedagogos',
  pedagogosSeeHistory: 'Los Pedagogos ven el historial de visitas',
  leadersMunicipality: 'Mostrar a los Líderes solo los afiliados de un municipio',
  bigDownloadAlert: 'Avisarme de descargas grandes',
};

const settingValue = (key: string, v: unknown): string => {
  if (key === 'bigDownloadAlert') return typeof v === 'number' && v > 0 ? `De más de ${es(v)} personas` : 'No avisar';
  if (key === 'leadersMunicipality') return typeof v === 'string' && v ? v : 'Todos los municipios';
  return v ? 'Prendido' : 'Apagado';
};

export function settingsEntries(body: unknown, before: Record<string, unknown> | null, after: Record<string, unknown> | null): SensitiveInput[] {
  const changes = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const out: SensitiveInput[] = [];
  for (const key of Object.keys(SETTING_TEXT)) {
    if (!(key in changes) || !after || !(key in after)) continue;
    const was = before?.[key] ?? null;
    const now = after[key] ?? null;
    if (was === now) continue;
    const label = SETTING_TEXT[key];
    const bool = typeof now === 'boolean';
    out.push({
      kind: 'config',
      title: bool ? `${now ? 'Prendió' : 'Apagó'} «${label}»` : `Cambió «${label}»`,
      tags: bool ? [`Estaba ${was ? 'prendido' : 'apagado'}`] : [settingValue(key, now)],
      facts: [
        ['Qué cambió', `«${label}»`],
        ['Antes', settingValue(key, was)],
        ['Ahora', settingValue(key, now)],
        ['Dónde', 'Configuración'],
      ],
    });
  }
  return out;
}

// ---- Fechas del filtro ----

const DAY_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const cleanDay = (v: unknown): string | null => (typeof v === 'string' && DAY_RE.test(v.trim()) ? v.trim() : null);

export interface HistoryFilters {
  kind: SensitiveKind | null;
  who: string | null;
  from: string | null;
  to: string | null;
  q: string;
  before: number | null;
  campaignId: number | null;
  big: boolean;
}

export function cleanFilters(input: Record<string, unknown> = {}): HistoryFilters {
  let from = cleanDay(input.from);
  let to = cleanDay(input.to);
  if (from && to && from > to) [from, to] = [to, from];
  const before = Number(input.before);
  const campaignId = Number(input.campaignId);
  const kind = typeof input.kind === 'string' && KINDS.includes(input.kind as SensitiveKind) ? (input.kind as SensitiveKind) : null;
  return {
    kind,
    who: typeof input.who === 'string' && input.who.trim() ? input.who.trim().slice(0, 120) : null,
    from,
    to,
    q: oneLine(input.q).slice(0, 60),
    before: Number.isInteger(before) && before > 0 ? before : null,
    campaignId: Number.isInteger(campaignId) && campaignId > 0 ? campaignId : null,
    big: input.big === true || input.big === 'true' || input.big === '1',
  };
}

// Se guarda mientras exista la campaña y un año más (decidido el 14 nov 2026)
export const KEEP_AFTER_DELETE_DAYS = 365;
