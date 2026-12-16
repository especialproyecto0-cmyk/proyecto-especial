import { BadRequestException } from '@nestjs/common';
import type {
  RemovalReason,
  RemovalSource,
  ReturnHow,
} from './affiliate-removal.entity.js';
import {
  normText,
  numberedParams,
  wordsCondition,
} from '../people/person-search.js';

// Validación › Eliminados (punto 77): los afiliados que se eliminaron uno por uno, en tres pestañas.
// - revisar: volvieron a entrar sin que nadie los viera (digitador en modo directo) y el Admin no ha decidido.
// - volvieron: los que hoy son afiliados otra vez, por cualquier camino (la última vez que se eliminaron).
// - siguen: los que se eliminaron y hoy no son afiliados.
// Una persona sale una sola vez (con su última eliminación) en «volvieron» o en «siguen», según esté o no.

export type RemovalsTab = 'revisar' | 'volvieron' | 'siguen';
export const REMOVALS_TABS: RemovalsTab[] = ['revisar', 'volvieron', 'siguen'];

const REASONS: RemovalReason[] = [
  'fallecio',
  'no_vive_aqui',
  'otro_compromiso',
  'no_ubicado',
  'repetido',
  'otro',
];
const SOURCES: RemovalSource[] = ['pedagogia', 'ficha', 'lista', 'otra_vez'];
export const RETURN_HOWS: ReturnHow[] = [
  'lider',
  'directo',
  'planilla',
  'coordinador',
  'excel',
  'manual',
  'libreta',
];

export const RETURN_HOW_TEXT: Record<ReturnHow, string> = {
  directo: 'Digitado directo',
  planilla: 'Planilla integrada',
  coordinador: 'Verificado e integrado',
  excel: 'Excel del Admin',
  manual: 'A mano por el Admin',
  libreta: 'Desde la libreta del Visor',
  lider: 'Registrado como líder',
};

export interface RemovalsQuery {
  tab: RemovalsTab;
  search: string;
  reason: RemovalReason | 'none' | null;
  source: RemovalSource | null;
  how: ReturnHow | null;
  coordinator: string | null;
  from: string | null;
  to: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

// Lo que llega en la dirección (todo opcional). Lo que no está en la lista se rechaza: así un filtro mal
// escrito no muestra «todos» sin avisar.
export function parseRemovalsQuery(
  q: Record<string, unknown> = {},
): RemovalsQuery {
  const tab = str(q.tab) || 'volvieron';
  if (!REMOVALS_TABS.includes(tab as RemovalsTab))
    throw new BadRequestException('Esa pestaña no existe');
  const reason = str(q.reason);
  if (reason && reason !== 'none' && !REASONS.includes(reason as RemovalReason))
    throw new BadRequestException('Ese motivo no está en la lista');
  const source = str(q.source);
  if (source && !SOURCES.includes(source as RemovalSource))
    throw new BadRequestException('Ese «se eliminó en» no está en la lista');
  const how = str(q.how);
  if (how && !RETURN_HOWS.includes(how as ReturnHow))
    throw new BadRequestException('Ese «cómo volvió» no está en la lista');
  const from = str(q.from);
  const to = str(q.to);
  if ((from && !DAY.test(from)) || (to && !DAY.test(to)))
    throw new BadRequestException('Las fechas van como 2026-11-27');
  const coordinator = str(q.coordinator).replace(/\D/g, '').slice(0, 15);
  return {
    tab: tab as RemovalsTab,
    search: str(q.search).slice(0, 100),
    reason: (reason || null) as RemovalsQuery['reason'],
    source: (source || null) as RemovalSource | null,
    how: tab === 'siguen' ? null : ((how || null) as ReturnHow | null),
    coordinator: coordinator || null,
    from: from || null,
    to: to || null,
  };
}

// La última eliminación de cada persona (las de antes no cuentan para la lista)
const LATEST = `SELECT DISTINCT ON (r."personCedula") r.* FROM affiliate_removals r ORDER BY r."personCedula", r."removedAt" DESC, r.id DESC`;
// Los que no se sabe cómo volvieron (de antes del punto 77): digitado = directo; del Admin = a mano o Excel
export const HOW_SQL = `coalesce(x."returnedHow", CASE x."returnedVia" WHEN 'digitado' THEN 'directo' WHEN 'admin' THEN 'manual' END)`;

// La fecha que cuenta para ordenar y filtrar: cuándo volvió (o cuándo se eliminó, en «siguen»)
const dateOf = (tab: RemovalsTab) =>
  tab === 'siguen'
    ? `x."removedAt"`
    : `coalesce(x."returnedAt", x."removedAt")`;

export const REMOVALS_SELECT = `x.id, x."personCedula", x.name, x."leaderCedula", x."leaderName", x."coordinatorName", x.source, x.reason, x."reasonNote",
       x."roundName", x."flaggedByName", x."removedByName", x."removedAt", x."returnedAt", x."returnedVia", x."returnedByName",
       x."reviewedAt", ${HOW_SQL} AS "returnedHow",
       nullif(trim(concat_ws(' ', lp."firstName", lp."lastName")), '') AS "nowLeaderName",
       l."coordinatorCedula" AS "coordinatorCedula",
       nullif(trim(concat_ws(' ', cp."firstName", cp."lastName")), '') AS "nowCoordinatorName"`;

// FROM, WHERE y ORDER de una pestaña con sus filtros. Los valores van como parámetros ($1, $2…).
export function removalsListSql(
  q: RemovalsQuery,
  params: unknown[],
): { from: string; where: string; order: string } {
  const add = numberedParams(params);
  const base =
    q.tab === 'revisar'
      ? `SELECT r.* FROM affiliate_removals r WHERE r."returnedVia" = 'digitado' AND r."reviewedAt" IS NULL`
      : LATEST;
  const conds: string[] = [];
  if (q.tab === 'volvieron') conds.push(`a."personCedula" IS NOT NULL`);
  if (q.tab === 'siguen') conds.push(`a."personCedula" IS NULL`);
  // Palabra por palabra y sin tildes (ver person-search.ts): la cédula, el nombre, el líder de ese día y quién lo metió
  const words = wordsCondition(
    normText(
      'x."personCedula"',
      'x.name',
      'x."leaderName"',
      'x."returnedByName"',
    ),
    q.search,
    add,
  );
  if (words) conds.push(words);
  if (q.reason === 'none') conds.push(`x.reason IS NULL`);
  else if (q.reason) conds.push(`x.reason = ${add(q.reason)}`);
  if (q.source) conds.push(`x.source = ${add(q.source)}`);
  if (q.how) conds.push(`${HOW_SQL} = ${add(q.how)}`);
  // El coordinador de hoy del líder de hoy (si volvió) o del de ese día (si sigue afuera)
  if (q.coordinator)
    conds.push(
      `coalesce(a."leaderCedula", x."leaderCedula"::varchar) IN (SELECT l2."personCedula" FROM leaders l2 WHERE l2."coordinatorCedula" = ${add(q.coordinator)})`,
    );
  // Por día en Colombia
  if (q.from)
    conds.push(
      `(${dateOf(q.tab)} AT TIME ZONE 'America/Bogota')::date >= ${add(q.from)}::date`,
    );
  if (q.to)
    conds.push(
      `(${dateOf(q.tab)} AT TIME ZONE 'America/Bogota')::date <= ${add(q.to)}::date`,
    );
  return {
    from: `FROM (${base}) x LEFT JOIN affiliates a ON a."personCedula" = x."personCedula"`,
    where: conds.length ? `WHERE ${conds.join(' AND ')}` : '',
    order: `ORDER BY ${dateOf(q.tab)} DESC, x.id DESC`,
  };
}

// Las filas con su líder de hoy (si volvió) o el de ese día (si sigue afuera) y su coordinador de hoy. Primero se
// escogen las filas (la página: tail = LIMIT/OFFSET) y después se buscan sus líderes y coordinadores: así los
// cruces son solo con esas filas (con la base grande, cruzar antes las 20 mil tardaba ~7 s).
export function removalsRowsSql(
  sql: { from: string; where: string; order: string },
  tail = '',
): string {
  // OFFSET 0: que la base no junte las dos partes (sin el límite de la página, el Excel, volvía a cruzar los
  // líderes fila por fila sin su índice)
  return `SELECT ${REMOVALS_SELECT}
    FROM (SELECT x.*, a."leaderCedula" AS "nowLeaderCedula", coalesce(a."leaderCedula", x."leaderCedula"::varchar) AS "leaderNow"
            ${sql.from} ${sql.where} ${sql.order} ${tail || 'OFFSET 0'}) x
    LEFT JOIN persons lp ON lp.cedula = x."nowLeaderCedula"
    LEFT JOIN leaders l ON l."personCedula" = x."leaderNow"
    LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
    ${sql.order}`;
}

// Cuántos hay en cada pestaña (sin filtros): una persona cuenta una vez
export const REMOVALS_COUNTS_SQL = `SELECT
  (SELECT count(*)::int FROM affiliate_removals WHERE "returnedVia" = 'digitado' AND "reviewedAt" IS NULL) AS revisar,
  count(*) FILTER (WHERE a."personCedula" IS NOT NULL)::int AS volvieron,
  count(*) FILTER (WHERE a."personCedula" IS NULL)::int AS siguen
  FROM (SELECT DISTINCT "personCedula" FROM affiliate_removals) x
  LEFT JOIN affiliates a ON a."personCedula" = x."personCedula"`;
