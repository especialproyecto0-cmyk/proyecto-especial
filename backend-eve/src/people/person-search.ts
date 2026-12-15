import { Logger } from '@nestjs/common';
import type { DataSource, QueryRunner } from 'typeorm';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Búsqueda rápida de personas (Buscar, Organización › Afiliados, Llamadas,
// Actividades, la Libreta), palabra por palabra (ver searchWords, abajo).
//
// Sin esto, cada búsqueda "contiene" lee a todas las personas una por una:
// con 100 mil, ~0,3 s sola y 4–8 s con 50 buscando a la vez. Con un índice de
// trigramas (pg_trgm) sobre todos los datos de la persona juntos, va directo
// a las que coinciden (1–15 ms). Y como el texto indexado es todo junto, sin
// tildes y en minúsculas, encuentra "carlos perez" (nombre y apellido) y
// "martinez" encuentra a MARTÍNEZ, "pena" a PEÑA.
//
// El índice necesita al menos 3 letras; con menos (o mientras el índice no
// esté listo) se busca como siempre.
//
// Las dos funciones (eve_norm, eve_search_text) viven en public y el índice
// va en la tabla persons de cada campaña. Si algún día cambia lo que buscan,
// van con otro nombre: un índice armado con la versión vieja no se rehace solo.

export const SEARCH_MIN_LENGTH = 3;
export const PERSON_SEARCH_INDEX = 'persons_search_trgm';

// Las listas por nombre (Llamadas, Organización › Afiliados) ordenan así; con
// este índice la base va directo a la página pedida en vez de ordenar a todas
// las personas (con 270 mil: 0,24 s → 0,05 s el llamador, 0,003 s el admin).
// La expresión tiene que ser exactamente la del ORDER BY.
export const PERSON_NAME_ORDER_INDEX = 'persons_name_order';
export const personNameOrder = (alias: string) => `lower(${alias}."firstName" || ' ' || ${alias}."lastName") COLLATE "C"`;

// Organización › Afiliados ordenada por cédula como número (primero el largo; ver orderByFor en
// affiliates/affiliate-page.ts): con 300 mil, sin el índice la primera página tardaba 0,18 s; con
// él, 0,0003 s. La expresión tiene que ser exactamente la del ORDER BY.
export const AFFILIATE_CEDULA_ORDER_INDEX = 'affiliates_cedula_order';

// «Actividad en vivo» del Mapa de planeación (las últimas fotos subidas, cada 8 s por cada
// persona con el mapa abierto): sin el índice, el Admin recorría a todos los afiliados cada vez
// (con 287 mil: 0,03 s con la base en memoria, hasta 1,1 s sin ella); con él, 0,0001 s. Solo los
// que ya tienen foto. Ver map.service.ts getRecentPhotoUploads (docs/contexto.md, punto 56).
export const AFFILIATE_UPLOADED_INDEX = 'affiliates_uploaded_at';

// El historial de llamadas del Admin, por páginas y las más nuevas primero (docs/contexto.md,
// punto 58): con el índice, la primera página sale enseguida aunque haya un millón de llamadas.
// Ver calls/calls-history.ts.
export const CALLS_CALLED_AT_INDEX = 'call_logs_called_at';

// Número fijo para el candado de Postgres: con 2 servidores arrancando a la
// vez, uno arma el índice y el otro espera y luego lo ve listo. Era el mismo
// número del candado del respaldo de la noche (724_362): mientras se armaba un
// índice, el respaldo de la noche de todas las campañas no se hacía (n.º 176).
const SEARCH_LOCK = 724_395;
// Lo más que se espera a que terminen las consultas de antes para armar un índice
// (CONCURRENTLY espera a todas): con una descarga abierta que nadie lee, esperaba
// sin fin. Si se pasa, el índice queda a medio armar y el próximo intento lo rehace.
const INDEX_LOCK_TIMEOUT = '2min';

const logger = new Logger('Búsqueda');

// Campañas cuyo índice ya está listo en este servidor
const readyCampaigns = new Set<number>();

// Los datos de la persona, juntos (ver la condición de abajo)
export function personSearchText(alias: string): string {
  const col = (name: string) => `${alias}."${name}"`;
  const cols = [
    'cedula',
    'firstName',
    'lastName',
    'phone',
    'phone2',
    'email',
    'address',
    'neighborhood',
  ];
  return `public.eve_search_text(${cols.map(col).join(', ')})`;
}

// ── Palabra por palabra (docs/contexto.md, punto 75) ─────────────────────────
// Como buscan las pantallas (frontend-eve/src/utils/search.js): cada palabra por
// separado y en cualquier orden («ana robles» encuentra a «Ana Patricia
// Robles»), sin tildes ni mayúsculas, la cédula o el celular con o sin puntos
// («1.045.685»), y «de», «la», «del»… no cuentan si hay otras palabras.

const fold = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'y']);
// Nadie busca con más; un texto pegado de cientos de palabras no se vuelve
// cientos de condiciones (lo mismo en las pantallas)
export const MAX_WORDS = 8;

// Las palabras que se buscan, ya sin tildes ni mayúsculas
export function searchWords(query: string | null | undefined): string[] {
  const q = fold(query).trim();
  if (!q) return [];
  // Solo números (con puntos, guiones o espacios): una cédula o un celular, todo junto
  if (/\d/.test(q) && /^[\d\s.-]+$/.test(q)) return [q.replace(/[\s.-]/g, '')];
  // Con letras al lado, solo se juntan los números con puntos («ana 1.045»); con guion se
  // buscan como están (una dirección «72-15», un nombre «Punto 49-1»)
  const words = q
    .replace(/(\d)\.(?=\d)/g, '$1')
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !CONNECTORS.has(w));
  return (meaningful.length > 0 ? meaningful : words).slice(0, MAX_WORDS);
}

// "%palabra%", con %, _ y \ tomados como letras
export function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// add(valor): agrega un parámetro y dice cómo nombrarlo en el SQL ('$3' en SQL
// a mano, ':w0' en TypeORM). Lo buscado nunca va pegado al SQL.
export type AddParam = (value: string) => string;

// Parámetros con nombre para TypeORM: qb.andWhere(sql, params)
export function namedParams(prefix = 'w'): { add: AddParam; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const add: AddParam = (value) => {
    const key = `${prefix}${Object.keys(params).length}`;
    params[key] = value;
    return `:${key}`;
  };
  return { add, params };
}

// Parámetros por número para SQL a mano, siguiendo los que ya hay en la lista
export const numberedParams =
  (params: unknown[]): AddParam =>
  (value) => {
    params.push(value);
    return `$${params.length}`;
  };

// Las palabras como patrones del LIKE en un solo parámetro (text[]), para SQL
// que ya tiene sus $1, $2… fijos: allWords(texto, '$1')
export const wordPatterns = (query: string | null | undefined): string[] => searchWords(query).map(likePattern);

// Todas las palabras de ese parámetro en el texto (sin tildes ni mayúsculas,
// normText); sin palabras, todas las filas
export const allWords = (text: string, param: string): string =>
  `NOT EXISTS (SELECT 1 FROM unnest(${param}::text[]) AS w(pattern) WHERE ${text} NOT LIKE w.pattern)`;

// El texto de unas columnas, juntas, sin tildes ni mayúsculas (para wordsCondition)
export const normText = (...columns: string[]): string => `public.eve_norm(concat_ws(' ', ${columns.join(', ')}))`;

// Todas las palabras en un texto que ya viene sin tildes ni mayúsculas (normText).
// null si no hay nada que buscar.
export function wordsCondition(text: string, query: string | null | undefined, add: AddParam): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  return `(${words.map((w) => `${text} LIKE ${add(likePattern(w))}`).join(' AND ')})`;
}

// Las mismas columnas que el índice, juntas y sin quitar tildes: como siempre,
// cuando no se puede usar el índice
function personPlainText(alias: string): string {
  const cols = ['cedula', 'firstName', 'lastName', 'phone', 'phone2', 'email', 'address', 'neighborhood'];
  return `concat_ws(' ', ${cols.map((name) => `${alias}."${name}"`).join(', ')})`;
}

// Todas las palabras en los datos de la persona (alias: la tabla persons). Con
// el índice de la campaña listo y alguna palabra de 3 letras o más, el índice
// trae las que tienen esas palabras y las cortas solo se revisan en esas. Si
// no (recién arrancado el servidor, o solo palabras de 1 o 2 letras), se busca
// como siempre en las columnas. null si no hay nada que buscar. indexed: si el
// índice de la campaña está listo (lo dice canUseSearchIndex; las pruebas lo fijan).
//
// Con dos palabras o más, primero la lista de las personas que las tienen todas
// (el índice) y después se compara contra esa lista. Así no: la base cree que
// «carlos perez» encuentra a 1.250 (son 26) y, para la lista por nombre de a 50,
// recorre a todas en orden revisando cada una (con 287 mil: 1,5 s → 8 ms).
// table: la tabla de personas de esa consulta (la de otra campaña, desde el Super Admin).
export function personSearchCondition(
  alias: string,
  query: string | null | undefined,
  add: AddParam,
  indexed = canUseSearchIndex(query),
  table = 'persons',
): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  if (!indexed || !words.some((w) => w.length >= SEARCH_MIN_LENGTH)) {
    const plain = personPlainText(alias);
    return `(${words.map((w) => `${plain} ILIKE ${add(likePattern(w))}`).join(' AND ')})`;
  }
  const on = words.length > 1 ? 'ps' : alias;
  const text = personSearchText(on);
  const parts = words.map((w) =>
    w.length >= SEARCH_MIN_LENGTH ? `${text} LIKE ${add(likePattern(w))}` : `strpos(${text}, ${add(w)}) > 0`,
  );
  const all = `(${parts.join(' AND ')})`;
  return words.length > 1 ? `${alias}.cedula = ANY(ARRAY(SELECT ps.cedula FROM ${table} ps WHERE ${all}))` : all;
}

// Todas las palabras en un dato de la persona (el barrio): con el índice listo,
// él trae las que tienen esas palabras en algún dato y después se revisa ese
// dato. Si no, como siempre en esa columna. null si no hay nada que buscar.
export function personFieldCondition(
  alias: string,
  column: string,
  query: string | null | undefined,
  add: AddParam,
  indexed = canUseSearchIndex(query),
): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  if (!indexed || !words.some((w) => w.length >= SEARCH_MIN_LENGTH))
    return `(${words.map((w) => `${column} ILIKE ${add(likePattern(w))}`).join(' AND ')})`;
  return `(${personSearchCondition(alias, query, add, true)} AND ${wordsCondition(normText(column), query, add)})`;
}

// ¿Ya está listo el índice de búsqueda de esa campaña? (para buscar en otra
// campaña desde el Super Admin)
export const searchIndexReady = (campaignId: number): boolean => readyCampaigns.has(campaignId);

// ¿Esta búsqueda puede usar el índice? (alguna palabra de 3 letras o más, y el
// índice de la campaña de la petición ya listo)
export function canUseSearchIndex(query: string | null | undefined): boolean {
  const campaignId = tenantStorage.getStore()?.campaignId;
  return (
    searchWords(query).some((w) => w.length >= SEARCH_MIN_LENGTH) &&
    campaignId !== undefined &&
    readyCampaigns.has(campaignId)
  );
}

// Para las pruebas
export function markSearchIndexReady(campaignId: number, ready = true): void {
  if (ready) readyCampaigns.add(campaignId);
  else readyCampaigns.delete(campaignId);
}

// Las extensiones y las dos funciones, si faltan (no se reemplazan: ver arriba)
const SETUP_SQL = [
  'CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public',
  'CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public',
];
const FUNCTIONS: Array<[signature: string, sql: string]> = [
  [
    'public.eve_norm(text)',
    `CREATE FUNCTION public.eve_norm(text) RETURNS text
       LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
       AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, $1)) $$`,
  ],
  [
    'public.eve_search_text(text,text,text,text,text,text,text,text)',
    `CREATE FUNCTION public.eve_search_text(text, text, text, text, text, text, text, text) RETURNS text
       LANGUAGE sql IMMUTABLE PARALLEL SAFE
       AS $$ SELECT public.eve_norm(concat_ws(' ', $1, $2, $3, $4, $5, $6, $7, $8)) $$`,
  ],
];

// Arma (si falta) el índice de búsqueda de una campaña. Corre en segundo plano
// al abrir cada campaña: mientras tanto, y si falla, la búsqueda sigue como
// siempre. CONCURRENTLY: no frena a nadie mientras se arma. Si falla (ej. la
// base ocupada), lo vuelve a intentar un par de veces.
export async function ensureSearchIndex(
  main: DataSource,
  campaignId: number,
  schema: string,
  retries = 3,
): Promise<void> {
  try {
    await buildSearchIndex(main, campaignId, schema);
    readyCampaigns.add(campaignId);
  } catch (err) {
    const again = retries > 0 ? ' Se vuelve a intentar en un minuto.' : '';
    logger.warn(
      `No se pudo armar el índice de búsqueda de la campaña ${campaignId}; se busca como siempre: ${err instanceof Error ? err.message : String(err)}.${again}`,
    );
    if (retries > 0)
      setTimeout(
        () => void ensureSearchIndex(main, campaignId, schema, retries - 1),
        RETRY_MS,
      ).unref();
  }
}

const RETRY_MS = 60_000;
const LOCK_POLL_MS = 1_000;

async function buildSearchIndex(
  main: DataSource,
  campaignId: number,
  schema: string,
): Promise<void> {
  const started = Date.now();
  const runner = await lockedRunner(main);
  try {
    await runner.query(`SET lock_timeout = '${INDEX_LOCK_TIMEOUT}'`);
    try {
      for (const sql of SETUP_SQL) await runner.query(sql);
      for (const [signature, sql] of FUNCTIONS) {
        const [{ exists }] = await runner.query(
          'SELECT to_regprocedure($1) IS NOT NULL AS exists',
          [signature],
        );
        if (!exists) await runner.query(sql);
      }

      const indexes: Array<[name: string, create: string, label: string]> = [
        [
          PERSON_SEARCH_INDEX,
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${PERSON_SEARCH_INDEX}" ON "${schema}".persons
             USING gin (${personSearchText('persons')} public.gin_trgm_ops)`,
          'de búsqueda',
        ],
        [
          PERSON_NAME_ORDER_INDEX,
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${PERSON_NAME_ORDER_INDEX}" ON "${schema}".persons
             ((${personNameOrder('persons')}), cedula)`,
          'por nombre',
        ],
        [
          AFFILIATE_CEDULA_ORDER_INDEX,
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${AFFILIATE_CEDULA_ORDER_INDEX}" ON "${schema}".affiliates
             ((length("personCedula")), "personCedula")`,
          'de afiliados por cédula',
        ],
        [
          AFFILIATE_UPLOADED_INDEX,
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${AFFILIATE_UPLOADED_INDEX}" ON "${schema}".affiliates
             ("uploadedAt") WHERE "uploadedAt" IS NOT NULL`,
          'de las últimas fotos',
        ],
        [
          CALLS_CALLED_AT_INDEX,
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${CALLS_CALLED_AT_INDEX}" ON "${schema}".call_logs
             ("calledAt", id)`,
          'del historial de llamadas',
        ],
      ];
      for (const [name, create, label] of indexes) {
        const found: Array<{ valid: boolean }> = await runner.query(
          `SELECT i.indisvalid AS valid FROM pg_index i
             JOIN pg_class c ON c.oid = i.indexrelid
             JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = $2`,
          [schema, name],
        );
        if (found[0]?.valid) continue;
        // A medio armar (se cayó el servidor, o falló la vez anterior): se rehace
        if (found[0])
          await runner.query(
            `DROP INDEX CONCURRENTLY IF EXISTS "${schema}"."${name}"`,
          );
        await runner.query(create);
        logger.log(
          `Índice ${label} listo en la campaña ${campaignId} (${((Date.now() - started) / 1000).toFixed(1)} s)`,
        );
      }
    } finally {
      await runner.query('RESET lock_timeout');
      await runner.query('SELECT pg_advisory_unlock($1)', [SEARCH_LOCK]);
    }
  } finally {
    await runner.release();
  }
}

// Una conexión con el candado del índice. El candado se pide de a ratos y no
// esperando en la base: CONCURRENTLY espera a que terminen las consultas que ya
// estaban, y una que se quedara esperando el candado sería un abrazo mortal
// (deadlock). Mientras no lo tiene, suelta la conexión: con todas las campañas
// arrancando a la vez, esperar con la conexión tomada dejaba sin conexiones a los
// demás pedidos (n.º 178).
async function lockedRunner(main: DataSource): Promise<QueryRunner> {
  for (;;) {
    const runner = main.createQueryRunner();
    try {
      await runner.connect();
      const [{ ok }] = (await runner.query(
        'SELECT pg_try_advisory_lock($1) AS ok',
        [SEARCH_LOCK],
      )) as Array<{ ok: boolean }>;
      if (ok) return runner;
    } catch (err) {
      await runner.release();
      throw err;
    }
    await runner.release();
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
  }
}
