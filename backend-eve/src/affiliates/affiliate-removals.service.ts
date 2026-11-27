import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { SUPPORT_NAME } from '../shared/support-name.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AffiliateRemoval, type RemovalReason, type RemovalSource, type ReturnHow, type ReturnVia } from './affiliate-removal.entity.js';
import { ROWS_PER_INSERT, findInParts, inParts, readInParts, sumInParts } from '../shared/in-parts.js';
import type { XlsxColumn, XlsxSheet } from '../shared/xlsx-stream.js';
import { REMOVALS_COUNTS_SQL, RETURN_HOW_TEXT, parseRemovalsQuery, removalsListSql, removalsRowsSql, type RemovalsQuery } from './affiliate-removals.rules.js';

// El rastro de los afiliados eliminados a propósito (ver affiliate-removal.entity.ts y ADR 0008).

export const REMOVAL_REASONS: Record<RemovalReason, string> = {
  fallecio: 'Falleció',
  no_vive_aqui: 'No vive aquí',
  otro_compromiso: 'Otro compromiso o no quiere participar',
  no_ubicado: 'No lo ubican',
  repetido: 'Repetido o error',
  otro: 'Otro',
};
const SOURCE_TEXT: Record<RemovalSource, string> = {
  pedagogia: 'Pedagogía de Afiliados',
  ficha: 'eliminado desde su ficha',
  lista: 'eliminado con una lista de cédulas',
  otra_vez: 'eliminado otra vez desde Validación › Afiliados eliminados',
};
// En la lista de Validación › Afiliados eliminados
const LIST_SOURCE_TEXT: Record<RemovalSource, string> = {
  pedagogia: 'Pedagogía de Afiliados',
  ficha: 'Su ficha',
  lista: 'Lista de cédulas',
  otra_vez: 'Eliminado otra vez',
};
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PAGE_MAX = 100;

// El motivo que llega de la pantalla (opcional): uno de la lista y una nota corta
export function cleanReason(reasonInput: unknown, noteInput: unknown): { reason: RemovalReason | null; reasonNote: string | null } {
  const reason = typeof reasonInput === 'string' && reasonInput in REMOVAL_REASONS ? (reasonInput as RemovalReason) : null;
  if (reasonInput !== undefined && reasonInput !== null && reasonInput !== '' && !reason) throw new BadRequestException('Ese motivo no está en la lista');
  const note = typeof noteInput === 'string' ? noteInput.trim().replace(/\s+/g, ' ').slice(0, 300) : '';
  return { reason, reasonNote: note || null };
}

// «3 nov 2026», en hora de Colombia (UTC-5)
export function dayText(value: Date | string): string {
  const d = new Date(new Date(value).getTime() - 5 * 3_600_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export interface RemovalInfo {
  id: number;
  personCedula: string;
  source: RemovalSource;
  reason: RemovalReason | null;
  reasonNote: string | null;
  roundName: string | null;
  flaggedByName: string | null;
  removedByName: string;
  removedAt: Date;
}

// Lo que ve el verificador: «Ya se eliminó como afiliado el 3 nov 2026 ·
// Pedagogía de Afiliados (Ronda 1): No vive aquí · lo marcó Ana Pérez»
export function removalText(r: RemovalInfo): string {
  const where = r.source === 'pedagogia' && r.roundName ? `${SOURCE_TEXT.pedagogia} (${r.roundName})` : SOURCE_TEXT[r.source];
  const why = [r.reason ? REMOVAL_REASONS[r.reason] : null, r.reasonNote].filter(Boolean).join(': ');
  const who = r.source === 'pedagogia' ? (r.flaggedByName ? `lo marcó ${r.flaggedByName}` : null) : r.removedByName ? `lo eliminó ${r.removedByName}` : null;
  return [`Ya se eliminó como afiliado el ${dayText(r.removedAt)}`, why ? `${where}: ${why}` : where, who].filter(Boolean).join(' · ');
}

export interface RemovalExtra {
  reason?: RemovalReason | null;
  reasonNote?: string | null;
  roundName?: string | null;
  flaggedByName?: string | null;
}

@Injectable()
export class AffiliateRemovalsService {
  constructor(
    @InjectRepository(AffiliateRemoval)
    private readonly repo: Repository<AffiliateRemoval>,
  ) {}

  // El nombre de quien hace algo (su persona, o el usuario si no tiene)
  async whoName(user: { username?: string; personCedula?: string | null; impersonatedBy?: string | null } | undefined): Promise<string> {
    const username = user?.username ?? '';
    let name = '';
    if (user?.personCedula) {
      const [p] = (await this.repo.query(`SELECT trim(concat_ws(' ', "firstName", "lastName")) AS name FROM persons WHERE cedula = $1`, [
        user.personCedula,
      ])) as Array<{ name: string }>;
      name = p?.name ?? '';
    }
    // El Super Admin dando soporte: «Soporte de EVE», sin su usuario (la campaña lo ve en el rastro y en «lo metió»;
    // como en el resto de la app, hallazgo n.º 36)
    if (user?.impersonatedBy) return SUPPORT_NAME;
    return name || username || 'Admin';
  }

  // Antes de borrar: el rastro de cada cédula que sí es afiliado (con su líder y coordinador de ese día).
  // byCedula: lo propio de cada una (en Pedagogía, el motivo y quién lo marcó).
  async record(
    cedulas: string[],
    source: RemovalSource,
    removedByName: string,
    common: RemovalExtra = {},
    byCedula: Map<string, RemovalExtra> = new Map(),
  ): Promise<number> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return 0;
    const rows = await findInParts(
      unique,
      (part) =>
        this.repo.query(
          `SELECT a."personCedula" AS cedula, trim(concat_ws(' ', p."firstName", p."lastName")) AS name, a."leaderCedula" AS "leaderCedula",
                  nullif(trim(concat_ws(' ', lp."firstName", lp."lastName")), '') AS "leaderName",
                  nullif(trim(concat_ws(' ', cp."firstName", cp."lastName")), '') AS "coordinatorName"
             FROM affiliates a
             LEFT JOIN persons p ON p.cedula = a."personCedula"
             LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
             LEFT JOIN persons lp ON lp.cedula = a."leaderCedula"
             LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
            WHERE a."personCedula" = ANY($1)`,
          [part],
        ) as Promise<Array<{ cedula: string; name: string; leaderCedula: string | null; leaderName: string | null; coordinatorName: string | null }>>,
    );
    const entities = rows.map((r) => {
      const extra = { ...common, ...byCedula.get(r.cedula) };
      return this.repo.create({
        personCedula: r.cedula,
        name: r.name ?? '',
        leaderCedula: r.leaderCedula,
        leaderName: r.leaderName,
        coordinatorName: r.coordinatorName,
        source,
        reason: extra.reason ?? null,
        reasonNote: extra.reasonNote ?? null,
        roundName: extra.roundName ?? null,
        flaggedByName: extra.flaggedByName ?? null,
        removedByName: removedByName.slice(0, 160),
      });
    });
    for (const part of inParts(entities, ROWS_PER_INSERT)) await this.repo.save(part);
    return entities.length;
  }

  // La última eliminación sin volver de cada cédula (las que no tienen, no salen)
  async openFor(cedulas: string[]): Promise<Map<string, RemovalInfo>> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const rows = await findInParts(
      unique,
      (part) =>
        this.repo.query(
          `SELECT DISTINCT ON (r."personCedula") r.id, r."personCedula", r.source, r.reason, r."reasonNote", r."roundName",
                  r."flaggedByName", r."removedByName", r."removedAt"
             FROM affiliate_removals r
            WHERE r."personCedula" = ANY($1) AND r."returnedAt" IS NULL
            ORDER BY r."personCedula", r."removedAt" DESC, r.id DESC`,
          [part],
        ) as Promise<RemovalInfo[]>,
    );
    return new Map(rows.map((r) => [r.personCedula, r]));
  }

  // Volvieron a entrar como afiliados: lo del Admin queda revisado; lo de otro, pendiente para él (salvo que el Admin
  // ya lo haya visto: al integrar una planilla con la marca «ya se había eliminado»)
  async markReturned(
    cedulas: string[],
    via: ReturnVia,
    byName: string,
    now = new Date(),
    reviewed = via === 'admin',
    how: ReturnHow | null = null,
  ): Promise<number> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return 0;
    return sumInParts(
      unique,
      async (part) =>
        (
          await this.repo.update(
            { personCedula: In(part), returnedAt: IsNull() },
            { returnedAt: now, returnedVia: via, returnedByName: byName.slice(0, 160), reviewedAt: reviewed ? now : null, returnedHow: how },
          )
        ).affected,
    );
  }

  // «Borrar TODO»: si se borra la base y se sube otra vez, no hay nada que avisar
  async clearAll(): Promise<number> {
    const before = await this.repo.count();
    await this.repo.createQueryBuilder().delete().from(AffiliateRemoval).execute();
    return before;
  }

  // ---- «Volvieron a entrar» (Admin) ----

  pendingCount(): Promise<number> {
    return this.repo.count({ where: { returnedVia: 'digitado', reviewedAt: IsNull() } });
  }

  // «Dejarlo»: el Admin ya lo vio y se queda como afiliado
  async keep(id: number, now = new Date()) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row || row.returnedVia !== 'digitado') throw new NotFoundException('Ese registro ya no está');
    await this.repo.update({ id }, { reviewedAt: now });
    return { ok: true };
  }

  // Después de «Eliminar otra vez»: el que volvió ya está visto
  async closeReturn(id: number, now = new Date()) {
    await this.repo.update({ id }, { reviewedAt: now });
  }

  // Lo mismo para varias cédulas (eliminar otra vez a varios): lo que tenían por revisar queda visto
  async closeReturnsFor(cedulas: string[], now = new Date()): Promise<number> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    return sumInParts(
      unique,
      async (part) => (await this.repo.update({ personCedula: In(part), returnedVia: 'digitado', reviewedAt: IsNull() }, { reviewedAt: now })).affected,
    );
  }

  // La última eliminación de cada cédula (haya vuelto o no): para eliminar otra vez con el mismo motivo
  async latestFor(cedulas: string[]): Promise<Map<string, AffiliateRemoval>> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const rows = await findInParts(
      unique,
      (part) =>
        this.repo.query(
          `SELECT DISTINCT ON (r."personCedula") r.* FROM affiliate_removals r
            WHERE r."personCedula" = ANY($1) ORDER BY r."personCedula", r."removedAt" DESC, r.id DESC`,
          [part],
        ) as Promise<AffiliateRemoval[]>,
    );
    return new Map(rows.map((r) => [r.personCedula, r]));
  }

  // ---- Validación › Afiliados eliminados (punto 77) ----

  // Cuántos hay en cada pestaña (el número del menú es el de «Por revisar»)
  async tabCounts(): Promise<{ revisar: number; volvieron: number; siguen: number }> {
    const [r] = (await this.repo.query(REMOVALS_COUNTS_SQL)) as Array<{ revisar: number; volvieron: number; siguen: number }>;
    return { revisar: r?.revisar ?? 0, volvieron: r?.volvieron ?? 0, siguen: r?.siguen ?? 0 };
  }

  // Una página de una pestaña, con sus filtros (de a 30; máximo 100)
  async list(query: Record<string, unknown>) {
    const q = parseRemovalsQuery(query);
    const int = (v: unknown, fallback: number) => (typeof v === 'string' || typeof v === 'number' ? Number.parseInt(String(v), 10) || fallback : fallback);
    const limit = Math.min(PAGE_MAX, Math.max(1, int(query.limit, 30)));
    const offset = Math.max(0, int(query.offset, 0));
    const params: unknown[] = [];
    const sql = removalsListSql(q, params);
    const [rows, [{ total }], counts] = await Promise.all([
      this.repo.query(removalsRowsSql(sql, `LIMIT ${limit} OFFSET ${offset}`), params) as Promise<RemovalListRow[]>,
      this.repo.query(`SELECT count(*)::int AS total ${sql.from} ${sql.where}`, params) as Promise<Array<{ total: number }>>,
      this.tabCounts(),
    ]);
    return { tab: q.tab, rows: rows.map(listRow), total, counts };
  }

  // El Excel de lo que se ve (la pestaña con sus filtros), de a partes
  async exportSheet(query: Record<string, unknown>, dataSource = this.repo.manager.connection): Promise<{ q: RemovalsQuery; total: number; sheet: XlsxSheet }> {
    const q = parseRemovalsQuery(query);
    const params: unknown[] = [];
    const sql = removalsListSql(q, params);
    const [{ total }] = (await this.repo.query(`SELECT count(*)::int AS total ${sql.from} ${sql.where}`, params)) as Array<{ total: number }>;
    const columns = removalsExcelColumns(q.tab);
    const full = removalsRowsSql(sql);
    async function* rows() {
      for await (const part of readInParts<RemovalListRow>(dataSource, full, params, undefined, { whole: true }))
        yield part.map((r) => removalsExcelRow(listRow(r), q.tab));
    }
    const name = { revisar: 'Por revisar', volvieron: 'Volvieron a entrar', siguen: 'Siguen eliminados' }[q.tab];
    return { q, total, sheet: { name, columns, rows: rows(), empty: 'Nadie con esos filtros' } };
  }

  find(id: number) {
    return this.repo.findOne({ where: { id } });
  }

  // En la ficha: lo que pasó con esta cédula (lo más nuevo primero)
  async historyFor(cedula: string) {
    const rows = await this.repo.find({ where: { personCedula: cedula }, order: { removedAt: 'DESC', id: 'DESC' }, take: 5 });
    return rows.map((r) => ({
      id: r.id,
      text: removalText(r),
      removedAt: r.removedAt,
      returnedAt: r.returnedAt,
      returnedVia: r.returnedVia,
      returnedByName: r.returnedByName,
    }));
  }
}

// ---- La lista de Validación › Afiliados eliminados ----

export interface RemovalListRow {
  id: number;
  personCedula: string;
  name: string;
  leaderCedula: string | null;
  leaderName: string | null;
  coordinatorName: string | null;
  source: RemovalSource;
  reason: RemovalReason | null;
  reasonNote: string | null;
  roundName: string | null;
  flaggedByName: string | null;
  removedByName: string;
  removedAt: Date;
  returnedAt: Date | null;
  returnedVia: ReturnVia | null;
  returnedByName: string | null;
  reviewedAt: Date | null;
  returnedHow: ReturnHow | null;
  nowLeaderName: string | null;
  coordinatorCedula: string | null;
  nowCoordinatorName: string | null;
}

export function listRow(r: RemovalListRow) {
  const where = r.source === 'pedagogia' && r.roundName ? `${LIST_SOURCE_TEXT.pedagogia} (${r.roundName})` : LIST_SOURCE_TEXT[r.source] ?? r.source;
  const why = [r.reason ? REMOVAL_REASONS[r.reason] : null, r.reasonNote].filter(Boolean).join(': ') || null;
  const who = r.source === 'pedagogia' ? (r.flaggedByName ? `lo marcó ${r.flaggedByName}` : null) : r.removedByName ? `lo eliminó ${r.removedByName}` : null;
  return {
    id: r.id,
    cedula: r.personCedula,
    name: r.name,
    removedAt: r.removedAt,
    where,
    why,
    who,
    leaderName: r.leaderName,
    coordinatorName: r.coordinatorName,
    returnedAt: r.returnedAt,
    how: r.returnedAt ? r.returnedHow : null,
    howText: r.returnedAt && r.returnedHow ? RETURN_HOW_TEXT[r.returnedHow] : null,
    returnedByName: r.returnedByName,
    // Volvió sin que nadie lo viera y el Admin todavía no decide
    pending: r.returnedVia === 'digitado' && !r.reviewedAt,
    // «Dejarlo»: entró directo y el Admin lo dejó
    kept: r.returnedVia === 'digitado' && r.returnedHow !== 'planilla' && r.returnedHow !== 'coordinador' && !!r.reviewedAt,
    nowLeaderName: r.nowLeaderName,
    nowCoordinatorName: r.nowCoordinatorName,
  };
}

// Fechas del Excel: el día en Colombia (2026-11-27)
const excelDay = (d: Date | string | null) => (d ? new Date(new Date(d).getTime() - 5 * 3_600_000).toISOString().slice(0, 10) : '');

export function removalsExcelColumns(tab: 'revisar' | 'volvieron' | 'siguen'): XlsxColumn[] {
  const common: XlsxColumn[] = [
    { title: 'Cédula', width: 14 },
    { title: 'Nombre', width: 30 },
    { title: 'Se eliminó', width: 12 },
    { title: 'Dónde', width: 30 },
    { title: 'Motivo', width: 30 },
    { title: 'Quién', width: 26 },
    { title: 'Era del líder', width: 26 },
  ];
  if (tab === 'siguen') return [...common, { title: 'Coordinador de ese día', width: 26 }];
  return [
    ...common,
    { title: 'Volvió', width: 12 },
    { title: 'Cómo volvió', width: 24 },
    { title: 'Quién lo metió', width: 26 },
    { title: 'Líder ahora', width: 26 },
    { title: 'Coordinador ahora', width: 26 },
    { title: 'Estado', width: 16 },
  ];
}

export function removalsExcelRow(r: ReturnType<typeof listRow>, tab: 'revisar' | 'volvieron' | 'siguen'): Record<string, string> {
  const row: Record<string, string> = {
    Cédula: r.cedula,
    Nombre: r.name,
    'Se eliminó': excelDay(r.removedAt),
    Dónde: r.where,
    Motivo: r.why ?? '',
    Quién: r.who ?? '',
    'Era del líder': r.leaderName ?? '',
  };
  if (tab === 'siguen') return { ...row, 'Coordinador de ese día': r.coordinatorName ?? '' };
  return {
    ...row,
    Volvió: excelDay(r.returnedAt),
    'Cómo volvió': r.howText ?? '',
    'Quién lo metió': r.returnedByName ?? '',
    'Líder ahora': r.nowLeaderName ?? '',
    'Coordinador ahora': r.nowCoordinatorName ?? '',
    Estado: r.pending ? 'Por revisar' : r.kept ? 'Lo dejaste' : '',
  };
}
