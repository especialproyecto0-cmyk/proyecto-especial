import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { DataVersions } from '../tenancy/data-versions.js';
import { AutoCrossService } from '../census/auto-cross.service.js';
import { draftColumns } from '../digitizers/digitizer-sheets.service.js';
import { colombiaDayStart, parseScope } from '../digitizers/digitizer-rules.js';
import { colombiaDay } from '../digitizers/digitizer-sheets.rules.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { inParts, sumInParts } from '../shared/in-parts.js';
import { photoViewUrl } from '../storage/photo-storage.js';
import {
  APPROVED,
  CAMPAIGN_RETURN_FIELDS,
  campaignReturnText,
  cleanCampaignReturn,
  cleanDecision,
  personFingerprintSql,
  ROLE_LABELS,
  schemaOf,
  statusesSql,
  VERIFY_EDITABLE,
  VERIFY_RETURN_MAX,
  type VerifyEditable,
} from './verify-rules.js';

// Ver verify-rules.ts (qué es y las reglas). Aquí, con la base:
// - el Super Admin: prender, asignar verificadores y ver cómo va;
// - el verificador (digitador con «Verificar» de la campaña destino): su
//   cola, decidir, devolver y deshacer;
// - el admin de la campaña de origen: «Por corregir».
// Las consultas leen y escriben el schema de la campaña de origen desde la
// conexión principal (la petición es de otra campaña, o del Super Admin).

interface CurrentUser {
  username: string;
  role: string;
  personCedula?: string;
}
interface Setup {
  sourceId: number;
  destinationId: number;
  enabled: boolean;
}

const PENDING_LIMIT = 500;
const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const approvedIn = `('${APPROVED.join("','")}')`;
const rowsOf = (out: unknown): Array<Record<string, any>> => (Array.isArray(out) && Array.isArray(out[0]) ? out[0] : (out as Array<Record<string, any>>));

@Injectable()
export class CampaignVerifyService {
  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @Optional() private readonly autoCross?: AutoCrossService,
    @Optional() private readonly dataVersions?: DataVersions,
  ) {}

  // ================= Lo de las dos campañas =================

  private campaign(id: number): Campaign {
    const c = this.tenancy.findCampaign(id);
    if (!c) throw new NotFoundException('Esa campaña no existe');
    return c;
  }

  async setupOf(sourceId: number): Promise<Setup | null> {
    const rows: Setup[] = await this.main.query(
      `SELECT "sourceId", "destinationId", enabled FROM public.campaign_verify_setups WHERE "sourceId" = $1`,
      [sourceId],
    );
    return rows[0] ?? null;
  }

  // Para integrar (ver CampaignOpsService): las cédulas aprobadas de la campaña de origen
  async approved(sourceId: number, m: EntityManager | DataSource = this.main): Promise<Set<string>> {
    const rows: Array<{ cedula: string }> = await m.query(
      `SELECT s.cedula FROM (${statusesSql(schemaOf(sourceId))}) s WHERE s.status IN ${approvedIn}`,
    );
    return new Set(rows.map((r) => r.cedula));
  }

  // Lo que acaba de entrar a la campaña destino ya no se deshace
  async markIntegrated(m: EntityManager, sourceId: number, cedulas: string[], now = new Date()): Promise<void> {
    for (const part of inParts(cedulas)) {
      await m.query(
        `UPDATE ${schemaOf(sourceId)}.campaign_verify_records SET "integratedAt" = $2
          WHERE cedula = ANY($1) AND "integratedAt" IS NULL AND status IN ${approvedIn}`,
        [part, now],
      );
    }
  }

  // Los avisos de unas personas de la campaña de origen (al verificarlas):
  // cédula que no está en el censo, ya está en la campaña destino, celular o
  // dirección repetidos en la campaña de origen. Solo ayudan: se verifica todo.
  private async alertsFor(sourceId: number, destinationId: number, cedulas: string[]) {
    const out = new Map<string, Array<{ kind: string; tone: 'bad' | 'warn' | 'info'; text: string }>>();
    if (cedulas.length === 0) return out;
    const S = schemaOf(sourceId);
    const D = schemaOf(destinationId);
    const add = (cedula: string, alert: { kind: string; tone: 'bad' | 'warn' | 'info'; text: string }) => {
      if (!out.has(cedula)) out.set(cedula, []);
      out.get(cedula)!.push(alert);
    };
    const [[{ census }], inCensus, inDestination, phones, addresses] = await Promise.all([
      this.main.query(`SELECT EXISTS (SELECT 1 FROM public.census_records) AS census`) as Promise<Array<{ census: boolean }>>,
      this.main.query(`SELECT cedula FROM public.census_records WHERE cedula = ANY($1)`, [cedulas]) as Promise<Array<{ cedula: string }>>,
      this.main.query(
        `SELECT x.cedula, x.role, NULLIF(TRIM(COALESCE(lp."firstName", '') || ' ' || COALESCE(lp."lastName", '')), '') AS "leaderName"
           FROM (
             SELECT a."personCedula" AS cedula, 'affiliate' AS role, a."leaderCedula" AS leader FROM ${D}.affiliates a WHERE a."personCedula" = ANY($1)
             UNION ALL SELECT l."personCedula", 'leader', NULL FROM ${D}.leaders l WHERE l."personCedula" = ANY($1)
             UNION ALL SELECT c."personCedula", 'coordinator', NULL FROM ${D}.coordinators c WHERE c."personCedula" = ANY($1)
           ) x LEFT JOIN ${D}.persons lp ON lp.cedula = x.leader`,
        [cedulas],
      ) as Promise<Array<{ cedula: string; role: string; leaderName: string | null }>>,
      this.main.query(
        `SELECT p.cedula, d.n FROM ${S}.persons p
           JOIN (SELECT phone, count(*)::int AS n FROM ${S}.persons
                  WHERE phone IN (SELECT phone FROM ${S}.persons WHERE cedula = ANY($1) AND phone IS NOT NULL AND phone <> '')
                  GROUP BY phone HAVING count(*) > 1) d ON d.phone = p.phone
          WHERE p.cedula = ANY($1)`,
        [cedulas],
      ) as Promise<Array<{ cedula: string; n: number }>>,
      this.main.query(
        `SELECT p.cedula, d.n FROM ${S}.persons p
           JOIN (SELECT address, count(*)::int AS n FROM ${S}.persons
                  WHERE address IN (SELECT address FROM ${S}.persons WHERE cedula = ANY($1) AND address IS NOT NULL AND address <> '')
                  GROUP BY address HAVING count(*) > 2) d ON d.address = p.address
          WHERE p.cedula = ANY($1)`,
        [cedulas],
      ) as Promise<Array<{ cedula: string; n: number }>>,
    ]);
    if (census) {
      const found = new Set(inCensus.map((r) => r.cedula));
      for (const c of cedulas)
        if (!found.has(c)) add(c, { kind: 'census', tone: 'bad', text: 'La cédula no está en el censo: puede estar mal escrita, o no vota en el municipio.' });
    }
    const destinationName = this.tenancy.findCampaign(destinationId)?.name ?? 'tu campaña';
    for (const r of inDestination) {
      if (r.role === 'affiliate')
        add(r.cedula, {
          kind: 'cross',
          tone: 'warn',
          text: `Ya está en «${destinationName}» con el líder ${r.leaderName ?? 'otro líder'}: si es afiliado aquí con otro líder, queda como cruce.`,
        });
      else add(r.cedula, { kind: 'inDestination', tone: 'info', text: `Ya está en «${destinationName}» como ${r.role === 'leader' ? 'líder' : 'coordinador'}.` });
    }
    for (const r of phones)
      add(r.cedula, {
        kind: 'phone',
        tone: 'warn',
        text: r.n - 1 === 1 ? 'El mismo celular lo tiene otra persona de esta campaña.' : `El mismo celular lo tienen ${r.n - 1} personas más de esta campaña.`,
      });
    for (const r of addresses)
      add(r.cedula, { kind: 'address', tone: 'warn', text: `La misma dirección la tienen ${r.n - 1} personas más de esta campaña.` });
    return out;
  }

  // ================= El Super Admin =================

  private pair(sourceId: number, destinationId: number): [Campaign, Campaign] {
    const source = this.campaign(sourceId);
    const destination = this.campaign(destinationId);
    if (source.id === destination.id) throw new BadRequestException('Escoge dos campañas distintas');
    return [source, destination];
  }

  // Los digitadores con «Verificar» de la campaña destino (para asignarlos)
  private async destinationVerifiers(destinationId: number): Promise<Array<{ username: string; name: string }>> {
    const D = schemaOf(destinationId);
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT u.username, u."digitizerScope", p."firstName", p."lastName" FROM ${D}.users u LEFT JOIN ${D}.persons p ON p.cedula = u."personCedula"
        WHERE u.role = 'digitador' ORDER BY p."firstName", p."lastName"`,
    );
    return rows.filter((r) => parseScope(r.digitizerScope).verify).map((r) => ({ username: r.username, name: fullName(r.firstName, r.lastName) || r.username }));
  }

  // Cómo va: el total por estado, por nivel, por coordinador (con su
  // verificador) y lo de cada verificador hoy y en total
  async overview(sourceIdInput: unknown, destinationIdInput: unknown, now = new Date()) {
    const [source, destination] = this.pair(Number(sourceIdInput), Number(destinationIdInput));
    const setup = await this.setupOf(source.id);
    const base = { source: { id: source.id, name: source.name }, destination: { id: destination.id, name: destination.name } };
    if (!setup?.enabled || setup.destinationId !== destination.id) {
      const other = setup?.enabled ? this.tenancy.findCampaign(setup.destinationId) : null;
      return { ...base, enabled: false, otherDestination: other ? { id: other.id, name: other.name } : null };
    }
    const S = schemaOf(source.id);
    const [groups, coordinators, assignments, verifiers, stats] = await Promise.all([
      this.main.query(
        `WITH st AS MATERIALIZED (${statusesSql(S)}),
              r AS (SELECT st.*, (st.status IN ${approvedIn} AND st."integratedAt" IS NULL
                                  AND (st.level = 0 OR c.status IN ${approvedIn}) AND (st.level < 2 OR l.status IN ${approvedIn})) AS ready
                      FROM st LEFT JOIN st c ON c.cedula = st.coord LEFT JOIN st l ON l.cedula = st.leader)
         SELECT coord, level, status, count(*)::int AS n,
                (count(*) FILTER (WHERE "integratedAt" IS NOT NULL))::int AS integrated, (count(*) FILTER (WHERE ready))::int AS ready
           FROM r GROUP BY 1, 2, 3`,
      ) as Promise<Array<{ coord: string; level: number; status: string; n: number; integrated: number; ready: number }>>,
      this.main.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName" FROM ${S}.coordinators c LEFT JOIN ${S}.persons p ON p.cedula = c."personCedula"
          ORDER BY p."firstName", p."lastName"`,
      ) as Promise<Array<Record<string, any>>>,
      this.main.query(`SELECT "coordinatorCedula", "verifierUsername" FROM public.campaign_verify_assignments WHERE "sourceId" = $1`, [
        source.id,
      ]) as Promise<Array<{ coordinatorCedula: string; verifierUsername: string }>>,
      this.destinationVerifiers(destination.id),
      this.main.query(
        `SELECT "decidedBy", (count(*) FILTER (WHERE "decidedAt" >= $1))::int AS today, count(*)::int AS total, max("integratedAt") AS "lastIntegratedAt"
           FROM ${S}.campaign_verify_records WHERE status <> 'pending' GROUP BY 1`,
        [colombiaDayStart(now)],
      ) as Promise<Array<{ decidedBy: string | null; today: number; total: number; lastIntegratedAt: Date | null }>>,
    ]);
    const totals = { total: 0, ok: 0, unlisted: 0, rejected: 0, returned: 0, pending: 0, integrated: 0, ready: 0 };
    const levels = [0, 1, 2].map((level) => ({ level, role: ROLE_LABELS[level], total: 0, decided: 0 }));
    const byCoord = new Map<string, { total: number; decided: number; returned: number; pending: number }>();
    for (const g of groups) {
      totals.total += g.n;
      totals[g.status as 'ok'] += g.n;
      totals.integrated += g.integrated;
      totals.ready += g.ready;
      const decided = ['ok', 'unlisted', 'rejected'].includes(g.status) ? g.n : 0;
      levels[g.level].total += g.n;
      levels[g.level].decided += decided;
      const c = byCoord.get(g.coord) ?? { total: 0, decided: 0, returned: 0, pending: 0 };
      c.total += g.n;
      c.decided += decided;
      if (g.status === 'returned') c.returned += g.n;
      if (g.status === 'pending') c.pending += g.n;
      byCoord.set(g.coord, c);
    }
    const assigned = new Map(assignments.map((a) => [a.coordinatorCedula, a.verifierUsername]));
    const verifierNames = new Map(verifiers.map((v) => [v.username, v.name]));
    const statsBy = new Map(stats.map((s) => [s.decidedBy, s]));
    const lastIntegratedAt = stats.reduce<Date | null>((max, s) => (s.lastIntegratedAt && (!max || s.lastIntegratedAt > max) ? s.lastIntegratedAt : max), null);
    return {
      ...base,
      enabled: true,
      otherDestination: null,
      totals,
      levels,
      lastIntegratedAt,
      coordinators: coordinators.map((c) => {
        const username = assigned.get(c.cedula) ?? null;
        return {
          cedula: c.cedula,
          name: fullName(c.firstName, c.lastName) || c.cedula,
          verifier: username,
          // Si ese verificador ya no tiene el permiso (o se quitó su cuenta), sale sin nombre
          verifierName: username ? (verifierNames.get(username) ?? null) : null,
          ...(byCoord.get(c.cedula) ?? { total: 0, decided: 0, returned: 0, pending: 0 }),
        };
      }),
      verifiers: verifiers.map((v) => ({
        ...v,
        coordinators: assignments.filter((a) => a.verifierUsername === v.username).length,
        today: statsBy.get(v.username)?.today ?? 0,
        total: statsBy.get(v.username)?.total ?? 0,
      })),
    };
  }

  // Prender o apagar. Una campaña de origen se verifica para una sola
  // destino: si cambia de destino, se quitan las asignaciones (los
  // verificadores eran de la otra).
  async setEnabled(input: Record<string, unknown>) {
    const [source, destination] = this.pair(Number(input.sourceId), Number(input.destinationId));
    if (typeof input.enabled !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    const before = await this.setupOf(source.id);
    await this.main.transaction(async (m) => {
      if (before && before.destinationId !== destination.id) await m.query(`DELETE FROM public.campaign_verify_assignments WHERE "sourceId" = $1`, [source.id]);
      await m.query(
        `INSERT INTO public.campaign_verify_setups ("sourceId", "destinationId", enabled, "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())
         ON CONFLICT ("sourceId") DO UPDATE SET "destinationId" = $2, enabled = $3, "updatedAt" = now()`,
        [source.id, destination.id, input.enabled],
      );
    });
    return { enabled: input.enabled };
  }

  // Quién verifica a un coordinador de la campaña de origen (o a varios a la vez); null lo quita
  async setAssignment(input: Record<string, unknown>) {
    const sourceId = Number(input.sourceId);
    const setup = await this.setupOf(sourceId);
    if (!setup?.enabled) throw new ConflictException('Primero prende «Verificar antes de integrar»');
    const cedulas = [...new Set((Array.isArray(input.coordinators) ? input.coordinators : [input.coordinatorCedula]).map(text).filter(Boolean))];
    if (cedulas.length === 0) throw new BadRequestException('Escoge el coordinador');
    const found: Array<{ cedula: string }> = await this.main.query(
      `SELECT "personCedula" AS cedula FROM ${schemaOf(sourceId)}.coordinators WHERE "personCedula" = ANY($1)`,
      [cedulas],
    );
    if (found.length !== cedulas.length) throw new NotFoundException('Ese coordinador no está en la campaña');
    const username = input.verifierUsername === null ? null : text(input.verifierUsername);
    if (username === '') throw new BadRequestException('Escoge el verificador');
    if (username && !(await this.destinationVerifiers(setup.destinationId)).some((v) => v.username === username)) {
      throw new BadRequestException('Ese digitador no tiene el permiso «Verificar»');
    }
    if (username === null) {
      await this.main.query(`DELETE FROM public.campaign_verify_assignments WHERE "sourceId" = $1 AND "coordinatorCedula" = ANY($2)`, [sourceId, cedulas]);
    } else {
      await this.main.query(
        `INSERT INTO public.campaign_verify_assignments ("sourceId", "coordinatorCedula", "verifierUsername", "createdAt")
         SELECT $1, c, $3, now() FROM unnest($2::text[]) AS c
         ON CONFLICT ("sourceId", "coordinatorCedula") DO UPDATE SET "verifierUsername" = $3`,
        [sourceId, cedulas, username],
      );
    }
    return { ok: true, coordinators: cedulas.length };
  }

  // ================= El verificador =================

  // Su calendario de actividad (ver CampaignVerifyActivity): suma (o resta, al
  // deshacer) lo de ese día. Con m, dentro de la misma transacción.
  private async recordActivity(
    m: EntityManager | DataSource,
    destinationId: number,
    username: string,
    sourceId: number,
    at: Date,
    counts: { approved?: number; notIn?: number; returned?: number },
  ) {
    await m.query(
      `INSERT INTO ${schemaOf(destinationId)}.campaign_verify_activity (day, username, "sourceId", approved, "notIn", returned)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (day, username, "sourceId") DO UPDATE SET
         approved = GREATEST(0, campaign_verify_activity.approved + EXCLUDED.approved),
         "notIn" = GREATEST(0, campaign_verify_activity."notIn" + EXCLUDED."notIn"),
         returned = GREATEST(0, campaign_verify_activity.returned + EXCLUDED.returned)`,
      [colombiaDay(at), username, sourceId, counts.approved ?? 0, counts.notIn ?? 0, counts.returned ?? 0],
    );
  }

  private async meVerifier(me: CurrentUser) {
    const campaignId = this.tenancy.currentCampaignId();
    const user = await this.usersRepository.findOne({ where: { username: me.username, role: 'digitador' }, relations: ['person'] });
    if (campaignId === undefined || !user || !parseScope(user.digitizerScope).verify) throw new ForbiddenException('No tienes el permiso de verificar');
    return { username: user.username, name: fullName(user.person?.firstName, user.person?.lastName) || user.username, campaignId };
  }

  // Una campaña que le asignaron: sus coordinadores
  private async myAssignment(me: CurrentUser, sourceIdInput: unknown) {
    const user = await this.meVerifier(me);
    const sourceId = Number(sourceIdInput);
    const setup = Number.isInteger(sourceId) ? await this.setupOf(sourceId) : null;
    if (!setup?.enabled || setup.destinationId !== user.campaignId) throw new NotFoundException('Esa campaña no se está verificando');
    const rows: Array<{ coordinatorCedula: string }> = await this.main.query(
      `SELECT "coordinatorCedula" FROM public.campaign_verify_assignments WHERE "sourceId" = $1 AND "verifierUsername" = $2`,
      [sourceId, user.username],
    );
    if (rows.length === 0) throw new ForbiddenException('No te asignaron coordinadores de esa campaña');
    return { user, sourceId, destinationId: setup.destinationId, coords: rows.map((r) => r.coordinatorCedula), S: schemaOf(sourceId) };
  }

  // Las campañas que le asignaron (para escoger arriba en «Verificar»), con cuánto le falta
  async mySources(me: CurrentUser) {
    const user = await this.meVerifier(me);
    const rows: Array<{ sourceId: number; coordinatorCedula: string }> = await this.main.query(
      `SELECT a."sourceId", a."coordinatorCedula" FROM public.campaign_verify_assignments a
         JOIN public.campaign_verify_setups s ON s."sourceId" = a."sourceId"
        WHERE a."verifierUsername" = $1 AND s.enabled AND s."destinationId" = $2`,
      [user.username, user.campaignId],
    );
    const bySource = new Map<number, string[]>();
    for (const r of rows) bySource.set(r.sourceId, [...(bySource.get(r.sourceId) ?? []), r.coordinatorCedula]);
    const sources = [];
    for (const [sourceId, coords] of bySource) {
      const campaign = this.tenancy.findCampaign(sourceId);
      if (!campaign) continue;
      const S = schemaOf(sourceId);
      const [[{ pending }], names] = await Promise.all([
        this.main.query(`SELECT count(*)::int AS pending FROM (${statusesSql(S, '$1')}) s WHERE s.status = 'pending'`, [coords]) as Promise<
          Array<{ pending: number }>
        >,
        this.main.query(`SELECT cedula, "firstName", "lastName" FROM ${S}.persons WHERE cedula = ANY($1) ORDER BY "firstName", "lastName"`, [
          coords,
        ]) as Promise<Array<Record<string, any>>>,
      ]);
      sources.push({
        sourceId,
        name: campaign.name,
        pending,
        coordinators: names.map((p) => ({ cedula: p.cedula, name: fullName(p.firstName, p.lastName) || p.cedula })),
      });
    }
    return { sources };
  }

  // Lo que le falta, de arriba hacia abajo: cada coordinador, sus líderes y
  // los afiliados de cada líder (para «Uno por uno» y «Tabla»). Hasta
  // PENDING_LIMIT filas (truncated: hay más).
  async pendingList(me: CurrentUser, sourceIdInput: unknown, query: { coordinator?: unknown }) {
    const a = await this.myAssignment(me, sourceIdInput);
    const only = text(query.coordinator);
    const coords = only ? a.coords.filter((c) => c === only) : a.coords;
    const S = a.S;
    const [rows, groups] = await Promise.all([
      this.main.query(
        `SELECT s.cedula, s.coord, s.leader, s.level, p."firstName", p."lastName", p.phone, p.address, p.neighborhood,
                (p."photoPath" IS NOT NULL) AS "hasPhoto", v."correctedAt"
           FROM (${statusesSql(S, '$1')}) s
           JOIN ${S}.persons p ON p.cedula = s.cedula
           LEFT JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
          WHERE s.status = 'pending'
          ORDER BY s.coord, s.level, s.leader NULLS FIRST, p."firstName", p."lastName", s.cedula
          LIMIT ${PENDING_LIMIT + 1}`,
        [coords],
      ) as Promise<Array<Record<string, any>>>,
      this.main.query(
        `SELECT s.coord, CASE WHEN s.level = 2 THEN s.leader END AS leader, count(*)::int AS total,
                (count(*) FILTER (WHERE s.status = 'pending'))::int AS pending,
                cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
           FROM (${statusesSql(S, '$1')}) s
           LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
           LEFT JOIN ${S}.persons lp ON lp.cedula = CASE WHEN s.level = 2 THEN s.leader END
          GROUP BY 1, 2, 5, 6, 7, 8`,
        [coords],
      ) as Promise<Array<Record<string, any>>>,
    ]);
    const page = rows.slice(0, PENDING_LIMIT);
    const alerts = await this.alertsFor(a.sourceId, a.destinationId, page.map((r) => r.cedula));
    const groupKey = (coord: string, leader: string | null) => `${coord}|${leader ?? ''}`;
    const names = new Map(groups.map((g) => [groupKey(g.coord, g.leader), g]));
    return {
      truncated: rows.length > PENDING_LIMIT,
      // «Coordinador y sus líderes» primero, después cada líder con sus afiliados
      groups: groups
        .filter((g) => g.pending > 0)
        .map((g) => ({
          key: groupKey(g.coord, g.leader),
          coordinatorCedula: g.coord,
          coordinatorName: fullName(g.coordFirst, g.coordLast) || g.coord,
          leaderCedula: g.leader,
          leaderName: g.leader ? fullName(g.leaderFirst, g.leaderLast) || g.leader : null,
          total: g.total,
          pending: g.pending,
        })),
      rows: page.map((r) => {
        const level = Number(r.level);
        const g = names.get(groupKey(r.coord, level === 2 ? r.leader : null));
        return {
          cedula: r.cedula,
          role: ROLE_LABELS[level],
          level,
          group: groupKey(r.coord, level === 2 ? r.leader : null),
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          address: r.address,
          neighborhood: r.neighborhood,
          coordinatorCedula: r.coord,
          coordinatorName: g ? fullName(g.coordFirst, g.coordLast) || r.coord : r.coord,
          leaderCedula: level === 2 ? r.leader : null,
          leaderName: level === 2 && g ? fullName(g.leaderFirst, g.leaderLast) || r.leader : null,
          hasPhoto: r.hasPhoto,
          corrected: !!r.correctedAt,
          alerts: (alerts.get(r.cedula) ?? []).map((x) => ({ kind: x.kind, tone: x.tone })),
        };
      }),
    };
  }

  // Una persona, completa, para verificarla (o done: true si ya se decidió)
  async record(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown) {
    const a = await this.myAssignment(me, sourceIdInput);
    const cedula = text(cedulaInput);
    const S = a.S;
    const [row] = (await this.main.query(
      `SELECT s.cedula, s.coord, s.leader, s.level, s.status, p.*, v."correctedAt", v."correctedByName", v."lastReturnFields", v."lastReturnNote",
              v."lastReturnByName", v."previousCedula",
              cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         FROM (${statusesSql(S, '$1')}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
         LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
         LEFT JOIN ${S}.persons lp ON lp.cedula = s.leader
        WHERE s.cedula = $2`,
      [a.coords, cedula],
    )) as Array<Record<string, any>>;
    if (!row) throw new NotFoundException('Esa persona no está entre las que verificas');
    if (row.status !== 'pending') return { record: null, done: true };
    const alerts = (await this.alertsFor(a.sourceId, a.destinationId, [cedula])).get(cedula) ?? [];
    const level = Number(row.level);
    return {
      record: {
        cedula: row.cedula,
        role: ROLE_LABELS[level],
        level,
        firstName: row.firstName,
        lastName: row.lastName,
        phone: row.phone,
        phone2: row.phone2,
        email: row.email,
        address: row.address,
        neighborhood: row.neighborhood,
        municipality: row.municipality,
        coordinatorCedula: row.coord,
        coordinatorName: fullName(row.coordFirst, row.coordLast) || row.coord,
        leaderName: level >= 1 && row.leader !== row.cedula ? fullName(row.leaderFirst, row.leaderLast) || row.leader : null,
        photo: row.photoPath ? await photoViewUrl(row.photoPath, row.photoAt) : null,
        alerts,
        // La campaña de origen lo corrigió desde «Por corregir»: qué se le pidió y cuándo
        corrected: row.correctedAt
          ? {
              at: row.correctedAt,
              by: row.correctedByName,
              asked: campaignReturnText(row.lastReturnFields, row.lastReturnNote),
              askedBy: row.lastReturnByName,
              previousCedula: row.previousCedula,
            }
          : null,
      },
    };
  }

  // La persona por verificar (de sus coordinadores) con sus datos de ahora
  private async pendingPerson(m: EntityManager, a: { S: string; coords: string[] }, cedula: string) {
    const [row] = (await m.query(
      `SELECT s.status, p.* FROM (${statusesSql(a.S, '$1')}) s JOIN ${a.S}.persons p ON p.cedula = s.cedula WHERE s.cedula = $2 FOR UPDATE OF p`,
      [a.coords, cedula],
    )) as Array<Record<string, any>>;
    if (!row) throw new NotFoundException('Esa persona no está entre las que verificas');
    if (row.status !== 'pending') throw new ConflictException('Esa persona ya se verificó');
    return row;
  }

  // ✓ entra · ⚠ entra para verificar después · ✗ no entra (con su motivo).
  // Con ✓ o ⚠ se guarda en la campaña de origen lo que corrigió (la cédula no).
  async decide(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const a = await this.myAssignment(me, sourceIdInput);
    const clean = cleanDecision(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const cedula = text(cedulaInput);
    let edited = false;
    await this.main.transaction(async (m) => {
      const person = await this.pendingPerson(m, a, cedula);
      let before: Record<string, string | null> | null = null;
      if (clean.decision !== 'rejected') {
        const sent = Object.fromEntries(Object.entries(input).filter(([k]) => (VERIFY_EDITABLE as readonly string[]).includes(k)));
        const cleaned = draftColumns({ ...person, ...sent, cedula } as never) as Record<VerifyEditable, string | null>;
        if (!cleaned.firstName || !cleaned.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
        const changed = VERIFY_EDITABLE.filter((k) => k in sent && (cleaned[k] ?? null) !== (person[k] ?? null));
        if (changed.length) {
          before = Object.fromEntries(changed.map((k) => [k, person[k] ?? null]));
          await m.query(`UPDATE ${a.S}.persons SET ${changed.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE cedula = $1`, [
            cedula,
            ...changed.map((k) => cleaned[k] ?? null),
          ]);
          edited = true;
        }
      }
      await m.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, reason, note, "returnFields", "decidedBy", "decidedByName", "decidedAt", fingerprint, before, "updatedAt")
         SELECT p.cedula, $2, $3, $4, NULL, $5, $6, $7, ${personFingerprintSql('p')}, $8::jsonb, now() FROM ${a.S}.persons p WHERE p.cedula = $1
         ON CONFLICT (cedula) DO UPDATE SET status = $2, reason = $3, note = $4, "returnFields" = NULL, "decidedBy" = $5, "decidedByName" = $6,
                "decidedAt" = $7, fingerprint = EXCLUDED.fingerprint, before = $8::jsonb, "integratedAt" = NULL, "updatedAt" = now()`,
        [cedula, clean.decision, clean.reason, clean.note, a.user.username, a.user.name, now, before ? JSON.stringify(before) : null],
      );
      await this.recordActivity(m, a.destinationId, a.user.username, a.sourceId, now, clean.decision === 'rejected' ? { notIn: 1 } : { approved: 1 });
    });
    if (edited) await this.dataVersions?.bump([a.sourceId]);
    return { ok: true, decision: clean.decision };
  }

  // «Devolver para corregir» a la campaña de origen: una o varias (desde la tabla)
  async returnRecords(me: CurrentUser, sourceIdInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const a = await this.myAssignment(me, sourceIdInput);
    const clean = cleanCampaignReturn(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const cedulas = [...new Set((Array.isArray(input.cedulas) ? input.cedulas : []).map(text).filter(Boolean))];
    if (cedulas.length === 0) throw new BadRequestException('Escoge al menos uno');
    if (cedulas.length > VERIFY_RETURN_MAX) throw new BadRequestException(`Máximo ${VERIFY_RETURN_MAX.toLocaleString('es-CO')} a la vez`);
    const returned = await sumInParts(cedulas, async (part) => {
      const out = await this.main.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, reason, note, "returnFields", "decidedBy", "decidedByName", "decidedAt", fingerprint, before, "updatedAt")
         SELECT s.cedula, 'returned', NULL, $3, $4, $5, $6, $7, ${personFingerprintSql('p')}, NULL, now()
           FROM (${statusesSql(a.S, '$1')}) s JOIN ${a.S}.persons p ON p.cedula = s.cedula
          WHERE s.status = 'pending' AND s.cedula = ANY($2)
         ON CONFLICT (cedula) DO UPDATE SET status = 'returned', reason = NULL, note = $3, "returnFields" = $4, "decidedBy" = $5, "decidedByName" = $6,
                "decidedAt" = $7, fingerprint = EXCLUDED.fingerprint, before = NULL, "integratedAt" = NULL, "updatedAt" = now()
         RETURNING cedula`,
        [a.coords, part, clean.note, clean.fields.join(','), a.user.username, a.user.name, now],
      );
      return rowsOf(out).length;
    });
    if (returned === 0) throw new ConflictException('Esas personas ya se verificaron');
    await this.recordActivity(this.main, a.destinationId, a.user.username, a.sourceId, now, { returned });
    return { returned };
  }

  // Deshacer una decisión suya mientras no haya entrado a la campaña destino:
  // vuelve a quedar por verificar, con los datos como estaban antes de corregirlos
  async undo(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown) {
    const a = await this.myAssignment(me, sourceIdInput);
    const cedula = text(cedulaInput);
    let restored = false;
    await this.main.transaction(async (m) => {
      const [rec] = (await m.query(`SELECT * FROM ${a.S}.campaign_verify_records WHERE cedula = $1 FOR UPDATE`, [cedula])) as Array<Record<string, any>>;
      if (!rec || rec.status === 'pending') throw new ConflictException('Esa persona no tiene una decisión que deshacer');
      if (rec.decidedBy !== a.user.username) throw new ForbiddenException('Esa decisión no la tomaste tú');
      if (rec.integratedAt) throw new ConflictException('Ya no se puede deshacer: esa persona ya entró a tu campaña');
      // En su calendario se resta del día en que lo decidió
      const was = rec.status === 'returned' ? { returned: -1 } : rec.status === 'rejected' ? { notIn: -1 } : { approved: -1 };
      await this.recordActivity(m, a.destinationId, a.user.username, a.sourceId, new Date(rec.decidedAt ?? Date.now()), was);
      const before = (rec.before ?? {}) as Record<string, string | null>;
      const keys = Object.keys(before).filter((k) => (VERIFY_EDITABLE as readonly string[]).includes(k));
      if (keys.length) {
        await m.query(`UPDATE ${a.S}.persons SET ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE cedula = $1`, [cedula, ...keys.map((k) => before[k])]);
        restored = true;
      }
      // Si la campaña de origen lo había corregido antes, eso se conserva (el verificador lo vuelve a ver)
      if (rec.correctedAt) {
        await m.query(
          `UPDATE ${a.S}.campaign_verify_records SET status = 'pending', reason = NULL, note = NULL, "returnFields" = NULL, "decidedBy" = NULL,
                  "decidedByName" = NULL, "decidedAt" = NULL, fingerprint = NULL, before = NULL, "updatedAt" = now() WHERE cedula = $1`,
          [cedula],
        );
      } else await m.query(`DELETE FROM ${a.S}.campaign_verify_records WHERE cedula = $1`, [cedula]);
    });
    if (restored) await this.dataVersions?.bump([a.sourceId]);
    return { ok: true };
  }

  // ================= La campaña de origen: «Por corregir» =================

  private currentSource(): { campaignId: number; S: string } {
    const campaignId = this.tenancy.currentCampaignId();
    if (campaignId === undefined) throw new NotFoundException('No se encontró la campaña');
    return { campaignId, S: schemaOf(campaignId) };
  }

  // Si esta campaña se está verificando para entrar a otra, y cuánto le devolvieron
  async returnsStatus() {
    const { campaignId, S } = this.currentSource();
    const setup = await this.setupOf(campaignId);
    if (!setup?.enabled) return { active: false, destination: null, returned: 0 };
    const [{ returned }] = (await this.main.query(
      `SELECT count(*)::int AS returned FROM (${statusesSql(S)}) s WHERE s.status = 'returned'`,
    )) as Array<{ returned: number }>;
    return { active: true, destination: { name: this.tenancy.findCampaign(setup.destinationId)?.name ?? '' }, returned };
  }

  // Lo devuelto, con el motivo, quién y cuándo; por qué (filtro) y cuántos de cada uno
  async returnsList(query: { field?: unknown; limit?: unknown; offset?: unknown }) {
    const { S } = this.currentSource();
    const field = text(query.field);
    const filter = field && field in CAMPAIGN_RETURN_FIELDS ? field : null;
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const returned = `SELECT s.cedula, s.coord, s.leader, s.level, v."returnFields", v.note, v."decidedByName", v."decidedAt"
                        FROM (${statusesSql(S)}) s JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
                       WHERE s.status = 'returned'`;
    const [rows, counts] = await Promise.all([
      this.main.query(
        `SELECT r.*, p."firstName", p."lastName", p.phone, p.phone2, p.email, p.address, p.neighborhood, p.municipality,
                lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
                count(*) OVER () AS "totalRows"
           FROM (${returned}) r
           JOIN ${S}.persons p ON p.cedula = r.cedula
           LEFT JOIN ${S}.persons lp ON lp.cedula = r.leader
           LEFT JOIN ${S}.persons cp ON cp.cedula = r.coord
          ${filter ? `WHERE $1 = ANY(string_to_array(r."returnFields", ','))` : ''}
          ORDER BY r."decidedAt" DESC, r.cedula
          LIMIT ${limit} OFFSET ${offset}`,
        filter ? [filter] : [],
      ) as Promise<Array<Record<string, any>>>,
      this.main.query(`SELECT f, count(*)::int AS n FROM (${returned}) r, unnest(string_to_array(r."returnFields", ',')) AS f GROUP BY f`) as Promise<
        Array<{ f: string; n: number }>
      >,
    ]);
    const all = await this.main.query(`SELECT count(*)::int AS n FROM (${returned}) r`);
    return {
      total: rows[0] ? Number(rows[0].totalRows) : 0,
      all: all[0]?.n ?? 0,
      byField: Object.fromEntries(counts.map((c) => [c.f, c.n])),
      rows: rows.map((r) => {
        const level = Number(r.level);
        return {
          cedula: r.cedula,
          role: ROLE_LABELS[level],
          level,
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          address: r.address,
          neighborhood: r.neighborhood,
          municipality: r.municipality,
          leaderName: level === 2 ? fullName(r.leaderFirst, r.leaderLast) || r.leader : null,
          coordinatorName: fullName(r.coordFirst, r.coordLast) || r.coord,
          fields: String(r.returnFields ?? '').split(',').filter(Boolean),
          reason: campaignReturnText(r.returnFields, null),
          note: r.note,
          by: r.decidedByName,
          at: r.decidedAt,
          // La cédula solo se cambia aquí si es solo afiliado (la de un líder o coordinador, en Organización)
          canChangeCedula: level === 2,
        };
      }),
    };
  }

  private async returnedRow(m: EntityManager, S: string, cedula: string) {
    const [row] = (await m.query(
      `SELECT s.level, v.* FROM (${statusesSql(S)}) s JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
        WHERE s.cedula = $1 AND s.status = 'returned'`,
      [cedula],
    )) as Array<Record<string, any>>;
    if (!row) throw new ConflictException('Esa persona ya no está por corregir');
    return row;
  }

  // Lo corrige y vuelve a la cola del verificador. Si la cédula estaba mal (y
  // es solo afiliado), queda con la nueva, con su mismo líder, foto y datos.
  async correct(me: CurrentUser, cedulaInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const { campaignId, S } = this.currentSource();
    const cedula = text(cedulaInput);
    const user = await this.usersRepository.findOne({ where: { username: me.username }, relations: ['person'] });
    const byName = fullName(user?.person?.firstName, user?.person?.lastName) || me.username;
    const newCedula = text(input.cedula) || cedula;
    if (newCedula !== cedula) {
      const invalid = cedulaValidationError(newCedula);
      if (invalid) throw new BadRequestException(invalid);
    }
    let rekeyed = false;
    await this.main.transaction(async (m) => {
      const rec = await this.returnedRow(m, S, cedula);
      const [person] = (await m.query(`SELECT * FROM ${S}.persons WHERE cedula = $1 FOR UPDATE`, [cedula])) as Array<Record<string, any>>;
      const sent = Object.fromEntries(Object.entries(input).filter(([k]) => (VERIFY_EDITABLE as readonly string[]).includes(k)));
      const cleaned = draftColumns({ ...person, ...sent, cedula } as never) as Record<VerifyEditable, string | null>;
      if (!cleaned.firstName || !cleaned.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
      let target = cedula;
      if (newCedula !== cedula) {
        if (Number(rec.level) !== 2) throw new ConflictException('Es líder o coordinador: su cédula se corrige en Organización');
        const [taken] = (await m.query(
          `SELECT a."leaderCedula", lp."firstName", lp."lastName" FROM ${S}.affiliates a LEFT JOIN ${S}.persons lp ON lp.cedula = a."leaderCedula"
            WHERE a."personCedula" = $1`,
          [newCedula],
        )) as Array<Record<string, any>>;
        if (taken) throw new ConflictException(`La cédula ${newCedula} ya está en tu campaña, con el líder ${fullName(taken.firstName, taken.lastName) || taken.leaderCedula}`);
        try {
          await this.rekeyAffiliate(m, S, cedula, newCedula);
        } catch (err) {
          // Otra cosa de la campaña la nombra (p. ej. una revisión de su foto): no se puede cambiar aquí
          if ((err as { code?: string })?.code === '23503') throw new ConflictException('No se pudo cambiar la cédula aquí: corrígela desde Organización');
          throw err;
        }
        target = newCedula;
        rekeyed = true;
      }
      const keys = VERIFY_EDITABLE.filter((k) => k in sent || k === 'firstName' || k === 'lastName');
      await m.query(`UPDATE ${S}.persons SET ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE cedula = $1`, [
        target,
        ...keys.map((k) => cleaned[k] ?? null),
      ]);
      if (rekeyed) await m.query(`DELETE FROM ${S}.campaign_verify_records WHERE cedula = $1`, [cedula]);
      await m.query(
        `INSERT INTO ${S}.campaign_verify_records (cedula, status, "lastReturnFields", "lastReturnNote", "lastReturnByName", "correctedAt", "correctedByName", "previousCedula", "updatedAt")
         VALUES ($1, 'pending', $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (cedula) DO UPDATE SET status = 'pending', reason = NULL, note = NULL, "returnFields" = NULL, "decidedBy" = NULL, "decidedByName" = NULL,
                "decidedAt" = NULL, fingerprint = NULL, before = NULL, "integratedAt" = NULL, "lastReturnFields" = $2, "lastReturnNote" = $3,
                "lastReturnByName" = $4, "correctedAt" = $5, "correctedByName" = $6, "previousCedula" = $7, "updatedAt" = now()`,
        [target, rec.returnFields, rec.note, rec.decidedByName, now, byName, rekeyed ? cedula : null],
      );
    });
    // La cédula nueva todavía no está cruzada con el censo (las Edil se cruzan solas)
    if (rekeyed) this.autoCross?.schedule(campaignId);
    return { ok: true, cedula: newCedula };
  }

  // La misma persona con la cédula buena: sus datos y su foto pasan a la
  // nueva, y el afiliado queda con su mismo líder (sin cruce de censo, que
  // era de la otra cédula). La de antes se borra si ya no tiene nada.
  private async rekeyAffiliate(m: EntityManager, S: string, from: string, to: string) {
    const cols = `"firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, "birthDate", sex, "photoPath", "photoAt", "photoByName", "photoByRole", "photoByCedula"`;
    await m.query(`INSERT INTO ${S}.persons (cedula, ${cols}) SELECT $2, ${cols} FROM ${S}.persons WHERE cedula = $1 ON CONFLICT (cedula) DO NOTHING`, [from, to]);
    await m.query(
      `UPDATE ${S}.affiliates SET "personCedula" = $2, "crossStatus" = 'not_crossed', "crossedAt" = NULL, "votingPlaceKey" = NULL, "votingDepartment" = NULL,
              "votingMunicipality" = NULL, "votingZone" = NULL, "votingLocality" = NULL, "votingPlace" = NULL, "votingAddress" = NULL, "votingTable" = NULL
        WHERE "personCedula" = $1`,
      [from, to],
    );
    await m.query(`DELETE FROM ${S}.affiliate_claim_attempts WHERE "personCedula" = $1`, [from]);
    // Si algo más la nombra (llamadas, pedagogía…), la persona de antes se queda
    await m.query('SAVEPOINT rekey_person');
    try {
      await m.query(`DELETE FROM ${S}.persons WHERE cedula = $1`, [from]);
      await m.query('RELEASE SAVEPOINT rekey_person');
    } catch {
      await m.query('ROLLBACK TO SAVEPOINT rekey_person');
    }
  }

  // «No es de mi campaña: quitarla» (solo un afiliado; un líder o coordinador, en Organización)
  async removeReturned(cedulaInput: unknown) {
    const { S } = this.currentSource();
    const cedula = text(cedulaInput);
    await this.main.transaction(async (m) => {
      const rec = await this.returnedRow(m, S, cedula);
      if (Number(rec.level) !== 2) throw new ConflictException('Es líder o coordinador: quítalo desde Organización');
      await m.query(`DELETE FROM ${S}.affiliate_claim_attempts WHERE "personCedula" = $1`, [cedula]);
      await m.query(`DELETE FROM ${S}.affiliates WHERE "personCedula" = $1`, [cedula]);
      await m.query(`DELETE FROM ${S}.campaign_verify_records WHERE cedula = $1`, [cedula]);
    });
    return { ok: true };
  }

}
