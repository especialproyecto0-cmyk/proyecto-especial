import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { Campaign } from '../tenancy/campaign.entity.js';
import { AutoCrossService } from '../census/auto-cross.service.js';
import { planIntegration, summarizePlan, integrationGroupCode, IntegrationSource, IntegrationDestination } from './integration-plan.js';
import { CampaignScope, CampaignStructure, parseScope, peopleInScope, roleOf, scopeExists } from './campaign-structure.js';
import {
  PlacedPerson,
  SelectedDestination,
  SelectedSource,
  TreePlan,
  TreeRequest,
  landingOf,
  normalizeCedulas,
  planTree,
  summarizeTree,
} from './selected-integration.js';
import { campaignResponsibles } from './campaign-responsibles.js';
import { CampaignHits, LeaderInfo, ListCrossHit, listCedulas, summarizeListCross } from './list-cross.js';
import { BackupsService } from '../backups/backups.service.js';
import { MovementsService } from '../movements/movements.service.js';
import { copyIntegrationPhotosLater, photosToCopy } from './integration-photos.js';
import { CampaignVerifyService } from '../campaign-verify/campaign-verify.service.js';
import { onlyVerified } from '../campaign-verify/verify-rules.js';
import { PlatformJobs } from '../jobs/platform-jobs.service.js';
import { inParts } from '../shared/in-parts.js';
import { errorText } from '../backups/backup-format.js';
import { clearCrossIfCensusOff } from '../census/census-switch.js';
import { numberedParams, personSearchCondition, searchIndexReady } from '../people/person-search.js';

// Integrar como trabajo del servidor (ver startIntegration): los pasos, en orden
export const INTEGRATE_STEPS = ['backup', 'plan', 'persons', 'structure', 'affiliates', 'photos'] as const;
const INTEGRATE_PART = 5_000;
type IntegrateReport = (step: (typeof INTEGRATE_STEPS)[number], done?: number, total?: number) => Promise<void>;
const integrateKey = (destinationId: number) => `integrate:${destinationId}`;
// state: 1 corriendo · 2 terminó · 3 falló (no entró nada)
const JOB_RUNNING = 1;
const JOB_DONE = 2;
const JOB_FAILED = 3;

const fullName = (alias: string) => `NULLIF(TRIM(COALESCE(${alias}."firstName", '') || ' ' || COALESCE(${alias}."lastName", '')), '')`;

// Lo que el Super Admin hace ENTRE campañas: cruzarlas (¿cuánta gente tienen
// en común?) e integrar una dentro de otra. Las consultas leen los dos
// schemas a la vez (campaign_<a> y campaign_<b>) desde la conexión principal;
// ninguna campaña ve nada de esto.
@Injectable()
export class CampaignOpsService {
  constructor(
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    private readonly autoCross: AutoCrossService,
    private readonly backups: BackupsService,
    @Optional() private readonly verify?: CampaignVerifyService,
    @Optional() private readonly jobs?: PlatformJobs,
    // «Movimientos»: lo que entró queda en la campaña de destino (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  // «Verificar antes de integrar» (ver campaign-verify/verify-rules.ts): si
  // está prendido para esa campaña de origen, solo entra lo aprobado y de
  // arriba hacia abajo. Se verifica para una sola destino.
  private async verification(source: Campaign, destination: Campaign) {
    const setup = await this.verify?.setupOf(source.id);
    if (!setup?.enabled) return null;
    if (setup.destinationId !== destination.id) {
      const other = this.tenancy.findCampaign(setup.destinationId)?.name ?? 'otra campaña';
      throw new ConflictException(`«${source.name}» se está verificando para entrar a «${other}»: apaga la verificación o escoge esa campaña`);
    }
    return setup;
  }

  // Lo aprobado, trabado en el origen hasta el final de la integración (FOR SHARE: se puede leer, no cambiar)
  private async lockApproved(m: EntityManager, sourceId: number, src: string) {
    if (!this.verify) return;
    const approved = [...(await this.verify.approved(sourceId, m))];
    for (const part of inParts(approved)) await m.query(`SELECT 1 FROM ${src}.persons WHERE cedula = ANY($1) FOR SHARE`, [part]);
  }

  private async sourceToIntegrate(m: EntityManager, source: Campaign, verified: boolean) {
    const all = await this.loadSource(m, schemaFor(source.id));
    if (!verified || !this.verify) return { source: all, waiting: 0, notVerified: 0 };
    const { source: only, waiting } = onlyVerified(all, await this.verify.approved(source.id, m));
    const total = new Set([...all.coordinators, ...all.leaders, ...all.affiliates].map((p) => p.cedula)).size;
    const kept = new Set([...only.coordinators, ...only.leaders, ...only.affiliates].map((p) => p.cedula)).size;
    return { source: only, waiting, notVerified: total - kept - waiting };
  }

  private pair(aId: number, bId: number): [Campaign, Campaign] {
    const a = this.tenancy.findCampaign(aId);
    const b = this.tenancy.findCampaign(bId);
    if (!a || !b) throw new NotFoundException('Esa campaña no existe');
    if (a.id === b.id) throw new BadRequestException('Elige dos campañas distintas');
    return [a, b];
  }

  // ---- Estructura de una campaña (para cruzar por partes e integrar) ----

  private async loadStructure(m: EntityManager, schema: string): Promise<CampaignStructure> {
    const [coordinators, leaders, affiliates] = await Promise.all([
      m.query(`SELECT "personCedula" AS c, "groupCode" AS g FROM "${schema}".coordinators`),
      m.query(`SELECT "personCedula" AS c, "coordinatorCedula" AS k FROM "${schema}".leaders`),
      m.query(`SELECT "personCedula" AS c, "leaderCedula" AS l FROM "${schema}".affiliates`),
    ]);
    return {
      coordinators: new Map(coordinators.map((r: { c: string; g: string | null }) => [r.c, r.g])),
      leaders: new Map(leaders.map((r: { c: string; k: string }) => [r.c, r.k])),
      affiliates: new Map(affiliates.map((r: { c: string; l: string }) => [r.c, r.l])),
    };
  }

  private async namesOf(m: EntityManager, schema: string, cedulas: Iterable<string>): Promise<Map<string, string>> {
    const list = [...new Set(cedulas)].filter(Boolean);
    if (list.length === 0) return new Map();
    const rows: Array<{ cedula: string; name: string | null }> = await m.query(
      `SELECT cedula, ${fullName('p')} AS name FROM "${schema}".persons p WHERE cedula = ANY($1)`,
      [list],
    );
    return new Map(rows.map((r) => [r.cedula, r.name ?? r.cedula]));
  }

  private async groupNames(m: EntityManager, schema: string): Promise<Map<string, string>> {
    const rows: Array<{ code: string; name: string }> = await m.query(`SELECT code, name FROM "${schema}".groups`);
    return new Map(rows.map((r) => [r.code, r.name]));
  }

  // Grupos, coordinadores y líderes de una campaña, con nombre: lo que se
  // elige en "Cruzar por partes" y en "Integrar específico".
  async structure(id: number) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const s = `"${schemaFor(campaign.id)}"`;
    const [groups, coordinators, leaders] = await Promise.all([
      this.main.query(`SELECT code, name FROM ${s}.groups ORDER BY name`),
      this.main.query(
        `SELECT c."personCedula" AS cedula, ${fullName('p')} AS name, c."groupCode"
           FROM ${s}.coordinators c LEFT JOIN ${s}.persons p ON p.cedula = c."personCedula"
          ORDER BY name NULLS LAST, cedula`,
      ),
      this.main.query(
        `SELECT l."personCedula" AS cedula, ${fullName('p')} AS name, l."coordinatorCedula", ${fullName('cp')} AS "coordinatorName"
           FROM ${s}.leaders l LEFT JOIN ${s}.persons p ON p.cedula = l."personCedula" LEFT JOIN ${s}.persons cp ON cp.cedula = l."coordinatorCedula"
          ORDER BY name NULLS LAST, cedula`,
      ),
    ]);
    return { campaign: { id: campaign.id, name: campaign.name }, groups, coordinators, leaders };
  }

  // Buscar personas de una campaña (de su estructura) por cédula o nombre.
  async searchPeople(id: number, query: string) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const q = (query ?? '').trim();
    if (q.length < 2) return [];
    const s = `"${schemaFor(campaign.id)}"`;
    // Palabra por palabra, con el índice de esa campaña si ya está listo (ver person-search.ts)
    const params: string[] = [];
    const rows: Array<{
      cedula: string;
      name: string | null;
      coordinator: boolean;
      leader: boolean;
      leaderCedula: string | null;
      leaderName: string | null;
      leaderCoordinator: string | null;
      affiliateCoordinator: string | null;
    }> = await this.main.query(
        `SELECT p.cedula, ${fullName('p')} AS name,
                co."personCedula" IS NOT NULL AS coordinator, le."personCedula" IS NOT NULL AS leader,
                af."leaderCedula", ${fullName('lp')} AS "leaderName",
                le."coordinatorCedula" AS "leaderCoordinator", al."coordinatorCedula" AS "affiliateCoordinator"
           FROM ${s}.persons p
           LEFT JOIN ${s}.coordinators co ON co."personCedula" = p.cedula
           LEFT JOIN ${s}.leaders le ON le."personCedula" = p.cedula
           LEFT JOIN ${s}.affiliates af ON af."personCedula" = p.cedula
           LEFT JOIN ${s}.leaders al ON al."personCedula" = af."leaderCedula"
           LEFT JOIN ${s}.persons lp ON lp.cedula = af."leaderCedula"
          WHERE (co."personCedula" IS NOT NULL OR le."personCedula" IS NOT NULL OR af."personCedula" IS NOT NULL)
            AND ${personSearchCondition('p', q, numberedParams(params), searchIndexReady(campaign.id), `${s}.persons`)}
          ORDER BY name NULLS LAST, p.cedula
          LIMIT 20`,
        params,
      );
    return rows.map((r) => ({
      cedula: r.cedula,
      name: r.name ?? r.cedula,
      role: r.coordinator ? 'coordinator' : r.leader ? 'leader' : 'affiliate',
      leaderCedula: r.leaderCedula,
      leaderName: r.leaderName,
      // Para abrir el árbol del origen en esa persona (Integrar específico)
      coordinatorCedula: r.coordinator ? r.cedula : r.leader ? r.leaderCoordinator : r.affiliateCoordinator,
    }));
  }

  // El árbol de una campaña para elegir a quién llevar: grupos › coordinadores
  // › líderes, con cuántos afiliados tiene cada líder (sin él mismo). Los
  // afiliados de un líder se piden aparte, al abrirlo (pueden ser miles).
  async tree(id: number) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const s = `"${schemaFor(campaign.id)}"`;
    const [groups, coordinators, leaders]: [
      Array<{ code: string; name: string }>,
      Array<{ cedula: string; name: string | null; groupCode: string | null }>,
      Array<{ cedula: string; name: string | null; coordinatorCedula: string; affiliates: number }>,
    ] = await Promise.all([
      this.main.query(`SELECT code, name FROM ${s}.groups`),
      this.main.query(
        `SELECT c."personCedula" AS cedula, ${fullName('p')} AS name, c."groupCode"
           FROM ${s}.coordinators c LEFT JOIN ${s}.persons p ON p.cedula = c."personCedula"`,
      ),
      this.main.query(
        `SELECT l."personCedula" AS cedula, ${fullName('p')} AS name, l."coordinatorCedula",
                COUNT(a."personCedula") FILTER (WHERE a."personCedula" <> l."personCedula")::int AS affiliates
           FROM ${s}.leaders l
           LEFT JOIN ${s}.persons p ON p.cedula = l."personCedula"
           LEFT JOIN ${s}.affiliates a ON a."leaderCedula" = l."personCedula"
          GROUP BY l."personCedula", p."firstName", p."lastName", l."coordinatorCedula"`,
      ),
    ]);
    const byName = (a: { name: string | null; cedula?: string }, b: { name: string | null; cedula?: string }) =>
      (a.name ?? a.cedula ?? '').localeCompare(b.name ?? b.cedula ?? '', 'es', { numeric: true });
    const leadersOf = new Map<string, Array<{ cedula: string; name: string; affiliates: number }>>();
    for (const l of leaders) {
      const list = leadersOf.get(l.coordinatorCedula) ?? [];
      list.push({ cedula: l.cedula, name: l.name ?? l.cedula, affiliates: l.affiliates });
      leadersOf.set(l.coordinatorCedula, list);
    }
    const groupName = new Map(groups.map((g) => [g.code, g.name]));
    const byGroup = new Map<string | null, Array<{ cedula: string; name: string; leaders: Array<{ cedula: string; name: string; affiliates: number }> }>>();
    for (const c of coordinators) {
      const code = c.groupCode && groupName.has(c.groupCode) ? c.groupCode : null;
      const list = byGroup.get(code) ?? [];
      // Ella misma primero, si también es líder de su grupo
      const own = (leadersOf.get(c.cedula) ?? []).sort((a, b) => (a.cedula === c.cedula ? -1 : b.cedula === c.cedula ? 1 : byName(a, b)));
      list.push({ cedula: c.cedula, name: c.name ?? c.cedula, leaders: own });
      byGroup.set(code, list);
    }
    return {
      campaign: { id: campaign.id, name: campaign.name },
      groups: [...byGroup]
        .map(([code, list]) => ({ code, name: code === null ? 'Sin grupo' : (groupName.get(code) ?? code), coordinators: list.sort(byName) }))
        .sort((a, b) => (a.code === null ? 1 : b.code === null ? -1 : byName(a, b))),
    };
  }

  // Los afiliados de un líder (sin él mismo), al abrirlo en el árbol.
  async leaderAffiliates(id: number, leaderCedula: string) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const s = `"${schemaFor(campaign.id)}"`;
    const rows: Array<{ cedula: string; name: string | null }> = await this.main.query(
      `SELECT a."personCedula" AS cedula, ${fullName('p')} AS name
         FROM ${s}.affiliates a LEFT JOIN ${s}.persons p ON p.cedula = a."personCedula"
        WHERE a."leaderCedula" = $1 AND a."personCedula" <> $1
        ORDER BY name NULLS LAST, cedula`,
      [leaderCedula],
    );
    return rows.map((r) => ({ cedula: r.cedula, name: r.name ?? r.cedula }));
  }

  // Cédulas pegadas: dónde está cada una en el árbol (para marcarlas).
  async locate(id: number, cedulasValue: unknown) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const cedulas = normalizeCedulas(cedulasValue);
    if (cedulas.length > 20_000) throw new BadRequestException('Son demasiadas cédulas para una sola vez (máximo 20.000)');
    const schema = schemaFor(campaign.id);
    return this.main.transaction('REPEATABLE READ', async (m) => {
      const st = await this.loadStructure(m, schema);
      const names = await this.namesOf(m, schema, cedulas);
      const found: Array<{ cedula: string; name: string; role: string; leaderCedula: string | null; coordinatorCedula: string | null }> = [];
      const notFound: string[] = [];
      for (const cedula of cedulas) {
        if (st.coordinators.has(cedula)) found.push({ cedula, name: names.get(cedula) ?? cedula, role: 'coordinator', leaderCedula: null, coordinatorCedula: cedula });
        else if (st.leaders.has(cedula))
          found.push({ cedula, name: names.get(cedula) ?? cedula, role: 'leader', leaderCedula: null, coordinatorCedula: st.leaders.get(cedula) ?? null });
        else if (st.affiliates.has(cedula)) {
          const leader = st.affiliates.get(cedula)!;
          found.push({ cedula, name: names.get(cedula) ?? cedula, role: 'affiliate', leaderCedula: leader, coordinatorCedula: st.leaders.get(leader) ?? null });
        } else notFound.push(cedula);
      }
      return { found, notFound };
    });
  }

  // ---- Cruzar campañas ----

  // Todas las personas de la estructura de una campaña (coordinadores,
  // líderes y afiliados), una vez cada una.
  private static peopleSql(schema: string) {
    const s = `"${schema}"`;
    return `SELECT "personCedula" AS c FROM ${s}.coordinators UNION SELECT "personCedula" FROM ${s}.leaders UNION SELECT "personCedula" FROM ${s}.affiliates`;
  }

  // Cada persona (cédula) de cada campaña, una vez por campaña: "cid, c"
  private static allPeopleSql(campaigns: Campaign[]) {
    return campaigns.map((c) => `SELECT ${c.id} AS cid, c FROM (${CampaignOpsService.peopleSql(schemaFor(c.id))}) t`).join(' UNION ALL ');
  }

  // Las campañas con cuántas personas tiene cada una (para escoger con cuáles
  // cruzar una lista: no necesita la tabla de traslape)
  async campaignsWithTotals() {
    const campaigns = await this.tenancy.refreshCampaigns();
    const [totals, responsibles]: [Array<{ id: number; total: number }>, Awaited<ReturnType<typeof campaignResponsibles>>] = await Promise.all([
      campaigns.length
        ? this.main.query(`SELECT cid AS id, count(*)::int AS total FROM (${CampaignOpsService.allPeopleSql(campaigns)}) p GROUP BY cid`)
        : Promise.resolve([]),
      campaignResponsibles(this.main, campaigns),
    ]);
    return this.campaignRows(campaigns, totals, responsibles);
  }

  private campaignRows(campaigns: Campaign[], totals: Array<{ id: number; total: number }>, responsibles: Awaited<ReturnType<typeof campaignResponsibles>>) {
    const totalById = new Map(totals.map((t) => [Number(t.id), t.total]));
    return campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      responsible: responsibles.get(c.id) ?? null,
      total: totalById.get(c.id) ?? 0,
    }));
  }

  // Tabla de traslape: cuántas personas tiene cada campaña y cuántas comparte
  // con cada una de las demás. De una sola pasada: se junta a todas las
  // personas de todas las campañas, y para cada cédula que está en más de una
  // se cuentan sus parejas de campañas. Antes se cruzaba cada pareja por
  // separado (12 campañas = 66 cruces, ~10 s; con 20, 190).
  async overlapMatrix() {
    const campaigns = await this.tenancy.refreshCampaigns();
    const [rows, responsibles]: [Array<{ a: number; b: number | null; n: number }>, Awaited<ReturnType<typeof campaignResponsibles>>] = await Promise.all([
      campaigns.length
        ? this.main.query(
            `WITH p AS (${CampaignOpsService.allPeopleSql(campaigns)}),
                  m AS (SELECT array_agg(cid ORDER BY cid) AS cids FROM p GROUP BY c HAVING count(*) > 1)
             SELECT cid AS a, NULL::int AS b, count(*)::int AS n FROM p GROUP BY cid
             UNION ALL
             SELECT a, b, count(*)::int FROM m, unnest(cids) a, unnest(cids) b WHERE a < b GROUP BY a, b`,
          )
        : Promise.resolve([]),
      campaignResponsibles(this.main, campaigns),
    ]);
    const totals = rows.filter((r) => r.b === null).map((r) => ({ id: Number(r.a), total: r.n }));
    const shared = new Map(rows.filter((r) => r.b !== null).map((r) => [`${Number(r.a)}:${Number(r.b)}`, r.n]));
    // Todas las parejas, también las que no comparten a nadie (en 0)
    const pairs: Array<{ a: number; b: number; shared: number }> = [];
    for (let i = 0; i < campaigns.length; i++)
      for (let j = i + 1; j < campaigns.length; j++) {
        const [a, b] = [campaigns[i].id, campaigns[j].id].sort((x, y) => x - y);
        pairs.push({ a: campaigns[i].id, b: campaigns[j].id, shared: shared.get(`${a}:${b}`) ?? 0 });
      }
    return { campaigns: this.campaignRows(campaigns, totals, responsibles), pairs };
  }

  private scope(value: unknown): CampaignScope {
    const scope = parseScope(value);
    if (!scope) throw new BadRequestException('Alcance del cruce inválido');
    return scope;
  }

  // Campaña A contra campaña B — completas, o por partes: un coordinador (con
  // sus líderes y los afiliados de ellos) o un líder (con sus afiliados) de
  // cada lado. Quiénes están en los dos lados, con su papel en cada campaña.
  async compare(aId: number, bId: number, scopeAValue?: unknown, scopeBValue?: unknown) {
    const [a, b] = this.pair(aId, bId);
    const [scopeA, scopeB] = [this.scope(scopeAValue), this.scope(scopeBValue)];
    const [sa, sb] = [schemaFor(a.id), schemaFor(b.id)];

    return this.main.transaction('REPEATABLE READ', async (m) => {
      const [stA, stB, groupsA, groupsB] = await Promise.all([this.loadStructure(m, sa), this.loadStructure(m, sb), this.groupNames(m, sa), this.groupNames(m, sb)]);
      for (const [st, scope, campaign] of [
        [stA, scopeA, a],
        [stB, scopeB, b],
      ] as const) {
        if (!scopeExists(st, scope)) {
          throw new NotFoundException(`Esa persona no es ${scope.kind === 'coordinator' ? 'coordinador' : 'líder'} en ${campaign.name}`);
        }
      }
      const peopleA = peopleInScope(stA, scopeA);
      const peopleB = peopleInScope(stB, scopeB);
      const shared = [...peopleA].filter((c) => peopleB.has(c));

      const rolesA = new Map(shared.map((c) => [c, roleOf(stA, c)!]));
      const rolesB = new Map(shared.map((c) => [c, roleOf(stB, c)!]));
      const related = (roles: typeof rolesA, scope: CampaignScope) => [
        ...shared,
        ...[...roles.values()].flatMap((r) => [r.leaderCedula ?? '', r.coordinatorCedula ?? '']),
        scope.kind === 'campaign' ? '' : scope.cedula,
      ];
      const [namesA, namesB, votingRows] = await Promise.all([
        this.namesOf(m, sa, related(rolesA, scopeA)),
        this.namesOf(m, sb, related(rolesB, scopeB)),
        shared.length
          ? m.query(
              `SELECT c, COALESCE(x."votingPlace", y."votingPlace") AS "votingPlace", COALESCE(x."votingTable", y."votingTable") AS "votingTable"
                 FROM unnest($1::text[]) AS c
                 LEFT JOIN "${sa}".affiliates x ON x."personCedula" = c
                 LEFT JOIN "${sb}".affiliates y ON y."personCedula" = c`,
              [shared],
            )
          : Promise.resolve([]),
      ]);
      const voting = new Map<string, { votingPlace: string | null; votingTable: string | null }>(
        votingRows.map((r: { c: string; votingPlace: string | null; votingTable: string | null }) => [r.c, r]),
      );

      const side = (role: NonNullable<ReturnType<typeof roleOf>>, names: Map<string, string>, groups: Map<string, string>) => ({
        role: role.role,
        leaderCedula: role.leaderCedula,
        leader: role.leaderCedula ? (names.get(role.leaderCedula) ?? role.leaderCedula) : null,
        coordinator: role.role !== 'coordinator' && role.coordinatorCedula ? (names.get(role.coordinatorCedula) ?? role.coordinatorCedula) : null,
        group: role.groupCode ? (groups.get(role.groupCode) ?? role.groupCode) : null,
      });
      const rows = shared.map((cedula) => {
        const ra = side(rolesA.get(cedula)!, namesA, groupsA);
        const rb = side(rolesB.get(cedula)!, namesB, groupsB);
        return {
          cedula,
          nameA: namesA.get(cedula) ?? null,
          nameB: namesB.get(cedula) ?? null,
          roleA: ra.role,
          leaderCedulaA: ra.leaderCedula,
          leaderA: ra.leader,
          coordinatorA: ra.coordinator,
          groupA: ra.group,
          roleB: rb.role,
          leaderCedulaB: rb.leaderCedula,
          leaderB: rb.leader,
          coordinatorB: rb.coordinator,
          groupB: rb.group,
          votingPlace: voting.get(cedula)?.votingPlace ?? null,
          votingTable: voting.get(cedula)?.votingTable ?? null,
        };
      });
      rows.sort((x, y) => (x.nameA ?? x.nameB ?? '').localeCompare(y.nameA ?? y.nameB ?? '', 'es') || x.cedula.localeCompare(y.cedula));

      const scopeInfo = (scope: CampaignScope, names: Map<string, string>) =>
        scope.kind === 'campaign' ? { kind: 'campaign' } : { kind: scope.kind, cedula: scope.cedula, name: names.get(scope.cedula) ?? scope.cedula };
      return {
        a: { id: a.id, name: a.name, total: peopleA.size, scope: scopeInfo(scopeA, namesA) },
        b: { id: b.id, name: b.name, total: peopleB.size, scope: scopeInfo(scopeB, namesB) },
        shared: rows.length,
        rows,
      };
    });
  }

  // ---- Cruzar una lista de cédulas con varias campañas ----

  // Una lista de cédulas de afuera contra todas las campañas (o las que se
  // elijan): en cuáles está cada una y con qué papel, y por líder cuántos de
  // sus afiliados están en la lista. Se busca entre coordinadores, líderes y
  // afiliados. No se guarda nada.
  async crossList(cedulasValue: unknown, campaignIdsValue: unknown) {
    const cedulas = listCedulas(cedulasValue);
    const all = await this.tenancy.refreshCampaigns();
    let campaigns = all;
    if (Array.isArray(campaignIdsValue) && campaignIdsValue.length > 0) {
      const ids = new Set(campaignIdsValue.map(Number));
      campaigns = all.filter((c) => ids.has(c.id));
      if (campaigns.length !== ids.size) throw new NotFoundException('Una de esas campañas no existe');
    }
    if (campaigns.length === 0) throw new BadRequestException('No hay campañas para cruzar');
    const responsibles = await campaignResponsibles(this.main, campaigns);

    const hits = await this.main.transaction('REPEATABLE READ', async (m) => {
      const out: CampaignHits[] = [];
      for (const c of campaigns) out.push(await this.listHits(m, c, cedulas, responsibles.get(c.id) ?? null));
      return out;
    });
    return summarizeListCross(cedulas, hits);
  }

  private async listHits(
    m: EntityManager,
    campaign: Campaign,
    cedulas: string[],
    responsible: CampaignHits['responsible'],
  ): Promise<CampaignHits> {
    const schema = schemaFor(campaign.id);
    const s = `"${schema}"`;
    // El papel más alto de cada una (como roleOf): coordinador, si no líder, si no afiliado
    const rows: Array<{
      cedula: string;
      name: string | null;
      isCoordinator: boolean;
      isLeader: boolean;
      affiliateLeader: string | null;
      coordinatorCedula: string | null;
      groupCode: string | null;
      votingPlace: string | null;
      votingTable: string | null;
    }> = await m.query(
      `SELECT l.c AS cedula, ${fullName('p')} AS name,
              co."personCedula" IS NOT NULL AS "isCoordinator", le."personCedula" IS NOT NULL AS "isLeader",
              af."leaderCedula" AS "affiliateLeader",
              CASE WHEN co."personCedula" IS NOT NULL THEN NULL
                   WHEN le."personCedula" IS NOT NULL THEN le."coordinatorCedula"
                   ELSE al."coordinatorCedula" END AS "coordinatorCedula",
              COALESCE(co."groupCode", cg."groupCode") AS "groupCode",
              af."votingPlace", af."votingTable"
         FROM unnest($1::text[]) AS l(c)
         LEFT JOIN ${s}.coordinators co ON co."personCedula" = l.c
         LEFT JOIN ${s}.leaders le ON le."personCedula" = l.c
         LEFT JOIN ${s}.affiliates af ON af."personCedula" = l.c
         LEFT JOIN ${s}.leaders al ON al."personCedula" = af."leaderCedula"
         LEFT JOIN ${s}.coordinators cg ON cg."personCedula" = COALESCE(le."coordinatorCedula", al."coordinatorCedula")
         LEFT JOIN ${s}.persons p ON p.cedula = l.c
        WHERE co."personCedula" IS NOT NULL OR le."personCedula" IS NOT NULL OR af."personCedula" IS NOT NULL`,
      [cedulas],
    );
    if (rows.length === 0) return { id: campaign.id, name: campaign.name, responsible, hits: [], leaders: new Map() };

    // Cuántos afiliados tiene en total cada líder que aparece (para el %), y su coordinador
    const leaderCedulas = [...new Set(rows.map((r) => r.affiliateLeader).filter((c): c is string => !!c))];
    const totals: Array<{ cedula: string; total: number; coordinatorCedula: string | null }> = leaderCedulas.length
      ? await m.query(
          `SELECT a."leaderCedula" AS cedula, count(*)::int AS total, l."coordinatorCedula"
             FROM ${s}.affiliates a LEFT JOIN ${s}.leaders l ON l."personCedula" = a."leaderCedula"
            WHERE a."leaderCedula" = ANY($1)
            GROUP BY a."leaderCedula", l."coordinatorCedula"`,
          [leaderCedulas],
        )
      : [];
    const [names, groups] = await Promise.all([
      this.namesOf(m, schema, [
        ...leaderCedulas,
        ...rows.map((r) => r.coordinatorCedula ?? ''),
        ...totals.map((t) => t.coordinatorCedula ?? ''),
      ]),
      this.groupNames(m, schema),
    ]);
    const nameOf = (cedula: string | null) => (cedula ? (names.get(cedula) ?? cedula) : null);

    const hits: ListCrossHit[] = rows.map((r) => {
      const role = r.isCoordinator ? 'coordinator' : r.isLeader ? 'leader' : 'affiliate';
      const leaderCedula = r.affiliateLeader && r.affiliateLeader !== r.cedula ? r.affiliateLeader : null;
      return {
        cedula: r.cedula,
        name: r.name,
        role,
        leaderCedula,
        leader: nameOf(leaderCedula),
        coordinator: nameOf(r.coordinatorCedula),
        group: r.groupCode ? (groups.get(r.groupCode) ?? r.groupCode) : null,
        votingPlace: r.votingPlace,
        votingTable: r.votingTable,
      };
    });
    const leaders = new Map<string, LeaderInfo>(
      totals.map((t) => [t.cedula, { name: nameOf(t.cedula), coordinator: nameOf(t.coordinatorCedula), total: t.total }]),
    );
    return { id: campaign.id, name: campaign.name, responsible, hits, leaders };
  }

  // ---- Integrar una campaña en otra (copia) ----

  private async loadSource(m: EntityManager, schema: string): Promise<IntegrationSource> {
    const [coordinators, leaders, affiliates] = await Promise.all([
      m.query(`SELECT "personCedula" AS cedula FROM "${schema}".coordinators`),
      m.query(`SELECT "personCedula" AS cedula, "coordinatorCedula" FROM "${schema}".leaders`),
      m.query(`SELECT "personCedula" AS cedula, "leaderCedula" FROM "${schema}".affiliates`),
    ]);
    return { coordinators, leaders, affiliates };
  }

  private async loadDestination(m: EntityManager, schema: string): Promise<IntegrationDestination> {
    const [coordinators, leaders, affiliates, persons, claims] = await Promise.all([
      m.query(`SELECT "personCedula" AS c FROM "${schema}".coordinators`),
      m.query(`SELECT "personCedula" AS c FROM "${schema}".leaders`),
      m.query(`SELECT "personCedula" AS c, "leaderCedula" AS l FROM "${schema}".affiliates`),
      m.query(`SELECT cedula AS c FROM "${schema}".persons`),
      m.query(`SELECT DISTINCT "personCedula" AS c, "attemptedLeaderCedula" AS l FROM "${schema}".affiliate_claim_attempts`),
    ]);
    return {
      coordinators: new Set(coordinators.map((r: { c: string }) => r.c)),
      leaders: new Set(leaders.map((r: { c: string }) => r.c)),
      affiliateLeader: new Map(affiliates.map((r: { c: string; l: string }) => [r.c, r.l])),
      persons: new Set(persons.map((r: { c: string }) => r.c)),
      claims: new Set(claims.map((r: { c: string; l: string }) => `${r.c}|${r.l}`)),
    };
  }

  // Vista previa: qué pasaría, sin escribir nada.
  async previewIntegration(sourceId: number, destinationId: number) {
    const [source, destination] = this.pair(sourceId, destinationId);
    const verified = !!(await this.verification(source, destination));
    const { plan, waiting, notVerified } = await this.main.transaction('REPEATABLE READ', async (m) => {
      const s = await this.sourceToIntegrate(m, source, verified);
      return { ...s, plan: planIntegration(s.source, await this.loadDestination(m, schemaFor(destination.id))) };
    });
    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      groupCode: integrationGroupCode(source.id),
      ...summarizePlan(plan),
      // Con la verificación: lo aprobado que espera a su líder o coordinador, y lo que falta verificar (o no entra)
      verification: verified ? { waiting, notVerified } : null,
    };
  }

  // Personas del origen al destino: las nuevas, completas; a las que ya
  // existían solo se les rellena lo que el destino tiene vacío.
  private async copyPersons(m: EntityManager, src: string, dst: string, newPersons: string[], existingPersons: string[]) {
    if (newPersons.length) {
      await m.query(
        `INSERT INTO ${dst}.persons (cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, "birthDate", sex, lat, lng, "geocodedAt", "geocodedAddress")
         SELECT cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, "birthDate", sex, lat, lng, "geocodedAt", "geocodedAddress"
           FROM ${src}.persons WHERE cedula = ANY($1)
         ON CONFLICT (cedula) DO NOTHING`,
        [newPersons],
      );
    }
    if (existingPersons.length) {
      const fill = (col: string) => `${col} = COALESCE(NULLIF(p.${col}, ''), s.${col})`;
      await m.query(
        `UPDATE ${dst}.persons p
            SET ${['phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality', 'sex'].map(fill).join(', ')},
                "birthDate" = COALESCE(p."birthDate", s."birthDate")
           FROM ${src}.persons s
          WHERE p.cedula = s.cedula AND p.cedula = ANY($1)`,
        [existingPersons],
      );
    }
  }

  // Integra de verdad. Todo en una transacción: o entra completo, o nada. El
  // plan se vuelve a calcular aquí adentro (no se confía en la vista previa,
  // que pudo quedar vieja).
  // report: cómo va (paso, y en personas y afiliados cuántas van de cuántas)
  async integrate(sourceId: number, destinationId: number, by: string | null = null, report: IntegrateReport = async () => {}) {
    const [source, destination] = this.pair(sourceId, destinationId);
    // Antes de escribir en el destino, un respaldo de cómo estaba.
    await report('backup');
    await this.backups.beforeAction(destination.id, `Integrar "${source.name}" en esta campaña`, by);
    await report('plan');
    const src = `"${schemaFor(source.id)}"`;
    const dst = `"${schemaFor(destination.id)}"`;
    const groupCode = integrationGroupCode(source.id);

    const verified = !!(await this.verification(source, destination));
    const summary = await this.main.transaction(async (m) => {
      // Una integración a la vez sobre el mismo destino.
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [918_273, destination.id]);
      // Hallazgo n.º 86: si el origen cambiaba los datos o la foto de alguien aprobado mientras se copiaba, al destino
      // le llegaba lo cambiado. Ahora lo aprobado se traba en el origen hasta terminar (quien lo edite allá espera) y
      // se vuelve a mirar ya trabado: lo que cambió justo antes queda por verificar y no entra.
      if (verified) await this.lockApproved(m, source.id, src);
      const toIntegrate = await this.sourceToIntegrate(m, source, verified);
      const plan = planIntegration(toIntegrate.source, await this.loadDestination(m, schemaFor(destination.id)));

      // 1. Personas: las nuevas, completas; las que ya existían, solo se les
      //    rellena lo que el destino tiene vacío. Por partes, para ir diciendo cuántas van.
      const people = plan.newPersons.length + plan.existingPersons.length;
      let copied = 0;
      await report('persons', 0, people);
      for (const part of inParts(plan.newPersons, INTEGRATE_PART)) {
        await this.copyPersons(m, src, dst, part, []);
        copied += part.length;
        await report('persons', copied, people);
      }
      for (const part of inParts(plan.existingPersons, INTEGRATE_PART)) {
        await this.copyPersons(m, src, dst, [], part);
        copied += part.length;
        await report('persons', copied, people);
      }
      await report('structure');

      // 2. El grupo de esta campaña de origen (el mismo si se repite).
      if (plan.newCoordinators.length) {
        await m.query(`INSERT INTO ${dst}.groups (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`, [groupCode, source.name]);
        await m.query(
          `INSERT INTO ${dst}.coordinators ("personCedula", "groupCode", "registeredAt")
           SELECT "personCedula", $2, "registeredAt" FROM ${src}.coordinators WHERE "personCedula" = ANY($1)
           ON CONFLICT ("personCedula") DO NOTHING`,
          [plan.newCoordinators, groupCode],
        );
      }

      // 3. Líderes nuevos, con su mismo coordinador.
      if (plan.newLeaders.length) {
        await m.query(
          `INSERT INTO ${dst}.leaders ("personCedula", "coordinatorCedula", "registeredAt")
           SELECT "personCedula", "coordinatorCedula", "registeredAt" FROM ${src}.leaders WHERE "personCedula" = ANY($1)
           ON CONFLICT ("personCedula") DO NOTHING`,
          [plan.newLeaders],
        );
      }

      // 4. Afiliados nuevos, con su cruce del censo (es el mismo censo para
      //    todas). Fotos, pedagogía y llamadas no se copian.
      await report('affiliates', 0, plan.newAffiliates.length);
      if (plan.newAffiliates.length) {
        const cols = `"personCedula", "leaderCedula", "votingPlaceKey", "votingDepartment", "votingMunicipality", "votingZone", "votingLocality", "votingPlace", "votingAddress", "votingTable", "crossStatus", "crossedAt", "registeredAt"`;
        let done = 0;
        for (const part of inParts(plan.newAffiliates, INTEGRATE_PART)) {
          await m.query(
            `INSERT INTO ${dst}.affiliates (${cols})
             SELECT ${cols} FROM ${src}.affiliates WHERE "personCedula" = ANY($1)
             ON CONFLICT ("personCedula") DO NOTHING`,
            [part],
          );
          done += part.length;
          await report('affiliates', done, plan.newAffiliates.length);
        }
        // Si el destino está sin censo (punto 67), entran sin puesto ni mesa
        await clearCrossIfCensusOff(m, dst, destination.id);
      }
      if (plan.selfAffiliates.length) {
        await m.query(
          `INSERT INTO ${dst}.affiliates ("personCedula", "leaderCedula")
           SELECT c, c FROM unnest($1::text[]) AS c
           ON CONFLICT ("personCedula") DO NOTHING`,
          [plan.selfAffiliates],
        );
      }

      // 5. Los que ya eran de otro líder: el rastro para el reporte de cruces.
      if (plan.newClaims.length) {
        await m.query(
          `INSERT INTO ${dst}.affiliate_claim_attempts ("personCedula", "attemptedLeaderCedula")
           SELECT * FROM unnest($1::text[], $2::text[])`,
          [plan.newClaims.map((c) => c.cedula), plan.newClaims.map((c) => c.attemptedLeaderCedula)],
        );
      }
      // Lo verificado que entró ya no se deshace
      if (verified && this.verify) {
        const s = toIntegrate.source;
        await this.verify.markIntegrated(m, source.id, [...s.coordinators, ...s.leaders, ...s.affiliates].map((p) => p.cedula), destination.id);
      }
      // Las fotos que se van a copiar, escogidas aquí (con lo aprobado trabado): las que se aprobaron (n.º 86)
      const photos = await photosToCopy(m, source.id, destination.id, [...plan.newPersons, ...plan.existingPersons]);
      return {
        ...summarizePlan(plan),
        verification: verified ? { waiting: toIntegrate.waiting, notVerified: toIntegrate.notVerified } : null,
        photos,
      };
    });

    // 6. Las fotos de la persona, en segundo plano (ver integration-photos.ts)
    await report('photos');
    const { photos, ...counts } = summary;
    copyIntegrationPhotosLater(this.main, source.id, destination.id, photos);
    await this.movements?.record(destination.id, {
      kind: 'integracion',
      title: `Se integró «${source.name}» en esta campaña`,
      actor: { name: by ?? 'Super Admin', role: 'superadmin' },
      counts: {
        affiliatesIn: counts.newAffiliates,
        leadersIn: counts.newLeaders,
        coordinatorsIn: counts.newCoordinators,
        existing: counts.sameLeaderAffiliates + counts.keptLeaders + counts.keptCoordinators,
        crosses: counts.conflicts,
        errors: counts.skipped,
      },
    });

    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      groupCode,
      ...counts,
      photos: photos.length,
    };
  }

  // ---- Integrar como trabajo del servidor (Super Admin › Integrar) ----
  // Responde enseguida y sigue sola: si se cierra la ventana no pasa nada. Una
  // a la vez por campaña destino (anotada en la base, ver PlatformJobs). Es
  // todo o nada: si falla, no entró nada.
  async startIntegration(sourceId: number, destinationId: number, by: string | null) {
    const [source, destination] = this.pair(sourceId, destinationId);
    if (!this.jobs) throw new ConflictException('No se puede integrar así ahora');
    const key = integrateKey(destination.id);
    if (!(await this.jobs.tryStart(key))) throw new ConflictException(`Ya hay una integración en curso en «${destination.name}». Espera a que termine.`);
    const jobs = this.jobs;
    const base = { state: JOB_RUNNING, sourceId: source.id, destinationId: destination.id, startedAt: Date.now() };
    let last = { step: 0, done: 0, total: 0 };
    await jobs.progress(key, { ...base, ...last, step: 1 });
    jobs.runApart(key, `Integrar «${source.name}» en «${destination.name}»`, async () => {
      try {
        const summary = await this.integrate(source.id, destination.id, by, async (step, done = 0, total = 0) => {
          last = { step: INTEGRATE_STEPS.indexOf(step) + 1, done, total };
          await jobs.progress(key, { ...base, ...last });
        });
        await jobs.progress(key, {
          ...base,
          state: JOB_DONE,
          step: INTEGRATE_STEPS.length,
          finishedAt: Date.now(),
          newCoordinators: summary.newCoordinators,
          keptCoordinators: summary.keptCoordinators,
          newLeaders: summary.newLeaders,
          keptLeaders: summary.keptLeaders,
          newAffiliates: summary.newAffiliates,
          sameLeaderAffiliates: summary.sameLeaderAffiliates,
          newPersons: summary.newPersons,
          existingPersons: summary.existingPersons,
          conflicts: summary.conflicts,
          skipped: summary.skipped,
          photos: summary.photos,
          verified: summary.verification ? 1 : 0,
          waiting: summary.verification?.waiting ?? 0,
          notVerified: summary.verification?.notVerified ?? 0,
        });
      } catch (err) {
        await jobs.progress(key, { ...base, ...last, state: JOB_FAILED, finishedAt: Date.now() }).catch(() => undefined);
        throw new Error(errorText(err));
      }
    });
    return { started: true, sourceId: source.id, destinationId: destination.id };
  }

  // Las integraciones en curso o de las últimas 24 horas (para la pantalla
  // de progreso al volver). Si un servidor se cayó a mitad, no entró nada.
  async integrationJobs() {
    const rows: Array<{ key: string; running: boolean; progress: Record<string, number> | null; updatedAt: Date }> = await this.main.query(
      `SELECT key, running AND "updatedAt" >= now() - interval '5 minutes' AS running, progress, "updatedAt"
         FROM public.platform_jobs WHERE key LIKE 'integrate:%' AND "updatedAt" >= now() - interval '1 day'
        ORDER BY "updatedAt" DESC`,
    );
    return {
      steps: INTEGRATE_STEPS,
      jobs: rows.flatMap((r) => {
        const p = r.progress;
        if (!p) return [];
        const source = this.tenancy.findCampaign(Number(p.sourceId));
        const destination = this.tenancy.findCampaign(Number(p.destinationId));
        const state = p.state === JOB_DONE ? 'done' : p.state === JOB_FAILED ? 'failed' : r.running ? 'running' : 'interrupted';
        return [
          {
            state,
            source: { id: Number(p.sourceId), name: source?.name ?? '' },
            destination: { id: Number(p.destinationId), name: destination?.name ?? '' },
            step: p.step ?? 0,
            done: p.done ?? 0,
            total: p.total ?? 0,
            startedAt: p.startedAt ?? null,
            finishedAt: p.finishedAt ?? (state === 'interrupted' ? new Date(r.updatedAt).getTime() : null),
            summary:
              state === 'done'
                ? {
                    newCoordinators: p.newCoordinators ?? 0,
                    keptCoordinators: p.keptCoordinators ?? 0,
                    newLeaders: p.newLeaders ?? 0,
                    keptLeaders: p.keptLeaders ?? 0,
                    newAffiliates: p.newAffiliates ?? 0,
                    sameLeaderAffiliates: p.sameLeaderAffiliates ?? 0,
                    newPersons: p.newPersons ?? 0,
                    existingPersons: p.existingPersons ?? 0,
                    conflicts: p.conflicts ?? 0,
                    skipped: p.skipped ?? 0,
                    photos: p.photos ?? 0,
                    verification: p.verified ? { waiting: p.waiting ?? 0, notVerified: p.notVerified ?? 0 } : null,
                  }
                : null,
          },
        ];
      }),
    };
  }

  // ---- Integrar específico: personas puntuales, donde diga el Super Admin ----

  // { sourceId, destinationId, coordinators: [{cedula, group}], leaders: [{cedula, coordinator}],
  //   affiliates: [{cedula, leader}], exclude: [cédulas], bring: [cédulas] }
  private treeRequest(body: Record<string, unknown>) {
    const [source, destination] = this.pair(Number(body.sourceId), Number(body.destinationId));
    const roots = <T>(value: unknown, key: string, make: (cedula: string, target: string) => T): T[] => {
      if (!Array.isArray(value)) return [];
      return value.flatMap((item: Record<string, unknown> | null) => {
        const cedula = String(item?.cedula ?? '').trim();
        return cedula ? [make(cedula, String(item?.[key] ?? '').trim())] : [];
      });
    };
    const request: TreeRequest = {
      coordinators: roots(body.coordinators, 'group', (cedula, group) => ({ cedula, group })),
      leaders: roots(body.leaders, 'coordinator', (cedula, coordinator) => ({ cedula, coordinator })),
      affiliates: roots(body.affiliates, 'leader', (cedula, leader) => ({ cedula, leader })),
      exclude: new Set(normalizeCedulas(body.exclude)),
      bring: new Set(normalizeCedulas(body.bring)),
    };
    const count = request.coordinators.length + request.leaders.length + request.affiliates.length;
    if (count === 0) throw new BadRequestException('Elige al menos una persona');
    if (count > 20_000) throw new BadRequestException('Son demasiadas personas para una sola vez (máximo 20.000)');
    return { source, destination, request };
  }

  private async loadSelected(m: EntityManager, source: Campaign, destination: Campaign) {
    const [ss, ds] = [schemaFor(source.id), schemaFor(destination.id)];
    const [srcStructure, dstStructure, srcPersons, dstPersons, groups, claims] = await Promise.all([
      this.loadStructure(m, ss),
      this.loadStructure(m, ds),
      m.query(`SELECT cedula AS c FROM "${ss}".persons`),
      m.query(`SELECT cedula AS c FROM "${ds}".persons`),
      m.query(`SELECT code AS c FROM "${ds}".groups`),
      m.query(`SELECT DISTINCT "personCedula" AS c, "attemptedLeaderCedula" AS l FROM "${ds}".affiliate_claim_attempts`),
    ]);
    const set = (rows: Array<{ c: string }>) => new Set(rows.map((r) => r.c));
    const src: SelectedSource = { ...srcStructure, persons: set(srcPersons) };
    const dst: SelectedDestination = {
      ...dstStructure,
      persons: set(dstPersons),
      groups: set(groups),
      claims: new Set(claims.map((r: { c: string; l: string }) => `${r.c}|${r.l}`)),
    };
    return { src, dst };
  }

  // El plan. El grupo con el nombre de la campaña de origen (el mismo del
  // masivo) se puede elegir aunque todavía no exista: se crea al integrar.
  private async planFor(m: EntityManager, source: Campaign, destination: Campaign, request: TreeRequest) {
    const { src, dst } = await this.loadSelected(m, source, destination);
    const newGroupCode = integrationGroupCode(source.id);
    const plan = planTree(src, dst, request, newGroupCode);
    const createGroup =
      !dst.groups.has(newGroupCode) && [...plan.ops.insertCoordinators, ...plan.ops.moveCoordinators].some((o) => o.groupCode === newGroupCode);
    return { plan, createGroup, newGroupCode };
  }

  // Lo que se le muestra al Super Admin, con nombres: cuántos entran, los que
  // ya están con otro (para decidir uno por uno), los que ya estaban, los que
  // no pueden entrar y cómo queda el destino. full: además el detalle de
  // todos (para el Excel del resultado).
  private async describeTree(m: EntityManager, source: Campaign, destination: Campaign, plan: TreePlan, newGroupCode: string, full = false) {
    const [ss, ds] = [schemaFor(source.id), schemaFor(destination.id)];
    const LIMIT = 300;
    const conflicts = plan.people.filter((p) => p.outcome === 'moved' || p.outcome === 'kept');
    const fresh = plan.people.filter((p) => p.outcome === 'new');
    const already = plan.people.filter((p) => p.outcome === 'already');
    const landing = landingOf(plan);
    const shown = full ? plan.people : [...conflicts.slice(0, 1000), ...fresh.slice(0, LIMIT), ...already.slice(0, LIMIT)];

    // Coordinadores y líderes a los que se apunta (to/from), y los del destino que reciben gente
    const refs = new Set<string>();
    for (const p of shown) {
      if (p.role !== 'coordinator') refs.add(p.to);
      if (p.role !== 'coordinator' && p.from) refs.add(p.from);
    }
    for (const g of landing) for (const c of g.coordinators) [c.cedula, ...c.leaders.map((l) => l.cedula)].forEach((x) => refs.add(x));
    for (const i of plan.invalid) if (i.role !== 'coordinator' && i.target) refs.add(i.target);
    const [srcNames, dstNames, groups] = await Promise.all([
      this.namesOf(m, ss, [...shown.map((p) => p.cedula), ...plan.invalid.map((i) => i.cedula), ...refs]),
      this.namesOf(m, ds, refs),
      this.groupNames(m, ds),
    ]);
    const newGroupExists = groups.has(newGroupCode);
    if (!newGroupExists) groups.set(newGroupCode, source.name);
    const personName = (c: string) => dstNames.get(c) ?? srcNames.get(c) ?? c;
    const placeName = (role: string, value: string | null) =>
      value === null ? null : role === 'coordinator' ? (groups.get(value) ?? value) : personName(value);
    const describe = (p: PlacedPerson) => ({
      cedula: p.cedula,
      name: srcNames.get(p.cedula) ?? p.cedula,
      role: p.role,
      root: p.root,
      outcome: p.outcome,
      to: p.to,
      toName: placeName(p.role, p.to),
      from: p.from,
      fromName: placeName(p.role, p.from),
    });

    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      newGroup: { code: newGroupCode, name: groups.get(newGroupCode) ?? source.name, exists: newGroupExists },
      ...summarizeTree(plan),
      invalid: plan.invalid.map((i) => ({ ...i, name: srcNames.get(i.cedula) ?? i.cedula, targetName: i.target ? placeName(i.role, i.target) : null })),
      conflicts: conflicts.slice(0, 1000).map(describe),
      newPeople: fresh.slice(0, LIMIT).map(describe),
      alreadyPeople: already.slice(0, LIMIT).map(describe),
      landing: landing.map((g) => ({
        code: g.code,
        name: g.code === null ? 'Sin grupo' : (groups.get(g.code) ?? g.code),
        isNew: g.code === newGroupCode && !newGroupExists,
        coordinators: g.coordinators.map((c) => ({
          cedula: c.cedula,
          name: personName(c.cedula),
          status: c.status,
          // Ella misma primero (si también es líder de su grupo), luego por nombre
          leaders: c.leaders
            .map((l) => ({ ...l, name: personName(l.cedula) }))
            .sort((a, b) => (a.cedula === c.cedula ? -1 : b.cedula === c.cedula ? 1 : a.name.localeCompare(b.name, 'es', { numeric: true }))),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
      })),
      ...(full ? { detail: plan.people.map(describe) } : {}),
    };
  }

  // Con «Verificar antes de integrar» prendido no se integran personas sueltas:
  // pasarían sin verificar (se integra lo verificado desde «Integrar»)
  private async noSelectedWhileVerifying(source: Campaign) {
    if ((await this.verify?.setupOf(source.id))?.enabled) {
      throw new ConflictException(`«${source.name}» se está verificando antes de integrarla: integra lo verificado desde «Integrar», o apaga la verificación`);
    }
  }

  async previewSelected(body: Record<string, unknown>) {
    const { source, destination, request } = this.treeRequest(body);
    await this.noSelectedWhileVerifying(source);
    return this.main.transaction('REPEATABLE READ', async (m) => {
      const { plan, newGroupCode } = await this.planFor(m, source, destination, request);
      return this.describeTree(m, source, destination, plan, newGroupCode);
    });
  }

  async integrateSelected(body: Record<string, unknown>, by: string | null = null) {
    const { source, destination, request } = this.treeRequest(body);
    await this.noSelectedWhileVerifying(source);
    await this.backups.beforeAction(destination.id, `Integrar personas de "${source.name}" en esta campaña`, by);
    const src = `"${schemaFor(source.id)}"`;
    const dst = `"${schemaFor(destination.id)}"`;
    const pairs = <T>(rows: T[], a: (r: T) => string, b: (r: T) => string) => [rows.map(a), rows.map(b)];

    const result = await this.main.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [918_273, destination.id]);
      const { plan, createGroup, newGroupCode } = await this.planFor(m, source, destination, request);
      const { ops } = plan;

      await this.copyPersons(m, src, dst, ops.newPersons, ops.existingPersons);
      if (createGroup) {
        await m.query(`INSERT INTO ${dst}.groups (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`, [newGroupCode, source.name]);
      }

      if (ops.insertCoordinators.length) {
        await m.query(
          `INSERT INTO ${dst}.coordinators ("personCedula", "groupCode", "registeredAt")
           SELECT t.c, t.g, COALESCE(s."registeredAt", now()) FROM unnest($1::text[], $2::text[]) AS t(c, g)
             LEFT JOIN ${src}.coordinators s ON s."personCedula" = t.c
           ON CONFLICT ("personCedula") DO NOTHING`,
          pairs(ops.insertCoordinators, (o) => o.cedula, (o) => o.groupCode),
        );
      }
      if (ops.moveCoordinators.length) {
        await m.query(
          `UPDATE ${dst}.coordinators x SET "groupCode" = t.g FROM unnest($1::text[], $2::text[]) AS t(c, g) WHERE x."personCedula" = t.c`,
          pairs(ops.moveCoordinators, (o) => o.cedula, (o) => o.groupCode),
        );
      }

      if (ops.insertLeaders.length) {
        await m.query(
          `INSERT INTO ${dst}.leaders ("personCedula", "coordinatorCedula", "registeredAt")
           SELECT t.c, t.k, COALESCE(s."registeredAt", now()) FROM unnest($1::text[], $2::text[]) AS t(c, k)
             LEFT JOIN ${src}.leaders s ON s."personCedula" = t.c
           ON CONFLICT ("personCedula") DO NOTHING`,
          pairs(ops.insertLeaders, (o) => o.cedula, (o) => o.coordinatorCedula),
        );
      }
      if (ops.moveLeaders.length) {
        await m.query(
          `UPDATE ${dst}.leaders x SET "coordinatorCedula" = t.k FROM unnest($1::text[], $2::text[]) AS t(c, k) WHERE x."personCedula" = t.c`,
          pairs(ops.moveLeaders, (o) => o.cedula, (o) => o.coordinatorCedula),
        );
      }

      // Afiliados: con su cruce del censo si en el origen ya lo tenían (es el
      // mismo censo para todas); si no, quedan por cruzar.
      let notCrossed = 0;
      if (ops.insertAffiliates.length) {
        const voting = `"votingPlaceKey", "votingDepartment", "votingMunicipality", "votingZone", "votingLocality", "votingPlace", "votingAddress", "votingTable"`;
        const inserted: Array<{ crossStatus: string }> = await m.query(
          `INSERT INTO ${dst}.affiliates ("personCedula", "leaderCedula", ${voting}, "crossStatus", "crossedAt", "registeredAt")
           SELECT t.c, t.l, ${voting
             .split(', ')
             .map((col) => `s.${col}`)
             .join(', ')}, COALESCE(s."crossStatus", 'not_crossed'), s."crossedAt", COALESCE(s."registeredAt", now())
             FROM unnest($1::text[], $2::text[]) AS t(c, l)
             LEFT JOIN ${src}.affiliates s ON s."personCedula" = t.c
           ON CONFLICT ("personCedula") DO NOTHING
           RETURNING "crossStatus"`,
          pairs(ops.insertAffiliates, (o) => o.cedula, (o) => o.leaderCedula),
        );
        notCrossed = inserted.filter((r) => r.crossStatus === 'not_crossed').length;
        // Si el destino está sin censo (punto 67), entran sin puesto ni mesa
        await clearCrossIfCensusOff(m, dst, destination.id);
      }
      if (ops.moveAffiliates.length) {
        await m.query(
          `UPDATE ${dst}.affiliates x SET "leaderCedula" = t.l FROM unnest($1::text[], $2::text[]) AS t(c, l) WHERE x."personCedula" = t.c`,
          pairs(ops.moveAffiliates, (o) => o.cedula, (o) => o.leaderCedula),
        );
      }

      // Cruces: el que lo perdió queda registrado; el que ahora lo tiene deja
      // de figurar como intento perdido.
      if (ops.deleteClaims.length) {
        await m.query(
          `DELETE FROM ${dst}.affiliate_claim_attempts x USING unnest($1::text[], $2::text[]) AS t(c, l)
            WHERE x."personCedula" = t.c AND x."attemptedLeaderCedula" = t.l`,
          pairs(ops.deleteClaims, (o) => o.cedula, (o) => o.leaderCedula),
        );
      }
      if (ops.newClaims.length) {
        await m.query(
          `INSERT INTO ${dst}.affiliate_claim_attempts ("personCedula", "attemptedLeaderCedula") SELECT * FROM unnest($1::text[], $2::text[])`,
          pairs(ops.newClaims, (o) => o.cedula, (o) => o.attemptedLeaderCedula),
        );
      }

      return { ...(await this.describeTree(m, source, destination, plan, newGroupCode, true)), notCrossed, people: [...ops.newPersons, ...ops.existingPersons] };
    });

    if (result.notCrossed > 0) this.autoCross.schedule(destination.id);
    // Las fotos de la persona, en segundo plano (ver integration-photos.ts)
    const { people, ...rest } = result;
    const photos = await photosToCopy(this.main, source.id, destination.id, people);
    copyIntegrationPhotosLater(this.main, source.id, destination.id, photos);
    const placed = (rest as { detail?: Array<{ role: string; outcome: string }> }).detail ?? [];
    const fresh = (role: string) => placed.filter((p) => p.role === role && p.outcome === 'new').length;
    await this.movements?.record(destination.id, {
      kind: 'integracion',
      title: `Se integraron personas de «${source.name}» en esta campaña`,
      actor: { name: by ?? 'Super Admin', role: 'superadmin' },
      counts: {
        affiliatesIn: fresh('affiliate'),
        leadersIn: fresh('leader'),
        coordinatorsIn: fresh('coordinator'),
        existing: rest.counts.already,
        moved: rest.counts.moved,
        kept: rest.counts.kept,
        invalid: rest.counts.invalid,
      },
    });
    return { ...rest, photos: photos.length, autoCross: result.notCrossed > 0 && destination.type === 'edil' };
  }
}
