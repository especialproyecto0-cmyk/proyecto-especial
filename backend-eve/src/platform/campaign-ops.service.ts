import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { Campaign } from '../tenancy/campaign.entity.js';
import { AutoCrossService } from '../census/auto-cross.service.js';
import { planIntegration, summarizePlan, integrationGroupCode, IntegrationSource, IntegrationDestination } from './integration-plan.js';
import { CampaignScope, CampaignStructure, parseScope, peopleInScope, roleOf, scopeExists } from './campaign-structure.js';
import {
  INTEGRATE_AS,
  IntegrateAs,
  SelectedDestination,
  SelectedPlan,
  SelectedRequest,
  SelectedSource,
  normalizeCedulas,
  planSelected,
  summarizeSelected,
  targetExists,
} from './selected-integration.js';
import { campaignResponsibles } from './campaign-responsibles.js';
import { BackupsService } from '../backups/backups.service.js';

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
  ) {}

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
    const rows: Array<{ cedula: string; name: string | null; coordinator: boolean; leader: boolean; leaderCedula: string | null; leaderName: string | null }> =
      await this.main.query(
        `SELECT p.cedula, ${fullName('p')} AS name,
                co."personCedula" IS NOT NULL AS coordinator, le."personCedula" IS NOT NULL AS leader,
                af."leaderCedula", ${fullName('lp')} AS "leaderName"
           FROM ${s}.persons p
           LEFT JOIN ${s}.coordinators co ON co."personCedula" = p.cedula
           LEFT JOIN ${s}.leaders le ON le."personCedula" = p.cedula
           LEFT JOIN ${s}.affiliates af ON af."personCedula" = p.cedula
           LEFT JOIN ${s}.persons lp ON lp.cedula = af."leaderCedula"
          WHERE (co."personCedula" IS NOT NULL OR le."personCedula" IS NOT NULL OR af."personCedula" IS NOT NULL)
            AND (p.cedula LIKE $1 || '%' OR ${fullName('p')} ILIKE '%' || $1 || '%')
          ORDER BY name NULLS LAST, p.cedula
          LIMIT 20`,
        [q.replace(/[%_\\]/g, '')],
      );
    return rows.map((r) => ({
      cedula: r.cedula,
      name: r.name ?? r.cedula,
      role: r.coordinator ? 'coordinator' : r.leader ? 'leader' : 'affiliate',
      leaderCedula: r.leaderCedula,
      leaderName: r.leaderName,
    }));
  }

  // ---- Cruzar campañas ----

  // Todas las personas de la estructura de una campaña (coordinadores,
  // líderes y afiliados), una vez cada una.
  private static peopleSql(schema: string) {
    const s = `"${schema}"`;
    return `SELECT "personCedula" AS c FROM ${s}.coordinators UNION SELECT "personCedula" FROM ${s}.leaders UNION SELECT "personCedula" FROM ${s}.affiliates`;
  }

  // Tabla de traslape: cuántas personas tiene cada campaña y cuántas comparte
  // con cada una de las demás.
  async overlapMatrix() {
    const campaigns = await this.tenancy.refreshCampaigns();
    const people = (c: Campaign) => CampaignOpsService.peopleSql(schemaFor(c.id));
    const totals: Array<{ id: number; total: number }> = campaigns.length
      ? await this.main.query(campaigns.map((c) => `SELECT ${c.id} AS id, count(*)::int AS total FROM (${people(c)}) t`).join(' UNION ALL '))
      : [];
    const pairs: string[] = [];
    for (let i = 0; i < campaigns.length; i++) {
      for (let j = i + 1; j < campaigns.length; j++) {
        const [a, b] = [campaigns[i], campaigns[j]];
        pairs.push(`SELECT ${a.id} AS a, ${b.id} AS b, count(*)::int AS shared FROM (${people(a)}) x JOIN (${people(b)}) y USING (c)`);
      }
    }
    const [shared, responsibles]: [Array<{ a: number; b: number; shared: number }>, Awaited<ReturnType<typeof campaignResponsibles>>] = await Promise.all([
      pairs.length ? this.main.query(pairs.join(' UNION ALL ')) : Promise.resolve([]),
      campaignResponsibles(this.main, campaigns),
    ]);
    const totalById = new Map(totals.map((t) => [Number(t.id), t.total]));
    return {
      campaigns: campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        responsible: responsibles.get(c.id) ?? null,
        total: totalById.get(c.id) ?? 0,
      })),
      pairs: shared.map((p) => ({ a: Number(p.a), b: Number(p.b), shared: p.shared })),
    };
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
    const plan = await this.main.transaction('REPEATABLE READ', async (m) =>
      planIntegration(await this.loadSource(m, schemaFor(source.id)), await this.loadDestination(m, schemaFor(destination.id))),
    );
    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      groupCode: integrationGroupCode(source.id),
      ...summarizePlan(plan),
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
  async integrate(sourceId: number, destinationId: number, by: string | null = null) {
    const [source, destination] = this.pair(sourceId, destinationId);
    // Antes de escribir en el destino, un respaldo de cómo estaba.
    await this.backups.beforeAction(destination.id, `Integrar "${source.name}" en esta campaña`, by);
    const src = `"${schemaFor(source.id)}"`;
    const dst = `"${schemaFor(destination.id)}"`;
    const groupCode = integrationGroupCode(source.id);

    const summary = await this.main.transaction(async (m) => {
      // Una integración a la vez sobre el mismo destino.
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [918_273, destination.id]);
      const plan = planIntegration(await this.loadSource(m, schemaFor(source.id)), await this.loadDestination(m, schemaFor(destination.id)));

      // 1. Personas: las nuevas, completas; las que ya existían, solo se les
      //    rellena lo que el destino tiene vacío.
      await this.copyPersons(m, src, dst, plan.newPersons, plan.existingPersons);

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
      if (plan.newAffiliates.length) {
        const cols = `"personCedula", "leaderCedula", "votingPlaceKey", "votingDepartment", "votingMunicipality", "votingZone", "votingLocality", "votingPlace", "votingAddress", "votingTable", "crossStatus", "crossedAt", "registeredAt"`;
        await m.query(
          `INSERT INTO ${dst}.affiliates (${cols})
           SELECT ${cols} FROM ${src}.affiliates WHERE "personCedula" = ANY($1)
           ON CONFLICT ("personCedula") DO NOTHING`,
          [plan.newAffiliates],
        );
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
      return summarizePlan(plan);
    });

    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      groupCode,
      ...summary,
    };
  }

  // ---- Integrar específico: personas puntuales, donde diga el Super Admin ----

  private selectedRequest(body: Record<string, unknown>) {
    const [source, destination] = this.pair(Number(body.sourceId), Number(body.destinationId));
    const as = body.as as IntegrateAs;
    if (!INTEGRATE_AS.includes(as)) throw new BadRequestException('Elige cómo entran: afiliado, líder o coordinador');
    const target = String(body.target ?? '').trim();
    if (!target) throw new BadRequestException(as === 'affiliate' ? 'Elige el líder' : as === 'leader' ? 'Elige el coordinador' : 'Elige el grupo');
    const cedulas = normalizeCedulas(body.cedulas);
    if (cedulas.length === 0) throw new BadRequestException('Elige al menos una persona');
    if (cedulas.length > 20_000) throw new BadRequestException('Son demasiadas cédulas para una sola vez (máximo 20.000)');
    const request: SelectedRequest = { cedulas, as, target, withStructure: body.withStructure === true, force: body.force === true };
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

  // El plan, o un error claro si el destino elegido ya no existe. El grupo
  // con el nombre de la campaña de origen (el mismo del masivo) se puede
  // elegir aunque todavía no exista: se crea al integrar.
  private async planFor(m: EntityManager, source: Campaign, destination: Campaign, request: SelectedRequest) {
    const { src, dst } = await this.loadSelected(m, source, destination);
    const newGroupCode = request.as === 'coordinator' && !dst.groups.has(request.target) ? integrationGroupCode(source.id) : null;
    if (!targetExists(dst, request.as, request.target, newGroupCode)) {
      const what = request.as === 'affiliate' ? 'Ese líder' : request.as === 'leader' ? 'Ese coordinador' : 'Ese grupo';
      throw new BadRequestException(`${what} no existe en ${destination.name}`);
    }
    return { plan: planSelected(src, dst, request), createGroup: newGroupCode !== null };
  }

  // Lo que se le muestra al Super Admin: cada persona elegida con lo que le
  // pasa, con nombres (de dónde estaba o dónde se queda).
  private async describeSelected(m: EntityManager, source: Campaign, destination: Campaign, request: SelectedRequest, plan: SelectedPlan) {
    const [ss, ds] = [schemaFor(source.id), schemaFor(destination.id)];
    const fromCedulas = request.as === 'coordinator' ? [] : plan.items.map((i) => i.from ?? '');
    const [srcNames, dstNames, groups] = await Promise.all([
      this.namesOf(m, ss, plan.items.map((i) => i.cedula)),
      this.namesOf(m, ds, [...fromCedulas, request.as === 'coordinator' ? '' : request.target]),
      this.groupNames(m, ds),
    ]);
    const label = (value: string | null) =>
      value === null ? null : request.as === 'coordinator' ? (groups.get(value) ?? value) : (dstNames.get(value) ?? value);
    const targetName =
      request.as === 'coordinator'
        ? (groups.get(request.target) ?? (request.target === integrationGroupCode(source.id) ? source.name : request.target))
        : (dstNames.get(request.target) ?? request.target);
    return {
      source: { id: source.id, name: source.name },
      destination: { id: destination.id, name: destination.name },
      as: request.as,
      target: { value: request.target, name: targetName },
      ...summarizeSelected(plan),
      // Cuántas filas escribiría integrar (0 = ya está todo, no hay nada que hacer).
      changes: Object.entries(plan.ops)
        .filter(([key]) => key !== 'existingPersons')
        .reduce((sum, [, list]) => sum + list.length, 0),
      items: plan.items.map((i) => ({ ...i, name: srcNames.get(i.cedula) ?? null, fromName: label(i.from) })),
    };
  }

  async previewSelected(body: Record<string, unknown>) {
    const { source, destination, request } = this.selectedRequest(body);
    return this.main.transaction('REPEATABLE READ', async (m) => {
      const { plan } = await this.planFor(m, source, destination, request);
      return this.describeSelected(m, source, destination, request, plan);
    });
  }

  async integrateSelected(body: Record<string, unknown>, by: string | null = null) {
    const { source, destination, request } = this.selectedRequest(body);
    await this.backups.beforeAction(destination.id, `Integrar personas de "${source.name}" en esta campaña`, by);
    const src = `"${schemaFor(source.id)}"`;
    const dst = `"${schemaFor(destination.id)}"`;
    const pairs = <T>(rows: T[], a: (r: T) => string, b: (r: T) => string) => [rows.map(a), rows.map(b)];

    const result = await this.main.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [918_273, destination.id]);
      const { plan, createGroup } = await this.planFor(m, source, destination, request);
      const { ops } = plan;

      await this.copyPersons(m, src, dst, ops.newPersons, ops.existingPersons);
      if (createGroup && ops.insertCoordinators.length + ops.moveCoordinators.length > 0) {
        await m.query(`INSERT INTO ${dst}.groups (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`, [request.target, source.name]);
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

      return { ...(await this.describeSelected(m, source, destination, request, plan)), notCrossed };
    });

    if (result.notCrossed > 0) this.autoCross.schedule(destination.id);
    return { ...result, autoCross: result.notCrossed > 0 && destination.type === 'edil' };
  }
}
