// El número de una campaña no se vuelve a usar nunca (hallazgo n.º 3 de docs/seguridad/hallazgos.md).
//
// Lo compartido guarda el número de cada campaña (el Historial, Movimientos, las sesiones, la solicitud de
// digitadores, lo de Google, el enlace de verificar otra campaña…) y sus fotos en Amazon van bajo c<número>/.
// Nada de eso se borra al eliminar la campaña: el Historial se guarda un año y las fotos esperan a que venza su
// respaldo, por si se restaura. Si una campaña nueva recibiera ese número, se quedaría con todo eso (y, con el
// enlace de verificar, los digitadores de otra campaña verían a su gente). Antes pasaba: restaurar una campaña
// borrada ponía el contador en la mayor que existía, más abajo de las que se habían borrado después.
//
// Por eso el contador de campañas solo sube: antes de crear una campaña (y al restaurar) queda en el mayor número
// que exista o que haya dejado rastro. Restaurar vuelve a crear una campaña con su mismo número, y eso está bien:
// es ella misma.

// Columnas de lo compartido (public) que guardan el número de una campaña
export const CAMPAIGN_NUMBER_COLUMNS = ['campaignId', 'sourceId', 'destinationId'];

interface Db {
  query(sql: string, params?: unknown[]): Promise<any>;
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

// El mayor número usado: las campañas, sus carpetas (campaign_N) y lo compartido. null si no hay ninguno.
export function highestUsedSql(columns: Array<{ t: string; c: string }>): string {
  const parts = [
    `SELECT max(id) FROM public.campaigns`,
    `SELECT max(substring(nspname FROM '^campaign_([0-9]+)$')::bigint) FROM pg_namespace WHERE nspname ~ '^campaign_[0-9]+$'`,
    ...columns.map(({ t, c }) => `SELECT max(${quote(c)}) FROM public.${quote(t)}`),
  ];
  return `SELECT GREATEST(${parts.map((p) => `(${p})`).join(', ')})::bigint AS n`;
}

// Sube el contador hasta el mayor número usado (si ya iba más arriba, lo deja). Devuelve dónde quedó.
export async function keepCampaignNumbersAhead(db: Db): Promise<number | null> {
  const [{ seq }] = (await db.query(`SELECT pg_get_serial_sequence('public.campaigns', 'id') AS seq`)) as Array<{
    seq: string | null;
  }>;
  if (!seq) return null;
  const columns = (await db.query(
    `SELECT table_name AS t, column_name AS c FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = ANY($1) AND data_type IN ('smallint', 'integer', 'bigint')
      ORDER BY 1, 2`,
    [CAMPAIGN_NUMBER_COLUMNS],
  )) as Array<{ t: string; c: string }>;
  const [{ n }] = (await db.query(highestUsedSql(columns))) as Array<{ n: string | null }>;
  if (n === null) return null;
  const [{ v }] = (await db.query(
    `SELECT setval($1::regclass, GREATEST($2::bigint, COALESCE(
       (SELECT s.last_value FROM pg_sequences s WHERE format('%I.%I', s.schemaname, s.sequencename)::regclass = $1::regclass), 0)))::int AS v`,
    [seq, n],
  )) as Array<{ v: number }>;
  return v;
}
