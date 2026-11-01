// Verificar una campaña antes de integrarla en otra (Super Admin › Integrar ›
// «Verificar antes de integrar»). La misma verificación que lo de un
// coordinador, pero de una campaña entera, persona por persona:
//
// - Cada coordinador de la campaña de origen tiene un verificador, un
//   digitador con «Verificar» de la campaña destino (lo asigna el Super Admin).
// - Se verifica de arriba hacia abajo: el coordinador, sus líderes y después
//   los afiliados de cada líder. Una decisión por cédula (si alguien es líder
//   y también afiliado, se verifica una vez).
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
// a estar por verificar. Solo los datos de la persona (cambiarla de líder no).
export const personFingerprintSql = (alias: string) =>
  `md5(concat_ws('|', ${VERIFY_EDITABLE.map((c) => `coalesce(${alias}."${c}", '')`).join(', ')}))`;

// Cómo está de verdad: sin fila, o con la huella cambiada, por verificar
export const effectiveStatusSql = (record: string, person: string) =>
  `(CASE WHEN ${record}.cedula IS NULL THEN 'pending'
         WHEN ${record}.status <> 'pending' AND ${record}.fingerprint IS DISTINCT FROM ${personFingerprintSql(person)} THEN 'pending'
         ELSE ${record}.status END)`;

export const schemaOf = (campaignId: number) => `"campaign_${Math.trunc(campaignId)}"`;

// Todas las personas a verificar de la campaña de origen, una vez cada una,
// con su coordinador (de quién es), su líder y su nivel (0 coordinador, 1
// líder, 2 afiliado: si tiene varios roles, el más alto). Los afiliados sin
// líder en la campaña no se integran: tampoco se verifican. coords: el
// parámetro ($n) con los coordinadores de un verificador, para mirar solo lo
// suyo (mucho menos trabajo que toda la campaña).
export const universeSql = (schema: string, coords?: string) => `
  SELECT DISTINCT ON (cedula) cedula, coord, leader, level
    FROM (
      SELECT c."personCedula" AS cedula, c."personCedula" AS coord, NULL::text AS leader, 0 AS level FROM ${schema}.coordinators c
       ${coords ? `WHERE c."personCedula" = ANY(${coords})` : ''}
      UNION ALL
      SELECT l."personCedula", l."coordinatorCedula", l."personCedula", 1 FROM ${schema}.leaders l
       ${coords ? `WHERE l."coordinatorCedula" = ANY(${coords})` : ''}
      UNION ALL
      SELECT a."personCedula", l."coordinatorCedula", a."leaderCedula", 2
        FROM ${schema}.affiliates a JOIN ${schema}.leaders l ON l."personCedula" = a."leaderCedula"
       ${coords ? `WHERE l."coordinatorCedula" = ANY(${coords})` : ''}
    ) x
   ORDER BY cedula, level`;

// Cada persona con su estado de verdad (ver effectiveStatusSql)
export const statusesSql = (schema: string, coords?: string) => `
  SELECT u.cedula, u.coord, u.leader, u.level, ${effectiveStatusSql('v', 'p')} AS status, v."integratedAt"
    FROM (${universeSql(schema, coords)}) u
    JOIN ${schema}.persons p ON p.cedula = u.cedula
    LEFT JOIN ${schema}.campaign_verify_records v ON v.cedula = u.cedula`;

// «Devolver para corregir» a la campaña de origen: qué hay que corregir
export const CAMPAIGN_RETURN_FIELDS = {
  cedula: 'la cédula',
  name: 'el nombre (no corresponde a la cédula)',
  phone: 'el celular',
  address: 'la dirección',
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
