import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { XlsxSheet } from '../shared/xlsx-stream.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { approvedIn, CampaignVerifyService, fullName, photoAfter, text } from './campaign-verify.service.js';
import { personPhotos } from './verify-photos.js';
import { canAskReview, recordsWhere, REJECT_REASONS, rejectText, ROLE_LABELS, schemaOf, statusesSql } from './verify-rules.js';
import { normText, numberedParams, wordsCondition } from '../people/person-search.js';

// La campaña de origen: «Verificación» (la otra campaña la está verificando
// antes de integrarla). Todo lo que pasó con su gente: el resumen, por
// coordinador y por motivo, lo que no entró (con «pedir revisión» si pudo ser
// un error), lo que entró y lo aprobado que espera. Nunca se dice qué
// digitador de la otra campaña lo decidió (para que nadie lo presione).

const PAGE_MAX = 200;
const EXPORT_PART = 20_000;
const page = (query: Record<string, unknown>) => ({
  limit: Math.min(Math.max(Number(query.limit) || 50, 1), PAGE_MAX),
  offset: Math.max(Number(query.offset) || 0, 0),
});
// Lo que vio el usuario en la pantalla, como texto del Excel: «2 nov 2026»
// (un solo formateador para todas las filas: crearlo en cada una era 30 veces más lento)
const DAY_TEXT = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' });
const dayText = (d: Date | string | null) => (d ? DAY_TEXT.format(new Date(d)) : '');

@Injectable()
export class VerifyOriginService {
  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    private readonly verify: CampaignVerifyService,
  ) {}

  // Esta campaña (la de origen) y la otra (la que la verifica)
  private async current() {
    const campaignId = this.tenancy.currentCampaignId();
    if (campaignId === undefined) throw new NotFoundException('No se encontró la campaña');
    const setup = await this.verify.setupOf(campaignId);
    if (!setup?.enabled) throw new NotFoundException('Tu campaña no se está verificando');
    const destination = this.tenancy.findCampaign(setup.destinationId);
    return { campaignId, S: schemaOf(campaignId), D: schemaOf(setup.destinationId), destination: { id: setup.destinationId, name: destination?.name ?? '' } };
  }

  // Resumen: cuántos entraron, cuántos aprobados esperan, por corregir, no
  // entraron y por verificar; por coordinador y por qué no entraron
  async summary() {
    const { S, destination } = await this.current();
    const [groups, coordinators, [last]] = await Promise.all([
      this.main.query(
        `SELECT s.coord, s.status, (s."integratedAt" IS NOT NULL) AS integrated, CASE WHEN s.status = 'rejected' THEN s."decidedReason" END AS reason,
                count(*)::int AS n
           FROM (${statusesSql(S)}) s GROUP BY 1, 2, 3, 4`,
      ) as Promise<Array<{ coord: string; status: string; integrated: boolean; reason: string | null; n: number }>>,
      this.main.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName" FROM ${S}.coordinators c LEFT JOIN ${S}.persons p ON p.cedula = c."personCedula"`,
      ) as Promise<Array<Record<string, any>>>,
      this.main.query(`SELECT max("integratedAt") AS at FROM ${S}.campaign_verify_records`) as Promise<Array<{ at: Date | null }>>,
    ]);
    const empty = () => ({ total: 0, integrated: 0, approved: 0, returned: 0, rejected: 0, pending: 0 });
    const totals = empty();
    const byCoord = new Map<string, ReturnType<typeof empty>>();
    const byReason = new Map<string, number>();
    for (const g of groups) {
      // Lo que ya entró cuenta como «Entraron», aunque después le cambien los datos
      const key = g.integrated ? 'integrated' : APPROVED_STATUSES.has(g.status) ? 'approved' : (g.status as 'returned' | 'rejected' | 'pending');
      const c = byCoord.get(g.coord) ?? empty();
      for (const t of [totals, c]) {
        t.total += g.n;
        t[key] += g.n;
      }
      byCoord.set(g.coord, c);
      if (key === 'rejected') byReason.set(g.reason ?? 'other', (byReason.get(g.reason ?? 'other') ?? 0) + g.n);
    }
    const coordName = new Map(coordinators.map((c) => [c.cedula, fullName(c.firstName, c.lastName) || c.cedula]));
    return {
      destination,
      totals,
      lastIntegratedAt: last?.at ?? null,
      coordinators: [...byCoord.entries()]
        .map(([cedula, c]) => ({ cedula, name: coordName.get(cedula) ?? cedula, ...c }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es')),
      reasons: [...byReason.entries()]
        .map(([reason, n]) => ({ reason, label: REJECT_REASONS[reason as keyof typeof REJECT_REASONS] ?? 'Otro', n, reviewable: canAskReview(reason) }))
        .sort((a, b) => b.n - a.n),
    };
  }

  // Filtros comunes: coordinador y lo que se busca (cédula o nombre)
  private filters(query: Record<string, unknown>, params: unknown[]) {
    const where: string[] = [];
    const coordinator = text(query.coordinator);
    if (coordinator) {
      params.push(coordinator);
      where.push(`s.coord = $${params.length}`);
    }
    // Palabra por palabra, por nombre o cédula (ver person-search.ts)
    const search = wordsCondition(normText('p."firstName"', 'p."lastName"', 's.cedula'), text(query.q), numberedParams(params));
    if (search) where.push(search);
    return where;
  }

  // «No entraron»: cada uno con su motivo y su nota; si el motivo pudo ser un
  // error, se puede pedir que lo revisen otra vez
  async rejectedList(query: Record<string, unknown>, all = false) {
    const { S } = await this.current();
    const params: unknown[] = [];
    const where = ["s.status = 'rejected'", 's."integratedAt" IS NULL', ...this.filters(query, params)];
    const reason = text(query.reason);
    if (reason) {
      params.push(reason);
      where.push(`v.reason = $${params.length}`);
    }
    const { limit, offset } = all ? { limit: EXPORT_PART, offset: Number(query.offset) || 0 } : page(query);
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT s.cedula, s.level, v.reason, v.note, v."decidedAt", v."reviewAskedAt", p."firstName", p."lastName", p."photoPath", p."photoAt",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              count(*) OVER () AS "totalRows"
         FROM (${statusesSql(S, undefined, recordsWhere(S, "status = 'rejected'"))}) s
         JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.persons lp ON lp.cedula = CASE WHEN s.level = 2 THEN s.leader END
         LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
        WHERE ${where.join(' AND ')}
        ORDER BY v."decidedAt" DESC NULLS LAST, s.cedula
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    // Los que no entraron por la foto la traen (para verla y cambiarla al pedir revisión); el Excel no
    const photos = all ? new Map() : await personPhotos(rows.filter((r) => r.reason === 'fake_photo'));
    return {
      total: rows[0] ? Number(rows[0].totalRows) : 0,
      rows: rows.map((r) => {
        const level = Number(r.level);
        return {
          cedula: r.cedula,
          firstName: r.firstName,
          lastName: r.lastName,
          ...(r.reason === 'fake_photo' && !all ? { photo: photos.get(r.cedula) ?? null, photoChanged: photoAfter(r.photoAt, r.decidedAt) } : {}),
          role: ROLE_LABELS[level],
          level,
          leaderName: level === 2 ? fullName(r.leaderFirst, r.leaderLast) || null : null,
          coordinatorName: fullName(r.coordFirst, r.coordLast) || null,
          reason: r.reason,
          reasonText: rejectText(r.reason, r.note),
          note: r.reason === 'other' ? null : r.note,
          at: r.decidedAt,
          // Ya se había pedido revisarlo y lo volvieron a dejar por fuera
          askedBefore: !!r.reviewAskedAt,
          canReview: canAskReview(r.reason),
          canChangeCedula: level === 2,
        };
      }),
    };
  }

  // «Entraron» (ya están en la otra campaña, y cómo quedaron) o los aprobados
  // que esperan la próxima integración (mode=waiting)
  async integratedList(query: Record<string, unknown>, all = false) {
    const { S, D, destination } = await this.current();
    const waiting = text(query.mode) === 'waiting';
    const params: unknown[] = [];
    const where = [waiting ? `s.status IN ${approvedIn} AND s."integratedAt" IS NULL` : 's."integratedAt" IS NOT NULL', ...this.filters(query, params)];
    const { limit, offset } = all ? { limit: EXPORT_PART, offset: Number(query.offset) || 0 } : page(query);
    const pick = waiting ? `status IN ${approvedIn} AND "integratedAt" IS NULL` : '"integratedAt" IS NOT NULL';
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT s.cedula, s.level, s.leader, s.coord, s."integratedAt", p."firstName", p."lastName",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              ${waiting ? 'lv.status AS "leaderStatus", cv.status AS "coordStatus",' : ''}
              da."leaderCedula" AS "destLeader", dlp."firstName" AS "destLeaderFirst", dlp."lastName" AS "destLeaderLast",
              dl."coordinatorCedula" AS "destCoord", (dc."personCedula" IS NOT NULL) AS "destIsCoord",
              count(*) OVER () AS "totalRows"
         FROM (${statusesSql(S, undefined, recordsWhere(S, pick))}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.persons lp ON lp.cedula = CASE WHEN s.level = 2 THEN s.leader END
         LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
         ${waiting ? `LEFT JOIN ${S}.campaign_verify_records lv ON lv.cedula = s.leader LEFT JOIN ${S}.campaign_verify_records cv ON cv.cedula = s.coord` : ''}
         -- Dónde quedó en la otra campaña: solo si se decidió (y entró) para el destino de hoy. Si el Super Admin pasó
         -- la verificación a otro destino, el de hoy no tiene por qué contarle a esta quién es esa persona allá (n.º 10)
         LEFT JOIN ${S}.campaign_verify_records rd ON rd.cedula = s.cedula AND rd."destinationId" = ${Number(destination.id)}
         LEFT JOIN ${D}.affiliates da ON rd.cedula IS NOT NULL AND da."personCedula" = s.cedula
         LEFT JOIN ${D}.persons dlp ON dlp.cedula = da."leaderCedula"
         LEFT JOIN ${D}.leaders dl ON rd.cedula IS NOT NULL AND dl."personCedula" = s.cedula
         LEFT JOIN ${D}.coordinators dc ON rd.cedula IS NOT NULL AND dc."personCedula" = s.cedula
        WHERE ${where.join(' AND ')}
        ORDER BY ${waiting ? 's.level, ' : 's."integratedAt" DESC, '}p."firstName", p."lastName", s.cedula
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    const approved = (status: string | null) => status === 'ok' || status === 'unlisted';
    return {
      total: rows[0] ? Number(rows[0].totalRows) : 0,
      rows: rows.map((r) => {
        const level = Number(r.level);
        // Dónde quedó en la otra campaña
        let place: { kind: string; name: string | null } = { kind: 'there', name: null };
        if (level === 2 && r.destLeader) {
          place = r.destLeader === r.leader ? { kind: 'sameLeader', name: null } : { kind: 'otherLeader', name: fullName(r.destLeaderFirst, r.destLeaderLast) || null };
        } else if (level === 1 && r.destCoord) place = { kind: r.destCoord === r.coord ? 'sameCoordinator' : 'otherCoordinator', name: null };
        else if (level === 0 && r.destIsCoord) place = { kind: 'coordinator', name: null };
        // Aprobado que espera: ¿espera a su líder o a su coordinador?
        const waitsFor = waiting
          ? level === 2 && !approved(r.leaderStatus)
            ? 'leader'
            : level >= 1 && !approved(r.coordStatus)
              ? 'coordinator'
              : null
          : null;
        return {
          cedula: r.cedula,
          firstName: r.firstName,
          lastName: r.lastName,
          role: ROLE_LABELS[level],
          level,
          leaderName: level === 2 ? fullName(r.leaderFirst, r.leaderLast) || null : null,
          coordinatorName: fullName(r.coordFirst, r.coordLast) || null,
          at: r.integratedAt,
          place: waiting ? null : place,
          waitsFor,
        };
      }),
    };
  }

  // El Excel de lo que se ve: por coordinador, los que no entraron, los que entraron o los
  // aprobados que esperan. Las filas se leen de EXPORT_PART en EXPORT_PART mientras sale el
  // archivo (punto 58: ver shared/xlsx-stream.ts); lo que pueda fallar se revisa antes.
  async exportExcel(query: Record<string, unknown>): Promise<{ sheet: XlsxSheet; fileName: string }> {
    const what = text(query.what);
    const { destination } = await this.current();
    let sheet: XlsxSheet;
    if (what === 'coordinators') {
      const s = await this.summary();
      sheet = {
        name: 'Por coordinador',
        columns: ['Coordinador', 'Cédula', 'Personas', 'Entraron', 'Aprobados, esperan', 'Por corregir', 'No entraron', 'Por verificar'].map((title) => ({ title })),
        rows: [
          s.coordinators.map((c) => ({
            Coordinador: c.name,
            Cédula: c.cedula,
            Personas: c.total,
            Entraron: c.integrated,
            'Aprobados, esperan': c.approved,
            'Por corregir': c.returned,
            'No entraron': c.rejected,
            'Por verificar': c.pending,
          })),
        ],
      };
    } else if (what === 'rejected') {
      const list = (offset: number) => this.rejectedList({ ...query, offset }, true);
      sheet = {
        name: 'No entraron',
        columns: ['Cédula', 'Nombres', 'Apellidos', 'Rol', 'Líder', 'Coordinador', 'Motivo', 'Nota', 'Fecha'].map((title) => ({ title })),
        rows: (async function* () {
          for (let offset = 0; ; offset += EXPORT_PART) {
            const part = await list(offset);
            yield part.rows.map((r) => ({
              Cédula: r.cedula,
              Nombres: r.firstName ?? '',
              Apellidos: r.lastName ?? '',
              Rol: r.role,
              Líder: r.leaderName ?? '',
              Coordinador: r.coordinatorName ?? '',
              Motivo: r.reasonText,
              Nota: r.note ?? '',
              Fecha: dayText(r.at),
            }));
            if (part.rows.length < EXPORT_PART) break;
          }
        })(),
      };
    } else if (what === 'integrated' || what === 'waiting') {
      const waiting = what === 'waiting';
      const placeColumn = `En «${destination.name}»`;
      const list = (offset: number) => this.integratedList({ ...query, mode: waiting ? 'waiting' : 'in', offset }, true);
      sheet = {
        name: waiting ? 'Aprobados que esperan' : 'Entraron',
        columns: ['Cédula', 'Nombres', 'Apellidos', 'Rol', 'Líder', 'Coordinador', ...(waiting ? ['Espera'] : ['Entró', placeColumn])].map((title) => ({ title })),
        rows: (async function* () {
          for (let offset = 0; ; offset += EXPORT_PART) {
            const part = await list(offset);
            yield part.rows.map((r) => ({
              Cédula: r.cedula,
              Nombres: r.firstName ?? '',
              Apellidos: r.lastName ?? '',
              Rol: r.role,
              Líder: r.leaderName ?? '',
              Coordinador: r.coordinatorName ?? '',
              ...(waiting
                ? { Espera: r.waitsFor === 'leader' ? 'A que aprueben a su líder' : r.waitsFor === 'coordinator' ? 'A que aprueben a su coordinador' : 'La próxima integración' }
                : { Entró: dayText(r.at), [placeColumn]: placeText(r.place) }),
            }));
            if (part.rows.length < EXPORT_PART) break;
          }
        })(),
      };
    } else throw new BadRequestException('Escoge qué descargar');
    sheet.empty = 'No hay nada que mostrar';
    const slug = sheet.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-');
    return { sheet, fileName: `verificacion-${slug}.xlsx` };
  }
}

const APPROVED_STATUSES = new Set(['ok', 'unlisted']);

// «Con su mismo líder», «Con otro líder: …», «Como coordinador»…
function placeText(place: { kind: string; name: string | null } | null): string {
  switch (place?.kind) {
    case 'sameLeader':
      return 'Con su mismo líder';
    case 'otherLeader':
      return `Con otro líder${place.name ? `: ${place.name}` : ''}`;
    case 'sameCoordinator':
      return 'Líder, con su mismo coordinador';
    case 'otherCoordinator':
      return 'Líder, con otro coordinador';
    case 'coordinator':
      return 'Coordinador';
    default:
      return 'Ya estaba';
  }
}
