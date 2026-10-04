import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { Campaign } from '../tenancy/campaign.entity.js';
import { planIntegration, summarizePlan, integrationGroupCode, IntegrationSource, IntegrationDestination } from './integration-plan.js';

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
  ) {}

  private pair(aId: number, bId: number): [Campaign, Campaign] {
    const a = this.tenancy.findCampaign(aId);
    const b = this.tenancy.findCampaign(bId);
    if (!a || !b) throw new NotFoundException('Esa campaña no existe');
    if (a.id === b.id) throw new BadRequestException('Elige dos campañas distintas');
    return [a, b];
  }

  // ---- Cruzar campañas ----

  // Tabla de traslape: cuántos afiliados tiene cada campaña y cuántos
  // comparte con cada una de las demás.
  async overlapMatrix() {
    const campaigns = await this.tenancy.refreshCampaigns();
    const totals: Array<{ id: number; total: number }> = campaigns.length
      ? await this.main.query(campaigns.map((c) => `SELECT ${c.id} AS id, count(*)::int AS total FROM "${schemaFor(c.id)}".affiliates`).join(' UNION ALL '))
      : [];
    const pairs: string[] = [];
    for (let i = 0; i < campaigns.length; i++) {
      for (let j = i + 1; j < campaigns.length; j++) {
        const [a, b] = [campaigns[i], campaigns[j]];
        pairs.push(
          `SELECT ${a.id} AS a, ${b.id} AS b, count(*)::int AS shared
             FROM "${schemaFor(a.id)}".affiliates x JOIN "${schemaFor(b.id)}".affiliates y ON y."personCedula" = x."personCedula"`,
        );
      }
    }
    const shared: Array<{ a: number; b: number; shared: number }> = pairs.length ? await this.main.query(pairs.join(' UNION ALL ')) : [];
    const totalById = new Map(totals.map((t) => [Number(t.id), t.total]));
    return {
      campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, type: c.type, total: totalById.get(c.id) ?? 0 })),
      pairs: shared.map((p) => ({ a: Number(p.a), b: Number(p.b), shared: p.shared })),
    };
  }

  // Campaña A contra campaña B: quiénes están en las dos, con su líder y
  // coordinador en cada una.
  async compare(aId: number, bId: number) {
    const [a, b] = this.pair(aId, bId);
    const sa = `"${schemaFor(a.id)}"`;
    const sb = `"${schemaFor(b.id)}"`;
    const [totals]: Array<{ totalA: number; totalB: number }> = await this.main.query(
      `SELECT (SELECT count(*)::int FROM ${sa}.affiliates) AS "totalA", (SELECT count(*)::int FROM ${sb}.affiliates) AS "totalB"`,
    );
    const rows: Array<Record<string, string | null>> = await this.main.query(
      `SELECT x."personCedula" AS cedula,
              ${fullName('pa')} AS "nameA",
              ${fullName('pb')} AS "nameB",
              x."leaderCedula" AS "leaderCedulaA", ${fullName('lpa')} AS "leaderA", ${fullName('cpa')} AS "coordinatorA",
              y."leaderCedula" AS "leaderCedulaB", ${fullName('lpb')} AS "leaderB", ${fullName('cpb')} AS "coordinatorB",
              COALESCE(x."votingPlace", y."votingPlace") AS "votingPlace",
              COALESCE(x."votingTable", y."votingTable") AS "votingTable"
         FROM ${sa}.affiliates x
         JOIN ${sb}.affiliates y ON y."personCedula" = x."personCedula"
         LEFT JOIN ${sa}.persons pa ON pa.cedula = x."personCedula"
         LEFT JOIN ${sb}.persons pb ON pb.cedula = y."personCedula"
         LEFT JOIN ${sa}.leaders la ON la."personCedula" = x."leaderCedula"
         LEFT JOIN ${sa}.persons lpa ON lpa.cedula = x."leaderCedula"
         LEFT JOIN ${sa}.persons cpa ON cpa.cedula = la."coordinatorCedula"
         LEFT JOIN ${sb}.leaders lb ON lb."personCedula" = y."leaderCedula"
         LEFT JOIN ${sb}.persons lpb ON lpb.cedula = y."leaderCedula"
         LEFT JOIN ${sb}.persons cpb ON cpb.cedula = lb."coordinatorCedula"
        ORDER BY lower(COALESCE(pa."firstName", '') || ' ' || COALESCE(pa."lastName", '')) COLLATE "C", x."personCedula"`,
    );
    return {
      a: { id: a.id, name: a.name, total: totals.totalA },
      b: { id: b.id, name: b.name, total: totals.totalB },
      shared: rows.length,
      rows,
    };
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

  // Integra de verdad. Todo en una transacción: o entra completo, o nada. El
  // plan se vuelve a calcular aquí adentro (no se confía en la vista previa,
  // que pudo quedar vieja).
  async integrate(sourceId: number, destinationId: number) {
    const [source, destination] = this.pair(sourceId, destinationId);
    const src = `"${schemaFor(source.id)}"`;
    const dst = `"${schemaFor(destination.id)}"`;
    const groupCode = integrationGroupCode(source.id);

    const summary = await this.main.transaction(async (m) => {
      // Una integración a la vez sobre el mismo destino.
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [918_273, destination.id]);
      const plan = planIntegration(await this.loadSource(m, schemaFor(source.id)), await this.loadDestination(m, schemaFor(destination.id)));

      // 1. Personas: las nuevas, completas; las que ya existían, solo se les
      //    rellena lo que el destino tiene vacío.
      if (plan.newPersons.length) {
        await m.query(
          `INSERT INTO ${dst}.persons (cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, "birthDate", sex, lat, lng, "geocodedAt", "geocodedAddress")
           SELECT cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, "birthDate", sex, lat, lng, "geocodedAt", "geocodedAddress"
             FROM ${src}.persons WHERE cedula = ANY($1)
           ON CONFLICT (cedula) DO NOTHING`,
          [plan.newPersons],
        );
      }
      if (plan.existingPersons.length) {
        const fill = (col: string) => `${col} = COALESCE(NULLIF(p.${col}, ''), s.${col})`;
        await m.query(
          `UPDATE ${dst}.persons p
              SET ${['phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality', 'sex'].map(fill).join(', ')},
                  "birthDate" = COALESCE(p."birthDate", s."birthDate")
             FROM ${src}.persons s
            WHERE p.cedula = s.cedula AND p.cedula = ANY($1)`,
          [plan.existingPersons],
        );
      }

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
}
