import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Búsqueda rápida de personas (Buscar, Organización › Afiliados, Llamadas).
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
// vez, uno arma el índice y el otro espera y luego lo ve listo.
const SEARCH_LOCK = 724_362;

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

// "Contiene" lo buscado, sin tildes ni mayúsculas. param: el parámetro con el
// patrón de likePattern (':like' en TypeORM, '$1' en SQL a mano).
export function personSearchCondition(alias: string, param: string): string {
  return `${personSearchText(alias)} LIKE public.eve_norm(${param})`;
}

// "%lo buscado%", con %, _ y \ tomados como letras
export function likePattern(query: string): string {
  return `%${query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// ¿Esta búsqueda puede usar el índice? (3 letras o más, y el índice de la
// campaña de la petición ya listo)
export function canUseSearchIndex(query: string | null | undefined): boolean {
  const campaignId = tenantStorage.getStore()?.campaignId;
  return (
    (query ?? '').trim().length >= SEARCH_MIN_LENGTH &&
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
  const runner = main.createQueryRunner();
  const started = Date.now();
  try {
    await runner.connect();
    // El candado se pide de a ratos y no esperando en la base: CONCURRENTLY
    // espera a que terminen las consultas que ya estaban, y una que se quedara
    // esperando el candado sería un abrazo mortal (deadlock).
    while (
      !(
        await runner.query('SELECT pg_try_advisory_lock($1) AS ok', [
          SEARCH_LOCK,
        ])
      )[0].ok
    )
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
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
      await runner.query('SELECT pg_advisory_unlock($1)', [SEARCH_LOCK]);
    }
  } finally {
    await runner.release();
  }
}
