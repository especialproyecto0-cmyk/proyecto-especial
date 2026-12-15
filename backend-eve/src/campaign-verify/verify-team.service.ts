import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { colombiaDayStart } from '../digitizers/digitizer-rules.js';
import { approvedIn, CampaignVerifyService, fullName, text, type Setup, type VerifierAccess } from './campaign-verify.service.js';
import { personPhotos } from './verify-photos.js';
import { cleanVerifySettings, PACKET_SIZE, packetsFor, releasesAt, ROLE_LABELS, schemaOf, statusesSql } from './verify-rules.js';

// Verificar otra campaña en equipo (ver verify-rules.ts, «En equipo»):
// - el verificador: las campañas que verifica y su paquete (se aparta solo);
// - el admin de la campaña destino y el Super Admin: cómo va, el equipo, los
//   coordinadores fijos, cómo se reparte y «Liberar» un paquete.

interface CurrentUser {
  username: string;
  role: string;
}

// Para que dos verificadores que piden paquete a la vez no se lleven el mismo
const CLAIM_LOCK = 724_388;
// Lo más que espera un pedido de paquete a que otro termine de apartar el suyo, y qué responde si se pasa
const CLAIM_WAIT = '5s';
const LOCK_TIMEOUT_CODE = '55P03';
export const CLAIM_BUSY = 'Otra persona está apartando su paquete en este momento. Vuelve a intentar en unos segundos.';

const nameOrder = (alias: string) => `lower(coalesce(${alias}."firstName", '') || ' ' || coalesce(${alias}."lastName", ''))`;

@Injectable()
export class VerifyTeamService {
  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    private readonly verify: CampaignVerifyService,
  ) {}

  // ================= El verificador =================

  // Las campañas que verifica (en el equipo o con coordinadores fijos), con su paquete de ahora
  async mySources(me: CurrentUser) {
    const user = await this.verify.meVerifier(me);
    const rows: Array<{ sourceId: number; mode: string; inTeam: boolean; pins: number }> = await this.main.query(
      `SELECT s."sourceId", s.mode, (t.id IS NOT NULL) AS "inTeam",
              (SELECT count(*) FROM public.campaign_verify_assignments a WHERE a."sourceId" = s."sourceId" AND a."verifierUsername" = $1)::int AS pins
         FROM public.campaign_verify_setups s
         LEFT JOIN public.campaign_verify_team t ON t."sourceId" = s."sourceId" AND t."verifierUsername" = $1
        WHERE s.enabled AND s."destinationId" = $2
        ORDER BY s."sourceId"`,
      [user.username, user.campaignId],
    );
    const sources = [];
    for (const r of rows) {
      const campaign = this.tenancy.findCampaign(r.sourceId);
      // Una campaña de origen suspendida no le sale a nadie (ver verifierAccess)
      if (!campaign?.active || !((r.inTeam && r.mode !== 'manual') || r.pins > 0)) continue;
      const packet = await this.packetCounts(r.sourceId, user.username);
      sources.push({ sourceId: r.sourceId, name: campaign.name, packet });
    }
    return { sources };
  }

  // Cuántas tiene apartadas y cuántas de esas ya se decidieron
  private async packetCounts(sourceId: number, username: string, m: EntityManager | DataSource = this.main) {
    const held: Array<{ cedula: string }> = await m.query(
      `SELECT cedula FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "verifierUsername" = $2`,
      [sourceId, username],
    );
    if (held.length === 0) return { total: 0, pending: 0 };
    const [{ pending }] = (await m.query(
      `SELECT (count(*) FILTER (WHERE s.status = 'pending'))::int AS pending FROM (${statusesSql(schemaOf(sourceId), undefined, '$1')}) s`,
      [held.map((h) => h.cedula)],
    )) as Array<{ pending: number }>;
    return { total: held.length, pending };
  }

  // Su paquete: lo que tiene apartado y sigue por verificar. Si no tiene (o ya
  // lo terminó), se le aparta el siguiente. Para «Uno por uno» y «Tabla».
  async pendingList(me: CurrentUser, sourceIdInput: unknown) {
    const a = await this.verify.verifierAccess(me, sourceIdInput);
    let counts = await this.packetCounts(a.sourceId, a.user.username);
    if (counts.pending === 0) {
      await this.claimPacket(a);
      counts = await this.packetCounts(a.sourceId, a.user.username);
    } else if (counts.total < PACKET_SIZE && (await this.topUpPacket(a, PACKET_SIZE - counts.total))) {
      counts = await this.packetCounts(a.sourceId, a.user.username);
    }
    if (counts.total === 0) return { truncated: false, groups: [], rows: [], packet: null };
    const S = a.S;
    const held: Array<{ cedula: string; groupCoord: string; groupLeader: string | null; heldAt: Date }> = await this.main.query(
      `SELECT cedula, "groupCoord", "groupLeader", "heldAt" FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "verifierUsername" = $2`,
      [a.sourceId, a.user.username],
    );
    if (held.length === 0) return { truncated: false, groups: [], rows: [], packet: null };
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT s.cedula, s.coord, s.leader, s.level, p."firstName", p."lastName", p.phone, p.address, p.neighborhood, p.municipality,
              (p."photoPath" IS NOT NULL) AS "hasPhoto", p."photoPath", p."photoAt", v."correctedAt", v."reviewAskedAt", v.before
         FROM (${statusesSql(S, undefined, '$1')}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
        WHERE s.status = 'pending'
        ORDER BY s.level, p."firstName", p."lastName", s.cedula`,
      [held.map((h) => h.cedula)],
    );
    // Lo que llegó después de entregarle el paquete (topUpPacket) va al final de la lista: así «Uno por uno» no salta
    const heldAt = new Map(held.map((h) => [h.cedula, new Date(h.heldAt).getTime()]));
    rows.sort((x, y) => (heldAt.get(x.cedula) ?? 0) - (heldAt.get(y.cedula) ?? 0));
    const start = Math.min(...heldAt.values());
    const group = held[0];
    const names = await this.personNames(S, [group.groupCoord, group.groupLeader].filter((c): c is string => !!c));
    const coordinatorName = names.get(group.groupCoord) || group.groupCoord;
    const leaderName = group.groupLeader ? names.get(group.groupLeader) || group.groupLeader : null;
    const key = `${group.groupCoord}|${group.groupLeader ?? ''}`;
    const [alerts, photos] = await Promise.all([this.verify.alertsFor(a.sourceId, a.destinationId, rows.map((r) => r.cedula)), personPhotos(rows)]);
    return {
      truncated: false,
      packet: {
        coordinatorCedula: group.groupCoord,
        coordinatorName,
        leaderCedula: group.groupLeader,
        leaderName,
        total: counts.total,
        done: counts.total - counts.pending,
        heldAt: new Date(start),
        // Cuántas se le sumaron después de entregárselo (personas nuevas de ese líder o coordinador)
        joined: held.filter((h) => (heldAt.get(h.cedula) ?? 0) > start).length,
      },
      groups: [
        {
          key,
          coordinatorCedula: group.groupCoord,
          coordinatorName,
          leaderCedula: group.groupLeader,
          leaderName,
          total: counts.total,
          pending: counts.pending,
        },
      ],
      rows: rows.map((r) => {
        const level = Number(r.level);
        return {
          cedula: r.cedula,
          role: ROLE_LABELS[level],
          level,
          group: key,
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          address: r.address,
          neighborhood: r.neighborhood,
          municipality: r.municipality,
          coordinatorCedula: r.coord,
          coordinatorName,
          leaderCedula: level === 2 ? r.leader : null,
          leaderName: level === 2 ? leaderName : null,
          hasPhoto: r.hasPhoto,
          // La foto de la persona (no la del volante): pequeña para la lista y grande para verla
          photo: photos.get(r.cedula) ?? null,
          corrected: !!r.correctedAt,
          review: !!r.reviewAskedAt,
          fixed: r.before && typeof r.before === 'object' ? r.before : {},
          alerts: (alerts.get(r.cedula) ?? []).map((x) => ({ kind: x.kind, tone: x.tone, count: x.count ?? null })),
        };
      }),
    };
  }

  private async personNames(S: string, cedulas: string[]): Promise<Map<string, string>> {
    if (cedulas.length === 0) return new Map();
    const rows: Array<Record<string, any>> = await this.main.query(`SELECT cedula, "firstName", "lastName" FROM ${S}.persons WHERE cedula = ANY($1)`, [cedulas]);
    return new Map(rows.map((r) => [r.cedula, fullName(r.firstName, r.lastName)]));
  }

  // Aparta el siguiente paquete: primero de sus coordinadores fijos y después
  // (si está en el equipo) de la bolsa, de arriba hacia abajo: los
  // coordinadores con sus líderes antes que los afiliados. Suelta lo suyo de
  // antes y lo de otros que quedó quieto.
  private async claimPacket(a: VerifierAccess): Promise<boolean> {
    const S = a.S;
    return this.main.transaction(async (m) => {
      // Espera el candado hasta CLAIM_WAIT y no sin fin: cada pedido que espera tiene tomada una de las conexiones que
      // comparten todas las campañas, y muchos a la vez las acababan (tanda A4, hallazgo n.º 173)
      await m.query(`SET LOCAL lock_timeout = '${CLAIM_WAIT}'`);
      try {
        await m.query('SELECT pg_advisory_xact_lock($1, $2)', [CLAIM_LOCK, a.sourceId]);
      } catch (err) {
        if ((err as { code?: string }).code === LOCK_TIMEOUT_CODE) throw new ConflictException(CLAIM_BUSY);
        throw err;
      }
      await m.query(`SET LOCAL lock_timeout = 0`);
      await m.query(
        `DELETE FROM public.campaign_verify_holds
          WHERE "sourceId" = $1 AND ("verifierUsername" = $2 OR "touchedAt" < now() - make_interval(days => $3))`,
        [a.sourceId, a.user.username, a.setup.idleDays],
      );
      const tries: string[][] = [];
      if (a.pins.length) tries.push(a.pins);
      if (a.inTeam) {
        const [all, pinned] = await Promise.all([
          m.query(`SELECT "personCedula" AS c FROM ${S}.coordinators`) as Promise<Array<{ c: string }>>,
          m.query(`SELECT "coordinatorCedula" AS c FROM public.campaign_verify_assignments WHERE "sourceId" = $1`, [a.sourceId]) as Promise<
            Array<{ c: string }>
          >,
        ]);
        const taken = new Set(pinned.map((r) => r.c));
        tries.push(all.map((r) => r.c).filter((c) => !taken.has(c)));
      }
      // Lo nuevo de un líder (o coordinador) que otro tiene abierto (le falta por decidir) y con
      // espacio es para ese otro (topUpPacket): no sale como un paquete aparte de una o dos personas.
      // Si ya lo terminó, no se le guarda: sale para el siguiente que pida.
      const others = `ARRAY(SELECT cedula FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "verifierUsername" <> $2)`;
      const busy = (
        (await m.query(
          `SELECT h."groupCoord" || '|' || coalesce(h."groupLeader", '') AS key
             FROM public.campaign_verify_holds h
             LEFT JOIN (${statusesSql(S, undefined, others)}) s ON s.cedula = h.cedula
            WHERE h."sourceId" = $1 AND h."verifierUsername" <> $2
            GROUP BY h."verifierUsername", h."groupCoord", h."groupLeader"
           HAVING count(*) < ${PACKET_SIZE} AND bool_or(s.status = 'pending')`,
          [a.sourceId, a.user.username],
        )) as Array<{ key: string }>
      ).map((r) => r.key);
      for (const coords of tries) {
        if (coords.length === 0) continue;
        const [next] = (await m.query(
          `SELECT g.coord, g.leader FROM (
             SELECT s.coord, CASE WHEN s.level = 2 THEN s.leader END AS leader
               FROM (${statusesSql(S, '$1')}) s
               LEFT JOIN public.campaign_verify_holds h ON h."sourceId" = $2 AND h.cedula = s.cedula
              WHERE s.status = 'pending' AND h.cedula IS NULL
              GROUP BY 1, 2) g
           LEFT JOIN ${S}.persons cp ON cp.cedula = g.coord
           LEFT JOIN ${S}.persons lp ON lp.cedula = g.leader
          WHERE (g.coord || '|' || coalesce(g.leader, '')) <> ALL($3::text[])
          ORDER BY (g.leader IS NOT NULL), ${nameOrder('cp')}, g.coord, ${nameOrder('lp')}, g.leader
          LIMIT 1`,
          [coords, a.sourceId, busy],
        )) as Array<{ coord: string; leader: string | null }>;
        if (!next) continue;
        const picked = await this.freeOf(m, a, next.coord, next.leader, PACKET_SIZE);
        if (picked.length === 0) continue;
        await m.query(
          `INSERT INTO public.campaign_verify_holds ("sourceId", cedula, "verifierUsername", "groupCoord", "groupLeader", "heldAt", "touchedAt")
           SELECT $1, c, $2, $3, $4, now(), now() FROM unnest($5::text[]) AS c
           ON CONFLICT ("sourceId", cedula) DO NOTHING`,
          [a.sourceId, a.user.username, next.coord, next.leader, picked.map((r) => r.cedula)],
        );
        return true;
      }
      return false;
    });
  }

  // Lo que sigue por verificar de un grupo (un coordinador con sus líderes, o
  // los afiliados de un líder) y no está en el paquete de nadie, en orden
  private freeOf(m: EntityManager, a: VerifierAccess, coord: string, leader: string | null, limit: number): Promise<Array<{ cedula: string }>> {
    const S = a.S;
    return m.query(
      `SELECT s.cedula FROM (${statusesSql(S, '$1')}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN public.campaign_verify_holds h ON h."sourceId" = $2 AND h.cedula = s.cedula
        WHERE s.status = 'pending' AND h.cedula IS NULL AND (CASE WHEN s.level = 2 THEN s.leader END) IS NOT DISTINCT FROM $3::text
        ORDER BY s.level, p."firstName", p."lastName", s.cedula
        LIMIT ${Math.max(1, Math.min(PACKET_SIZE, Math.floor(limit)))}`,
      [[coord], a.sourceId, leader],
    );
  }

  // Con el paquete abierto (le falta por decidir), lo nuevo de ese mismo líder
  // o coordinador se le suma al final, sin pasar de PACKET_SIZE: así a un líder
  // lo ve una sola persona y no salen paquetes de una o dos. Si otro está
  // apartando un paquete en ese momento, no espera: lo intenta en la próxima
  // vuelta (la pantalla pregunta cada 30 s). No cuenta como actividad: las
  // nuevas quedan con el mismo «touchedAt» del paquete (ver releasesAt).
  private async topUpPacket(a: VerifierAccess, room: number): Promise<boolean> {
    if (room <= 0) return false;
    return this.main.transaction(async (m) => {
      const [{ locked }] = (await m.query('SELECT pg_try_advisory_xact_lock($1, $2) AS locked', [CLAIM_LOCK, a.sourceId])) as Array<{
        locked: boolean;
      }>;
      if (!locked) return false;
      const [group] = (await m.query(
        `SELECT "groupCoord", "groupLeader", max("touchedAt") AS "touchedAt" FROM public.campaign_verify_holds
          WHERE "sourceId" = $1 AND "verifierUsername" = $2 GROUP BY 1, 2 LIMIT 1`,
        [a.sourceId, a.user.username],
      )) as Array<{ groupCoord: string; groupLeader: string | null; touchedAt: Date }>;
      if (!group) return false;
      const picked = await this.freeOf(m, a, group.groupCoord, group.groupLeader, room);
      if (picked.length === 0) return false;
      await m.query(
        `INSERT INTO public.campaign_verify_holds ("sourceId", cedula, "verifierUsername", "groupCoord", "groupLeader", "heldAt", "touchedAt")
         SELECT $1, c, $2, $3, $4, now(), $6 FROM unnest($5::text[]) AS c
         ON CONFLICT ("sourceId", cedula) DO NOTHING`,
        [a.sourceId, a.user.username, group.groupCoord, group.groupLeader, picked.map((r) => r.cedula), group.touchedAt],
      );
      return true;
    });
  }

  // ================= El admin de la destino y el Super Admin =================

  // Super Admin › Verificación: todas las verificaciones (las prendidas primero), y de las prendidas cómo va
  // (lo mismo que «Ver cómo va», resumido). Son pocas: una por campaña de origen.
  async list(now = new Date()) {
    const setups: Array<{ sourceId: number; destinationId: number; enabled: boolean; updatedAt: Date }> = await this.main.query(
      `SELECT "sourceId", "destinationId", enabled, "updatedAt" FROM public.campaign_verify_setups ORDER BY enabled DESC, "updatedAt" DESC`,
    );
    const items = [];
    for (const s of setups) {
      const source = this.tenancy.findCampaign(s.sourceId);
      const destination = this.tenancy.findCampaign(s.destinationId);
      if (!source || !destination) continue;
      const base = { source: { id: source.id, name: source.name }, destination: { id: destination.id, name: destination.name }, changedAt: s.updatedAt };
      if (!s.enabled) {
        items.push({ ...base, enabled: false });
        continue;
      }
      const o = await this.overview(s.sourceId, s.destinationId, now);
      if (!('totals' in o)) continue;
      const working = o.verifiers.filter((v) => v.inTeam || v.coordinators > 0);
      items.push({
        ...base,
        enabled: true,
        totals: o.totals,
        lastIntegratedAt: o.lastIntegratedAt,
        verifiers: working.length,
        today: o.verifiers.reduce((sum, v) => sum + v.today, 0),
      });
    }
    return { items, now };
  }

  // La campaña de origen (prendida). asAdmin: lo pide el admin de una
  // campaña: tiene que ser la destino.
  private async scoped(sourceIdInput: unknown, asAdmin: boolean): Promise<Setup> {
    const sourceId = Number(sourceIdInput);
    const setup = Number.isInteger(sourceId) ? await this.verify.setupOf(sourceId) : null;
    if (asAdmin && (!setup?.enabled || setup.destinationId !== this.tenancy.currentCampaignId())) {
      throw new NotFoundException('Esa campaña no se está verificando para la tuya');
    }
    // El admin de la campaña destino tampoco ve una campaña de origen suspendida (el Super Admin sí)
    if (asAdmin && !(await this.tenancy.findCampaignFresh(sourceId))?.active) {
      throw new NotFoundException('Esa campaña no se está verificando para la tuya');
    }
    if (!setup?.enabled) throw new ConflictException('Primero prende «Verificar antes de integrar»');
    return setup;
  }

  // Las campañas que se verifican para entrar a la del admin (su pestaña en Digitadores)
  async adminSources() {
    const campaignId = this.tenancy.currentCampaignId();
    const rows: Array<{ sourceId: number }> = await this.main.query(
      `SELECT "sourceId" FROM public.campaign_verify_setups WHERE enabled AND "destinationId" = $1 ORDER BY "sourceId"`,
      [campaignId],
    );
    return {
      sources: rows.flatMap((r) => {
        const c = this.tenancy.findCampaign(r.sourceId);
        return c?.active ? [{ sourceId: c.id, name: c.name }] : [];
      }),
    };
  }

  async adminOverview(sourceIdInput: unknown) {
    const setup = await this.scoped(sourceIdInput, true);
    return this.overview(setup.sourceId, setup.destinationId);
  }

  // Cómo va: el total por estado, por nivel y por coordinador (con su
  // verificador fijo), la bolsa, y cada verificador con lo de hoy, el total,
  // si está en el equipo y su paquete
  async overview(sourceIdInput: unknown, destinationIdInput: unknown, now = new Date()) {
    const [source, destination] = this.verify.pair(Number(sourceIdInput), Number(destinationIdInput));
    const setup = await this.verify.setupOf(source.id);
    const base = { source: { id: source.id, name: source.name }, destination: { id: destination.id, name: destination.name } };
    if (!setup?.enabled || setup.destinationId !== destination.id) {
      const other = setup?.enabled ? this.tenancy.findCampaign(setup.destinationId) : null;
      return { ...base, enabled: false, otherDestination: other ? { id: other.id, name: other.name } : null };
    }
    const S = schemaOf(source.id);
    const [groups, coordinators, assignments, verifiers, stats, team, holds] = await Promise.all([
      this.main.query(
        `WITH st AS MATERIALIZED (${statusesSql(S)}),
              r AS (SELECT st.*, (st.status IN ${approvedIn} AND st."integratedAt" IS NULL
                                  AND (st.level = 0 OR c.status IN ${approvedIn}) AND (st.level < 2 OR l.status IN ${approvedIn})) AS ready,
                           (h.cedula IS NOT NULL) AS held
                      FROM st LEFT JOIN st c ON c.cedula = st.coord LEFT JOIN st l ON l.cedula = st.leader
                      LEFT JOIN public.campaign_verify_holds h ON h."sourceId" = $1 AND h.cedula = st.cedula
                            AND h."touchedAt" >= now() - make_interval(days => $2))
         SELECT coord, level, CASE WHEN level = 2 THEN leader END AS gleader, status, held, count(*)::int AS n,
                (count(*) FILTER (WHERE "integratedAt" IS NOT NULL))::int AS integrated, (count(*) FILTER (WHERE ready))::int AS ready
           FROM r GROUP BY 1, 2, 3, 4, 5`,
        [source.id, setup.idleDays],
      ) as Promise<Array<{ coord: string; level: number; gleader: string | null; status: string; held: boolean; n: number; integrated: number; ready: number }>>,
      this.main.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName" FROM ${S}.coordinators c LEFT JOIN ${S}.persons p ON p.cedula = c."personCedula"
          ORDER BY p."firstName", p."lastName"`,
      ) as Promise<Array<Record<string, any>>>,
      this.main.query(`SELECT "coordinatorCedula", "verifierUsername" FROM public.campaign_verify_assignments WHERE "sourceId" = $1`, [
        source.id,
      ]) as Promise<Array<{ coordinatorCedula: string; verifierUsername: string }>>,
      this.verify.destinationVerifiers(destination.id),
      this.main.query(
        `SELECT "decidedBy", (count(*) FILTER (WHERE "decidedAt" >= $1))::int AS today, count(*)::int AS total,
                max("integratedAt") AS "lastIntegratedAt", max("decidedAt") AS "lastAt"
           FROM ${S}.campaign_verify_records WHERE status <> 'pending' GROUP BY 1`,
        [colombiaDayStart(now)],
      ) as Promise<Array<{ decidedBy: string | null; today: number; total: number; lastIntegratedAt: Date | null; lastAt: Date | null }>>,
      this.main.query(`SELECT "verifierUsername" FROM public.campaign_verify_team WHERE "sourceId" = $1`, [source.id]) as Promise<
        Array<{ verifierUsername: string }>
      >,
      this.main.query(
        `SELECT "verifierUsername", "groupCoord", "groupLeader", cedula, "heldAt", "touchedAt" FROM public.campaign_verify_holds WHERE "sourceId" = $1`,
        [source.id],
      ) as Promise<Array<{ verifierUsername: string; groupCoord: string; groupLeader: string | null; cedula: string; heldAt: Date; touchedAt: Date }>>,
    ]);
    const totals = { total: 0, ok: 0, unlisted: 0, rejected: 0, returned: 0, pending: 0, integrated: 0, ready: 0 };
    const levels = [0, 1, 2].map((level) => ({ level, role: ROLE_LABELS[level], total: 0, decided: 0 }));
    const byCoord = new Map<string, { total: number; decided: number; returned: number; pending: number }>();
    const poolGroups = new Map<string, number>();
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
      if (g.status === 'pending' && !g.held) poolGroups.set(`${g.coord}|${g.gleader ?? ''}`, (poolGroups.get(`${g.coord}|${g.gleader ?? ''}`) ?? 0) + g.n);
    }
    // Los paquetes: cuántas de cada uno ya se decidieron
    const heldStatus = new Map<string, string>();
    if (holds.length) {
      const rows: Array<{ cedula: string; status: string }> = await this.main.query(
        `SELECT s.cedula, s.status FROM (${statusesSql(S, undefined, '$1')}) s`,
        [holds.map((h) => h.cedula)],
      );
      for (const r of rows) heldStatus.set(r.cedula, r.status);
    }
    const packets = new Map<string, { coord: string; leader: string | null; total: number; done: number; heldAt: Date; touchedAt: Date }>();
    for (const h of holds) {
      const p = packets.get(h.verifierUsername) ?? { coord: h.groupCoord, leader: h.groupLeader, total: 0, done: 0, heldAt: h.heldAt, touchedAt: h.touchedAt };
      p.total += 1;
      if ((heldStatus.get(h.cedula) ?? 'pending') !== 'pending') p.done += 1;
      if (h.touchedAt > p.touchedAt) p.touchedAt = h.touchedAt;
      packets.set(h.verifierUsername, p);
    }
    const names = await this.personNames(S, [...new Set([...packets.values()].flatMap((p) => [p.coord, p.leader].filter((c): c is string => !!c)))]);
    const assigned = new Map(assignments.map((a) => [a.coordinatorCedula, a.verifierUsername]));
    const verifierNames = new Map(verifiers.map((v) => [v.username, v.name]));
    const statsBy = new Map(stats.map((s) => [s.decidedBy, s]));
    const inTeam = new Set(team.map((t) => t.verifierUsername));
    const lastIntegratedAt = stats.reduce<Date | null>((max, s) => (s.lastIntegratedAt && (!max || s.lastIntegratedAt > max) ? s.lastIntegratedAt : max), null);
    return {
      ...base,
      enabled: true,
      otherDestination: null,
      // La hora del servidor (para «Trabajando ahora» y «Quieto desde…» en la pantalla)
      now,
      mode: setup.mode === 'manual' ? 'manual' : 'team',
      idleDays: setup.idleDays,
      totals,
      levels,
      lastIntegratedAt,
      // Lo que nadie tiene apartado: personas y paquetes por repartir
      pool: { persons: [...poolGroups.values()].reduce((sum, n) => sum + n, 0), packets: packetsFor([...poolGroups.values()]) },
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
      verifiers: verifiers.map((v) => {
        const p = packets.get(v.username);
        return {
          ...v,
          inTeam: inTeam.has(v.username),
          coordinators: assignments.filter((a) => a.verifierUsername === v.username).length,
          today: statsBy.get(v.username)?.today ?? 0,
          total: statsBy.get(v.username)?.total ?? 0,
          lastAt: statsBy.get(v.username)?.lastAt ?? null,
          packet: p
            ? {
                coordinatorName: names.get(p.coord) || p.coord,
                leaderName: p.leader ? names.get(p.leader) || p.leader : null,
                total: p.total,
                done: p.done,
                heldAt: p.heldAt,
                touchedAt: p.touchedAt,
                releasesAt: releasesAt(new Date(p.touchedAt), setup.idleDays),
              }
            : null,
        };
      }),
    };
  }

  // Quiénes están en el equipo: { sourceId, usernames, member }. Al sacar a
  // alguien, su paquete vuelve a la bolsa.
  async setTeam(input: Record<string, unknown>, asAdmin: boolean) {
    const setup = await this.scoped(input.sourceId, asAdmin);
    const usernames = [...new Set((Array.isArray(input.usernames) ? input.usernames : [input.username]).map(text).filter(Boolean))];
    if (usernames.length === 0) throw new BadRequestException('Escoge a quién');
    if (typeof input.member !== 'boolean') throw new BadRequestException('Falta decir si entra o sale del equipo');
    const allowed = new Set((await this.verify.destinationVerifiers(setup.destinationId)).map((v) => v.username));
    if (input.member && usernames.some((u) => !allowed.has(u))) throw new BadRequestException('Ese digitador no tiene el permiso «Verificar»');
    if (input.member) {
      await this.main.query(
        `INSERT INTO public.campaign_verify_team ("sourceId", "verifierUsername", "createdAt") SELECT $1, u, now() FROM unnest($2::text[]) AS u
         ON CONFLICT ("sourceId", "verifierUsername") DO NOTHING`,
        [setup.sourceId, usernames],
      );
    } else {
      await this.main.transaction(async (m) => {
        await m.query(`DELETE FROM public.campaign_verify_team WHERE "sourceId" = $1 AND "verifierUsername" = ANY($2)`, [setup.sourceId, usernames]);
        await m.query(`DELETE FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "verifierUsername" = ANY($2)`, [setup.sourceId, usernames]);
      });
    }
    return { ok: true, member: input.member, usernames: usernames.length };
  }

  // Cómo se reparte («Solo» o «A mano») y a los cuántos días vuelve a la bolsa un paquete quieto
  async setSettings(input: Record<string, unknown>, asAdmin: boolean) {
    const setup = await this.scoped(input.sourceId, asAdmin);
    const clean = cleanVerifySettings(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    await this.main.transaction(async (m) => {
      await m.query(
        `UPDATE public.campaign_verify_setups SET mode = COALESCE($2, mode), "idleDays" = COALESCE($3, "idleDays"), "updatedAt" = now() WHERE "sourceId" = $1`,
        [setup.sourceId, clean.mode ?? null, clean.idleDays ?? null],
      );
      // «A mano»: sin bolsa; lo apartado de la bolsa vuelve (lo de los coordinadores fijos sigue)
      if (clean.mode === 'manual') {
        await m.query(
          `DELETE FROM public.campaign_verify_holds h WHERE h."sourceId" = $1 AND NOT EXISTS (
             SELECT 1 FROM public.campaign_verify_assignments a
              WHERE a."sourceId" = h."sourceId" AND a."coordinatorCedula" = h."groupCoord" AND a."verifierUsername" = h."verifierUsername")`,
          [setup.sourceId],
        );
      }
    });
    return { ok: true, ...clean };
  }

  // «Liberar paquete»: lo apartado por ese verificador vuelve a la bolsa
  async release(input: Record<string, unknown>, asAdmin: boolean) {
    const setup = await this.scoped(input.sourceId, asAdmin);
    const username = text(input.username);
    if (!username) throw new BadRequestException('Escoge de quién');
    const out = await this.main.query(`DELETE FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "verifierUsername" = $2 RETURNING cedula`, [
      setup.sourceId,
      username,
    ]);
    const released = Array.isArray(out) && Array.isArray(out[0]) ? out[0].length : Array.isArray(out) ? out.length : 0;
    return { released };
  }

  // Un coordinador fijo para alguien (o varios a la vez); null lo quita. Lo
  // que otros tenían apartado de ese coordinador vuelve a la bolsa.
  async setAssignment(input: Record<string, unknown>, asAdmin = false) {
    const setup = await this.scoped(input.sourceId, asAdmin);
    const sourceId = setup.sourceId;
    const cedulas = [...new Set((Array.isArray(input.coordinators) ? input.coordinators : [input.coordinatorCedula]).map(text).filter(Boolean))];
    if (cedulas.length === 0) throw new BadRequestException('Escoge el coordinador');
    const found: Array<{ cedula: string }> = await this.main.query(
      `SELECT "personCedula" AS cedula FROM ${schemaOf(sourceId)}.coordinators WHERE "personCedula" = ANY($1)`,
      [cedulas],
    );
    if (found.length !== cedulas.length) throw new NotFoundException('Ese coordinador no está en la campaña');
    const username = input.verifierUsername === null ? null : text(input.verifierUsername);
    if (username === '') throw new BadRequestException('Escoge el verificador');
    if (username && !(await this.verify.destinationVerifiers(setup.destinationId)).some((v) => v.username === username)) {
      throw new BadRequestException('Ese digitador no tiene el permiso «Verificar»');
    }
    await this.main.transaction(async (m) => {
      if (username === null) {
        await m.query(`DELETE FROM public.campaign_verify_assignments WHERE "sourceId" = $1 AND "coordinatorCedula" = ANY($2)`, [sourceId, cedulas]);
      } else {
        await m.query(
          `INSERT INTO public.campaign_verify_assignments ("sourceId", "coordinatorCedula", "verifierUsername", "createdAt")
           SELECT $1, c, $3, now() FROM unnest($2::text[]) AS c
           ON CONFLICT ("sourceId", "coordinatorCedula") DO UPDATE SET "verifierUsername" = $3`,
          [sourceId, cedulas, username],
        );
        await m.query(
          `DELETE FROM public.campaign_verify_holds WHERE "sourceId" = $1 AND "groupCoord" = ANY($2) AND "verifierUsername" <> $3`,
          [sourceId, cedulas, username],
        );
      }
    });
    return { ok: true, coordinators: cedulas.length };
  }
}
