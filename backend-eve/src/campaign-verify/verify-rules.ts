// Verificar una campaña antes de integrarla en otra (Super Admin › Integrar ›
// «Verificar antes de integrar»). La misma verificación que lo de un
// coordinador, pero de una campaña entera, persona por persona:
//
// - Verifican digitadores con «Verificar» de la campaña destino. En equipo
//   (lo normal): el admin de la destino (o el Super Admin) escoge quiénes, y a
//   cada uno le llega su paquete solo: el siguiente grupo por verificar (un
//   coordinador con sus líderes, o los afiliados de un líder), hasta
//   PACKET_SIZE personas. Al terminarlo le llega el siguiente; nadie repite.
//   Un paquete sin movimiento idleDays días vuelve a la bolsa. Además se le
//   puede dar un coordinador fijo a alguien (solo él lo recibe); «A mano»:
//   solo eso, sin bolsa.
// - Se verifica de arriba hacia abajo: primero los coordinadores y sus
//   líderes, después los afiliados de cada líder. Una decisión por cédula (si
//   alguien es líder y también afiliado, se verifica una vez). El verificador
//   puede decidir a cualquiera de la campaña (por ejemplo, el grupo con la
//   misma dirección), no solo a los de su paquete.
// - ✓ entra · ⚠ entra para verificar después · ✗ no entra (con motivo) ·
//   ↩ devolver a la campaña de origen para corregir (le sale en «Por
//   corregir»). Lo que el verificador corrige queda en la campaña de origen.
// - Integrar con la verificación prendida solo pasa lo aprobado, y un
//   afiliado no entra antes que su líder (ni un líder antes que su
//   coordinador). Se integra por partes: cada vez entra solo lo nuevo.
// - Si después de decidir cambian sus datos en la campaña de origen, vuelve
//   a quedar por verificar (la huella ya no coincide).
//
// Aquí lo que no depende de la base (y las consultas como texto, con el
// schema de la campaña de origen escrito: las corre la conexión principal).

import { cleanDecision, REJECT_REASONS, rejectText } from '../digitizers/coordinator-digit.rules.js';
import type { IntegrationSource } from '../platform/integration-plan.js';

export { cleanDecision, REJECT_REASONS, rejectText };

export type VerifyStatus = 'pending' | 'ok' | 'unlisted' | 'rejected' | 'returned';
export const APPROVED: VerifyStatus[] = ['ok', 'unlisted'];

// Lo que el verificador puede corregir (la cédula no: si está mal, se devuelve)
export const VERIFY_EDITABLE = ['firstName', 'lastName', 'phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality'] as const;
export type VerifyEditable = (typeof VERIFY_EDITABLE)[number];

// La huella de los datos de una persona: si cambia después de decidir, vuelve
// a estar por verificar. Todos los datos de la persona que pasan a la campaña
// destino al integrar y que el verificador ve en la ficha: también el
// nacimiento, el sexo y la foto de registro (por validar n.º 7 de la fase 4:
// antes, si se cambiaban después de aprobar, entraban sin verificar).
// Cambiarla de líder no.
const FINGERPRINT_COLUMNS = [...VERIFY_EDITABLE, 'birthDate', 'sex', 'photoPath'] as const;
export const personFingerprintSql = (alias: string) =>
  `md5(concat_ws('|', ${FINGERPRINT_COLUMNS.map((c) => `coalesce(${alias}."${c}"::text, '')`).join(', ')}))`;

// La huella de antes (solo lo que el verificador corrige): para pasar a la nueva
// lo ya decidido cuyos datos no han cambiado, sin que vuelva a «por verificar»
// (ver CampaignVerifyService.onApplicationBootstrap)
export const personFingerprintV1Sql = (alias: string) =>
  `md5(concat_ws('|', ${VERIFY_EDITABLE.map((c) => `coalesce(${alias}."${c}", '')`).join(', ')}))`;

// Pasar a la huella nueva lo ya decidido cuyos datos no cambiaron desde que se decidió (en el esquema de esa campaña)
export const fingerprintUpgradeSql = (schema: string) =>
  `UPDATE ${schema}.campaign_verify_records v SET fingerprint = ${personFingerprintSql('p')}
     FROM ${schema}.persons p WHERE p.cedula = v.cedula AND v.fingerprint = ${personFingerprintV1Sql('p')}`;

// Cómo está de verdad: sin fila, con la huella cambiada, o decidido para otra
// campaña destino (destination: la de hoy), por verificar. Antes, al pasar la
// verificación a otro destino, lo aprobado para el de antes entraba al nuevo
// sin que nadie de ahí lo revisara (por validar n.º 6 de la fase 4). Lo
// devuelto no mira la huella: sigue devuelto mientras la campaña de origen lo
// corrige (también la foto nueva) y vuelve con «Ya lo corregí» (correct).
export const effectiveStatusSql = (record: string, person: string, destination?: string) =>
  `(CASE WHEN ${record}.cedula IS NULL THEN 'pending'${
    destination ? `\n         WHEN ${record}.status <> 'pending' AND ${record}."destinationId" IS DISTINCT FROM ${destination} THEN 'pending'` : ''
  }
         WHEN ${record}.status NOT IN ('pending', 'returned') AND ${record}.fingerprint IS DISTINCT FROM ${personFingerprintSql(person)} THEN 'pending'
         ELSE ${record}.status END)`;

export const schemaOf = (campaignId: number) => `"campaign_${Math.trunc(campaignId)}"`;

// La campaña destino de hoy de esa campaña de origen (de su esquema, "campaign_N")
export const currentDestinationSql = (schema: string): string | undefined => {
  const id = /^"campaign_(\d+)"$/.exec(schema)?.[1];
  return id ? `(SELECT vs."destinationId" FROM public.campaign_verify_setups vs WHERE vs."sourceId" = ${Number(id)})` : undefined;
};

// Todas las personas a verificar de la campaña de origen, una vez cada una,
// con su coordinador (de quién es), su líder y su nivel (0 coordinador, 1
// líder, 2 afiliado: si tiene varios roles, el más alto). Los afiliados sin
// líder en la campaña no se integran: tampoco se verifican. coords: el
// parámetro ($n) con los coordinadores de un verificador, para mirar solo lo
// suyo (mucho menos trabajo que toda la campaña).
// cedulas: el parámetro con unas cédulas, para mirar solo a esas personas
// (una ficha, decidir varias) sin recorrer la campaña entera.
export const universeSql = (schema: string, coords?: string, cedulas?: string) => {
  const where = (coordCol: string, cedulaCol: string) => {
    const parts = [coords ? `${coordCol} = ANY(${coords})` : '', cedulas ? `${cedulaCol} = ANY(${cedulas})` : ''].filter(Boolean);
    return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
  };
  return `
  SELECT DISTINCT ON (cedula) cedula, coord, leader, level
    FROM (
      SELECT c."personCedula" AS cedula, c."personCedula" AS coord, NULL::text AS leader, 0 AS level FROM ${schema}.coordinators c
       ${where('c."personCedula"', 'c."personCedula"')}
      UNION ALL
      SELECT l."personCedula", l."coordinatorCedula", l."personCedula", 1 FROM ${schema}.leaders l
       ${where('l."coordinatorCedula"', 'l."personCedula"')}
      UNION ALL
      SELECT a."personCedula", l."coordinatorCedula", a."leaderCedula", 2
        FROM ${schema}.affiliates a JOIN ${schema}.leaders l ON l."personCedula" = a."leaderCedula"
       ${where('l."coordinatorCedula"', 'a."personCedula"')}
    ) x
   ORDER BY cedula, level`;
};

// Cada persona con su estado de verdad (ver effectiveStatusSql)
export const statusesSql = (schema: string, coords?: string, cedulas?: string) => `
  SELECT u.cedula, u.coord, u.leader, u.level, ${effectiveStatusSql('v', 'p', currentDestinationSql(schema))} AS status, v."integratedAt", v.reason AS "decidedReason"
    FROM (${universeSql(schema, coords, cedulas)}) u
    JOIN ${schema}.persons p ON p.cedula = u.cedula
    LEFT JOIN ${schema}.campaign_verify_records v ON v.cedula = u.cedula`;

// «Devolver para corregir» a la campaña de origen: qué hay que corregir
export const CAMPAIGN_RETURN_FIELDS = {
  cedula: 'la cédula',
  name: 'el nombre (no corresponde a la cédula)',
  phone: 'el celular',
  address: 'la dirección',
  // La foto de registro (no la del volante): no se ve la cara, borrosa, es de otra persona o falta.
  // La campaña de origen tiene que poner una nueva para mandarla otra vez (ver correct).
  photo: 'la foto',
  other: 'otro dato',
} as const;
export type CampaignReturnField = keyof typeof CAMPAIGN_RETURN_FIELDS;
const RETURN_ORDER = Object.keys(CAMPAIGN_RETURN_FIELDS) as CampaignReturnField[];
export const VERIFY_RETURN_MAX = 2000;

export function cleanCampaignReturn(input: unknown): { fields: CampaignReturnField[]; note: string | null } | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const asked = new Set(Array.isArray(obj.fields) ? obj.fields : []);
  const fields = RETURN_ORDER.filter((f) => asked.has(f));
  if (fields.length === 0) return { error: 'Escoge qué tiene que corregir' };
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 300) : '';
  if (fields.includes('other') && !note) return { error: 'Escribe qué otro dato está mal' };
  return { fields, note: note || null };
}

// «Revisa la cédula y el celular. En el censo sale con otra.»
export function campaignReturnText(fieldsCsv: string | null | undefined, note?: string | null): string {
  const names = String(fieldsCsv ?? '')
    .split(',')
    .filter((f): f is CampaignReturnField => f in CAMPAIGN_RETURN_FIELDS)
    .map((f) => CAMPAIGN_RETURN_FIELDS[f]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : (names[0] ?? 'los datos');
  return `Revisa ${list}.${note ? ` ${note}` : ''}`;
}

// De lo que se va a integrar, solo lo aprobado, y de arriba hacia abajo: un
// líder sin su coordinador aprobado espera, y un afiliado sin su líder
// aprobado también. waiting: los aprobados que esperan por eso.
export function onlyVerified(source: IntegrationSource, approved: ReadonlySet<string>): { source: IntegrationSource; waiting: number } {
  const coordinators = source.coordinators.filter((c) => approved.has(c.cedula));
  const coordOk = new Set(coordinators.map((c) => c.cedula));
  const leaders = source.leaders.filter((l) => approved.has(l.cedula) && coordOk.has(l.coordinatorCedula));
  const leaderOk = new Set(leaders.map((l) => l.cedula));
  const affiliates = source.affiliates.filter((a) => approved.has(a.cedula) && leaderOk.has(a.leaderCedula));
  const waiting =
    source.leaders.filter((l) => approved.has(l.cedula) && !coordOk.has(l.coordinatorCedula)).length +
    source.affiliates.filter((a) => approved.has(a.cedula) && !leaderOk.has(a.leaderCedula)).length;
  return { source: { coordinators, leaders, affiliates }, waiting };
}

// Los datos que el verificador mandó, limpios como en la base (solo los que mandó)
export type PersonEdits = Partial<Record<VerifyEditable, string | null>>;

export const ROLE_LABELS = ['coordinador', 'líder', 'afiliado'] as const;


// ================= En equipo: paquetes =================

// Hasta cuántas personas trae un paquete (un grupo más grande se reparte en varios)
export const PACKET_SIZE = 200;
export const VERIFY_MODES = ['team', 'manual'] as const;
export type VerifyMode = (typeof VERIFY_MODES)[number];
// Los días sin movimiento para que un paquete vuelva a la bolsa
export const IDLE_DAYS_OPTIONS = [1, 2, 3, 5, 7] as const;
export const DEFAULT_IDLE_DAYS = 2;

export function cleanVerifySettings(input: unknown): { mode?: VerifyMode; idleDays?: number } | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: { mode?: VerifyMode; idleDays?: number } = {};
  if (obj.mode !== undefined) {
    if (!VERIFY_MODES.includes(obj.mode as VerifyMode)) return { error: 'Escoge cómo se reparte' };
    out.mode = obj.mode as VerifyMode;
  }
  if (obj.idleDays !== undefined) {
    const days = Number(obj.idleDays);
    if (!(IDLE_DAYS_OPTIONS as readonly number[]).includes(days)) return { error: 'Escoge a los cuántos días vuelve a la bolsa' };
    out.idleDays = days;
  }
  if (out.mode === undefined && out.idleDays === undefined) return { error: 'No hay nada que cambiar' };
  return out;
}

// Cuántos paquetes salen de unos grupos (cada grupo, de PACKET_SIZE en PACKET_SIZE)
export const packetsFor = (groupSizes: number[]) => groupSizes.reduce((sum, n) => sum + Math.ceil(Math.max(0, n) / PACKET_SIZE), 0);

// Cuándo vuelve a la bolsa un paquete que no se mueve
export const releasesAt = (touchedAt: Date, idleDays: number) => new Date(touchedAt.getTime() + idleDays * 86_400_000);

// ================= La campaña de origen: «Verificación» =================

// Los motivos de «No entra» que pueden ser un error (se corrige y se pide
// revisarlo otra vez); los demás (fallecido, menor, policía o militar, cédula
// cancelada) son definitivos: solo se informan.
export const REVIEWABLE_REASONS = ['name_mismatch', 'bad_cedula', 'duplicate', 'fake_data', 'fake_photo', 'other'] as const;
export const canAskReview = (reason: string | null | undefined) => (REVIEWABLE_REASONS as readonly string[]).includes(String(reason));

export function cleanReviewNote(input: unknown): { note: string } | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 300) : '';
  if (note.length < 5) return { error: 'Escribe por qué hay que revisarlo otra vez' };
  return { note };
}

// Las personas con un registro en ese estado (sin recorrer la campaña
// entera): para universeSql/statusesSql en el lugar de las cédulas
export const recordsWhere = (schema: string, where: string) => `ARRAY(SELECT cedula FROM ${schema}.campaign_verify_records WHERE ${where})`;
