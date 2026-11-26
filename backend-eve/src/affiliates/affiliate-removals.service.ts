import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AffiliateRemoval, type RemovalReason, type RemovalSource, type ReturnVia } from './affiliate-removal.entity.js';
import { ROWS_PER_INSERT, findInParts, inParts, sumInParts } from '../shared/in-parts.js';
import { likePattern, normText, numberedParams, wordsCondition } from '../people/person-search.js';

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
    const base = name || username || 'Admin';
    return user?.impersonatedBy ? `${user.impersonatedBy} (como ${base})` : base;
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
  async markReturned(cedulas: string[], via: ReturnVia, byName: string, now = new Date(), reviewed = via === 'admin'): Promise<number> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    if (unique.length === 0) return 0;
    return sumInParts(
      unique,
      async (part) =>
        (
          await this.repo.update(
            { personCedula: In(part), returnedAt: IsNull() },
            { returnedAt: now, returnedVia: via, returnedByName: byName.slice(0, 160), reviewedAt: reviewed ? now : null },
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

  async returns(query: Record<string, unknown>) {
    const int = (v: unknown, fallback: number) => (typeof v === 'string' || typeof v === 'number' ? Number.parseInt(String(v), 10) || fallback : fallback);
    const limit = Math.min(PAGE_MAX, Math.max(1, int(query.limit, 30)));
    const offset = Math.max(0, int(query.offset, 0));
    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
    const params: unknown[] = [];
    let where = `r."returnedVia" = 'digitado' AND r."reviewedAt" IS NULL`;
    // Palabra por palabra y sin tildes (ver person-search.ts)
    const words = wordsCondition(normText('r."personCedula"', 'r.name', 'r."leaderName"', 'r."returnedByName"'), search, numberedParams(params));
    if (words) where += ` AND ${words}`;
    const [rows, [{ total }]] = await Promise.all([
      this.repo.query(
        `SELECT r.*, a."leaderCedula" AS "nowLeaderCedula",
                nullif(trim(concat_ws(' ', lp."firstName", lp."lastName")), '') AS "nowLeaderName"
           FROM affiliate_removals r
           LEFT JOIN affiliates a ON a."personCedula" = r."personCedula"
           LEFT JOIN persons lp ON lp.cedula = a."leaderCedula"
          WHERE ${where}
          ORDER BY r."returnedAt" DESC, r.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<Array<AffiliateRemoval & { nowLeaderCedula: string | null; nowLeaderName: string | null }>>,
      this.repo.query(`SELECT count(*)::int AS total FROM affiliate_removals r WHERE ${where}`, params) as Promise<Array<{ total: number }>>,
    ]);
    return { rows: rows.map((r) => Object.assign({}, r, { text: removalText(r) })), total };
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
