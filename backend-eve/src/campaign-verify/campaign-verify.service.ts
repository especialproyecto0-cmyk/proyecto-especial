import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { DataVersions } from '../tenancy/data-versions.js';
import { AutoCrossService } from '../census/auto-cross.service.js';
import { draftColumns } from '../digitizers/digitizer-sheets.service.js';
import { parseScope } from '../digitizers/digitizer-rules.js';
import { colombiaDay } from '../digitizers/digitizer-sheets.rules.js';
import { cleanAlertSettings, DEFAULT_ALERT_SETTINGS, type AlertSettings } from '../digitizers/coordinator-alerts.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { inParts, sumInParts } from '../shared/in-parts.js';
import { photoViewUrl } from '../storage/photo-storage.js';
import { personPhotos } from './verify-photos.js';
import {
  APPROVED,
  CAMPAIGN_RETURN_FIELDS,
  campaignReturnText,
  canAskReview,
  cleanCampaignReturn,
  cleanDecision,
  cleanReviewNote,
  personFingerprintSql,
  fingerprintUpgradeSql,
  recordsWhere,
  rejectText,
  ROLE_LABELS,
  schemaOf,
  statusesSql,
  VERIFY_EDITABLE,
  VERIFY_RETURN_MAX,
  type VerifyEditable,
  universeSql,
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
export interface Setup {
  sourceId: number;
  destinationId: number;
  enabled: boolean;
  mode: string;
  idleDays: number;
}

// Lo que puede hacer un verificador en una campaña de origen (ver verifierAccess)
export interface VerifierAccess {
  user: { username: string; name: string; campaignId: number };
  sourceId: number;
  destinationId: number;
  setup: Setup;
  // Los coordinadores que le dieron fijos, y si está en el equipo (con la bolsa prendida)
  pins: string[];
  inTeam: boolean;
  S: string;
}

const GROUP_LIMIT = 300;
export const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
// La foto se puso después de ese momento (p. ej. después de que se la devolvieran)
export const photoAfter = (photoAt: Date | string | null | undefined, when: Date | string | null | undefined) =>
  !!photoAt && !!when && new Date(photoAt).getTime() > new Date(when).getTime();
export const approvedIn = `('${APPROVED.join("','")}')`;
export const rowsOf = (out: unknown): Array<Record<string, any>> => (Array.isArray(out) && Array.isArray(out[0]) ? out[0] : (out as Array<Record<string, any>>));

const VERIFY_LOGGER = new Logger('Verificar campaña');

@Injectable()
export class CampaignVerifyService {
  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @Optional() private readonly autoCross?: AutoCrossService,
    @Optional() private readonly dataVersions?: DataVersions,
  ) {}

  // Lo decidido antes de guardar para qué destino era (hallazgo n.º 10): se le pone el destino que tiene hoy esa
  // verificación. Corre en cada arranque, pero solo toca lo que todavía no lo tiene.
  async onApplicationBootstrap(): Promise<void> {
    try {
      const setups: Array<{ sourceId: number; destinationId: number }> = await this.main.query(
        `SELECT "sourceId", "destinationId" FROM public.campaign_verify_setups`,
      );
      for (const s of setups.filter((x) => this.tenancy.findCampaign(x.sourceId))) {
        await this.main.query(
          `UPDATE ${schemaOf(s.sourceId)}.campaign_verify_records SET "destinationId" = $1
            WHERE "destinationId" IS NULL AND ("decidedAt" IS NOT NULL OR "integratedAt" IS NOT NULL OR "lastReturnByName" IS NOT NULL)`,
          [s.destinationId],
        );
      }
    } catch (err) {
      VERIFY_LOGGER.warn(`No se pudo completar a qué destino era lo ya decidido: ${err instanceof Error ? err.message : String(err)}`);
    }
    // La huella ahora también lleva nacimiento, sexo y foto (por validar n.º 7): lo ya decidido cuyos datos no han
    // cambiado pasa a la huella nueva sin volver a «por verificar». Lo que ya había cambiado sigue por verificar.
    for (const c of this.tenancy.listCampaigns()) {
      const S = schemaOf(c.id);
      await this.main
        .query(fingerprintUpgradeSql(S))
        .catch((err: unknown) => VERIFY_LOGGER.warn(`Huella nueva de lo verificado (campaña ${c.id}): ${err instanceof Error ? err.message : String(err)}`));
    }
    // Las verificaciones de campañas que ya no están (eliminadas antes de que se limpiaran solas, ver forgetCampaign)
    try {
      const orphans: Array<{ sourceId: number }> = await this.main.query(
        `SELECT "sourceId" FROM public.campaign_verify_setups s
          WHERE NOT EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id = s."sourceId")
             OR NOT EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id = s."destinationId")`,
      );
      for (const o of orphans) await this.forgetCampaign(o.sourceId);
    } catch (err) {
      VERIFY_LOGGER.warn(`No se pudieron quitar las verificaciones de campañas eliminadas: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Al eliminar una campaña, su verificación se va: la que la revisaba (si era la de origen) y la que revisaba ella (si
  // era la destino), con su equipo, sus paquetes y sus coordinadores fijos. Antes se quedaban y, si la campaña se
  // restauraba con su mismo número, quedaba otra vez abierta para quienes la verificaban (por validar n.º 6). Si se
  // restaura, el Super Admin la vuelve a prender.
  async forgetCampaign(id: number, m: EntityManager | DataSource = this.main): Promise<void> {
    const rows: Array<{ sourceId: number }> = await m.query(
      `SELECT "sourceId" FROM public.campaign_verify_setups WHERE "sourceId" = $1 OR "destinationId" = $1`,
      [id],
    );
    const sources = [...new Set([id, ...rows.map((r) => Number(r.sourceId))])];
    for (const table of ['campaign_verify_assignments', 'campaign_verify_team', 'campaign_verify_holds', 'campaign_verify_setups']) {
      await m.query(`DELETE FROM public.${table} WHERE "sourceId" = ANY($1)`, [sources]);
    }
  }

  // ================= Lo de las dos campañas =================

  private campaign(id: number): Campaign {
    const c = this.tenancy.findCampaign(id);
    if (!c) throw new NotFoundException('Esa campaña no existe');
    return c;
  }

  async setupOf(sourceId: number): Promise<Setup | null> {
    const rows: Setup[] = await this.main.query(
      `SELECT "sourceId", "destinationId", enabled, mode, "idleDays" FROM public.campaign_verify_setups WHERE "sourceId" = $1`,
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

  // Lo que acaba de entrar a la campaña destino ya no se deshace (y queda a qué campaña entró, hallazgo n.º 10)
  async markIntegrated(m: EntityManager, sourceId: number, cedulas: string[], destinationId: number, now = new Date()): Promise<void> {
    for (const part of inParts(cedulas)) {
      await m.query(
        `UPDATE ${schemaOf(sourceId)}.campaign_verify_records SET "integratedAt" = $2, "destinationId" = $3
          WHERE cedula = ANY($1) AND "integratedAt" IS NULL AND status IN ${approvedIn}`,
        [part, now, destinationId],
      );
    }
  }

  // Los avisos de unas personas de la campaña de origen (al verificarlas): ya
  // está en la campaña destino, celular o dirección repetidos en la campaña de
  // origen, desde los números que puso la destino (Digitadores › Coordinadores,
  // ver coordinator-alerts.ts). Solo ayudan: se verifica todo. «No está en el
  // censo» no: el cruce con el censo es después, y confundía.
  // Desde cuántas personas con el mismo celular o la misma dirección se avisa:
  // los números de la campaña destino (los de fábrica si no los ha cambiado)
  private async alertLimits(destinationId: number): Promise<AlertSettings> {
    const [row] = (await this.main.query(`SELECT "coordinatorAlerts" FROM ${schemaOf(destinationId)}.system_settings WHERE id = 1`)) as Array<{
      coordinatorAlerts: Record<string, number> | null;
    }>;
    const saved = cleanAlertSettings(row?.coordinatorAlerts ?? {});
    return 'error' in saved ? DEFAULT_ALERT_SETTINGS : saved;
  }

  async alertsFor(sourceId: number, destinationId: number, cedulas: string[]) {
    const out = new Map<string, Array<{ kind: string; tone: 'bad' | 'warn' | 'info'; text: string; count?: number }>>();
    if (cedulas.length === 0) return out;
    const S = schemaOf(sourceId);
    const D = schemaOf(destinationId);
    const add = (cedula: string, alert: { kind: string; tone: 'bad' | 'warn' | 'info'; text: string; count?: number }) => {
      if (!out.has(cedula)) out.set(cedula, []);
      out.get(cedula)!.push(alert);
    };
    const limits = await this.alertLimits(destinationId);
    const [inDestination, phones, addresses] = await Promise.all([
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
                  GROUP BY phone HAVING count(*) >= $2) d ON d.phone = p.phone
          WHERE p.cedula = ANY($1)`,
        [cedulas, limits.phoneMin],
      ) as Promise<Array<{ cedula: string; n: number }>>,
      this.main.query(
        `SELECT p.cedula, d.n FROM ${S}.persons p
           JOIN (SELECT address, count(*)::int AS n FROM ${S}.persons
                  WHERE address IN (SELECT address FROM ${S}.persons WHERE cedula = ANY($1) AND address IS NOT NULL AND address <> '')
                  GROUP BY address HAVING count(*) >= $2) d ON d.address = p.address
          WHERE p.cedula = ANY($1)`,
        [cedulas, limits.addressMin],
      ) as Promise<Array<{ cedula: string; n: number }>>,
    ]);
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
        // Cuántas personas tienen ese celular (con ella): «Ver los N»
        count: r.n,
        text: r.n - 1 === 1 ? 'El mismo celular lo tiene otra persona de esta campaña.' : `El mismo celular lo tienen ${r.n - 1} personas más de esta campaña.`,
      });
    for (const r of addresses)
      add(r.cedula, {
        kind: 'address',
        tone: 'warn',
        count: r.n,
        text: r.n - 1 === 1 ? 'La misma dirección la tiene otra persona de esta campaña.' : `La misma dirección la tienen ${r.n - 1} personas más de esta campaña.`,
      });
    return out;
  }

  // ================= El Super Admin =================

  pair(sourceId: number, destinationId: number): [Campaign, Campaign] {
    const source = this.campaign(sourceId);
    const destination = this.campaign(destinationId);
    if (source.id === destination.id) throw new BadRequestException('Escoge dos campañas distintas');
    return [source, destination];
  }

  // Los digitadores con «Verificar» de la campaña destino (para asignarlos)
  async destinationVerifiers(destinationId: number): Promise<Array<{ username: string; name: string }>> {
    const D = schemaOf(destinationId);
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT u.username, u."digitizerScope", p."firstName", p."lastName" FROM ${D}.users u LEFT JOIN ${D}.persons p ON p.cedula = u."personCedula"
        WHERE u.role = 'digitador' ORDER BY p."firstName", p."lastName"`,
    );
    return rows.filter((r) => parseScope(r.digitizerScope).verify).map((r) => ({ username: r.username, name: fullName(r.firstName, r.lastName) || r.username }));
  }

  // Prender o apagar. Una campaña de origen se verifica para una sola
  // destino: si cambia de destino, se quitan los coordinadores fijos, el
  // equipo y los paquetes (los verificadores eran de la otra).
  async setEnabled(input: Record<string, unknown>) {
    const [source, destination] = this.pair(Number(input.sourceId), Number(input.destinationId));
    if (typeof input.enabled !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    const before = await this.setupOf(source.id);
    await this.main.transaction(async (m) => {
      if (before && before.destinationId !== destination.id) {
        for (const table of ['campaign_verify_assignments', 'campaign_verify_team', 'campaign_verify_holds']) {
          await m.query(`DELETE FROM public.${table} WHERE "sourceId" = $1`, [source.id]);
        }
      }
      await m.query(
        `INSERT INTO public.campaign_verify_setups ("sourceId", "destinationId", enabled, "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())
         ON CONFLICT ("sourceId") DO UPDATE SET "destinationId" = $2, enabled = $3, "updatedAt" = now()`,
        [source.id, destination.id, input.enabled],
      );
    });
    return { enabled: input.enabled };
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

  async meVerifier(me: CurrentUser) {
    const campaignId = this.tenancy.currentCampaignId();
    const user = await this.usersRepository.findOne({ where: { username: me.username, role: 'digitador' }, relations: ['person'] });
    if (campaignId === undefined || !user || !parseScope(user.digitizerScope).verify) throw new ForbiddenException('No tienes el permiso de verificar');
    return { username: user.username, name: fullName(user.person?.firstName, user.person?.lastName) || user.username, campaignId };
  }

  // Una campaña que verifica: tiene que estar en el equipo (con la bolsa
  // prendida) o tener coordinadores fijos. Puede decidir a cualquiera de esa
  // campaña (no solo a los de su paquete).
  async verifierAccess(me: CurrentUser, sourceIdInput: unknown): Promise<VerifierAccess> {
    const user = await this.meVerifier(me);
    const sourceId = Number(sourceIdInput);
    const setup = Number.isInteger(sourceId) ? await this.setupOf(sourceId) : null;
    if (!setup?.enabled || setup.destinationId !== user.campaignId) throw new NotFoundException('Esa campaña no se está verificando');
    // Con la campaña de origen suspendida (o que ya no está), nadie la verifica: antes se seguía viendo y cambiando
    // (por validar n.º 6 de la fase 4). Vuelve sola al reactivarla.
    if (!(await this.tenancy.findCampaignFresh(sourceId))?.active) throw new NotFoundException('Esa campaña no se está verificando');
    const [pins, team] = await Promise.all([
      this.main.query(`SELECT "coordinatorCedula" FROM public.campaign_verify_assignments WHERE "sourceId" = $1 AND "verifierUsername" = $2`, [
        sourceId,
        user.username,
      ]) as Promise<Array<{ coordinatorCedula: string }>>,
      this.main.query(`SELECT 1 FROM public.campaign_verify_team WHERE "sourceId" = $1 AND "verifierUsername" = $2`, [sourceId, user.username]) as Promise<
        unknown[]
      >,
    ]);
    const inTeam = setup.mode !== 'manual' && team.length > 0;
    if (!inTeam && pins.length === 0) throw new ForbiddenException('No estás verificando esa campaña');
    return { user, sourceId, destinationId: setup.destinationId, setup, pins: pins.map((r) => r.coordinatorCedula), inTeam, S: schemaOf(sourceId) };
  }

  // Decidió algo: su paquete sigue vivo (no vuelve a la bolsa por quieto)
  async touchHolds(m: EntityManager | DataSource, sourceId: number, username: string, now = new Date()) {
    await m.query(`UPDATE public.campaign_verify_holds SET "touchedAt" = $3 WHERE "sourceId" = $1 AND "verifierUsername" = $2`, [sourceId, username, now]);
  }

  // Una persona, completa, para verificarla (o done: true si ya se decidió)
  async record(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const cedula = text(cedulaInput);
    const S = a.S;
    const [row] = (await this.main.query(
      `SELECT s.cedula, s.coord, s.leader, s.level, s.status, p.*, v."correctedAt", v."correctedByName", v."lastReturnFields", v."lastReturnNote",
              v."lastReturnByName", v."previousCedula", v."reviewAskedAt", v."reviewNote", v."reviewWas", v.before, v."destinationId",
              cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         FROM (${statusesSql(S, undefined, '$1')}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
         LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
         LEFT JOIN ${S}.persons lp ON lp.cedula = s.leader`,
      [[cedula]],
    )) as Array<Record<string, any>>;
    if (!row) throw new NotFoundException('Esa persona no está en esa campaña');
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
              askedBy: row.destinationId === a.destinationId ? row.lastReturnByName : null,
              previousCedula: row.previousCedula,
            }
          : null,
        // La campaña de origen pide revisarlo otra vez (no había entrado): su nota y qué se había decidido
        review: row.reviewAskedAt ? { at: row.reviewAskedAt, note: row.reviewNote, was: row.reviewWas } : null,
        // Lo que ya se corrigió en la tabla (cómo estaba antes), para «Deshacer»
        fixed: row.before && typeof row.before === 'object' ? row.before : {},
      },
    };
  }

  // La persona por verificar con sus datos de ahora (y lo que ya se le corrigió en la tabla)
  private async pendingPerson(m: EntityManager, a: { S: string }, cedula: string) {
    const [row] = (await m.query(
      `SELECT s.status, v.before AS "fixedBefore", p.* FROM (${statusesSql(a.S, undefined, '$1')}) s JOIN ${a.S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${a.S}.campaign_verify_records v ON v.cedula = s.cedula
        FOR UPDATE OF p`,
      [[cedula]],
    )) as Array<Record<string, any>>;
    if (!row) throw new NotFoundException('Esa persona no está en esa campaña');
    if (row.status !== 'pending') throw new ConflictException('Esa persona ya se verificó');
    return row;
  }

  // ✓ entra · ⚠ entra para verificar después · ✗ no entra (con su motivo).
  // Con ✓ o ⚠ se guarda en la campaña de origen lo que corrigió (la cédula no).
  async decide(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const clean = cleanDecision(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const cedula = text(cedulaInput);
    let edited = false;
    await this.main.transaction(async (m) => {
      const person = await this.pendingPerson(m, a, cedula);
      // Lo corregido antes en la tabla se suma (para que «Deshacer» lo devuelva todo)
      const fixed = (person.fixedBefore && typeof person.fixedBefore === 'object' ? person.fixedBefore : {}) as Record<string, string | null>;
      let before: Record<string, string | null> | null = Object.keys(fixed).length ? { ...fixed } : null;
      if (clean.decision !== 'rejected') {
        const sent = Object.fromEntries(Object.entries(input).filter(([k]) => (VERIFY_EDITABLE as readonly string[]).includes(k)));
        const cleaned = draftColumns({ ...person, ...sent, cedula } as never) as Record<VerifyEditable, string | null>;
        if (!cleaned.firstName || !cleaned.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
        const changed = VERIFY_EDITABLE.filter((k) => k in sent && (cleaned[k] ?? null) !== (person[k] ?? null));
        if (changed.length) {
          before = { ...Object.fromEntries(changed.map((k) => [k, person[k] ?? null])), ...fixed };
          await m.query(`UPDATE ${a.S}.persons SET ${changed.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE cedula = $1`, [
            cedula,
            ...changed.map((k) => cleaned[k] ?? null),
          ]);
          edited = true;
        }
      }
      await m.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, reason, note, "returnFields", "decidedBy", "decidedByName", "decidedAt", fingerprint, before, "updatedAt", "destinationId")
         SELECT p.cedula, $2, $3, $4, NULL, $5, $6, $7, ${personFingerprintSql('p')}, $8::jsonb, now(), $9 FROM ${a.S}.persons p WHERE p.cedula = $1
         ON CONFLICT (cedula) DO UPDATE SET status = $2, reason = $3, note = $4, "returnFields" = NULL, "decidedBy" = $5, "decidedByName" = $6,
                "decidedAt" = $7, fingerprint = EXCLUDED.fingerprint, before = $8::jsonb, "integratedAt" = NULL, "updatedAt" = now(),
                "destinationId" = EXCLUDED."destinationId"`,
        [cedula, clean.decision, clean.reason, clean.note, a.user.username, a.user.name, now, before ? JSON.stringify(before) : null, a.destinationId],
      );
      await this.recordActivity(m, a.destinationId, a.user.username, a.sourceId, now, clean.decision === 'rejected' ? { notIn: 1 } : { approved: 1 });
      await this.touchHolds(m, a.sourceId, a.user.username, now);
    });
    if (edited) await this.dataVersions?.bump([a.sourceId]);
    return { ok: true, decision: clean.decision };
  }

  // «Devolver para corregir» a la campaña de origen: una o varias (desde la tabla)
  async returnRecords(me: CurrentUser, sourceIdInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const clean = cleanCampaignReturn(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const cedulas = [...new Set((Array.isArray(input.cedulas) ? input.cedulas : []).map(text).filter(Boolean))];
    if (cedulas.length === 0) throw new BadRequestException('Escoge al menos uno');
    if (cedulas.length > VERIFY_RETURN_MAX) throw new BadRequestException(`Máximo ${VERIFY_RETURN_MAX.toLocaleString('es-CO')} a la vez`);
    const returned = await sumInParts(cedulas, async (part) => {
      const out = await this.main.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, reason, note, "returnFields", "decidedBy", "decidedByName", "decidedAt", fingerprint, before, "updatedAt", "destinationId")
         SELECT s.cedula, 'returned', NULL, $2, $3, $4, $5, $6, ${personFingerprintSql('p')}, NULL, now(), $7
           FROM (${statusesSql(a.S, undefined, '$1')}) s JOIN ${a.S}.persons p ON p.cedula = s.cedula
          WHERE s.status = 'pending'
         ON CONFLICT (cedula) DO UPDATE SET status = 'returned', reason = NULL, note = $2, "returnFields" = $3, "decidedBy" = $4, "decidedByName" = $5,
                "decidedAt" = $6, fingerprint = EXCLUDED.fingerprint,
                before = CASE WHEN campaign_verify_records.status = 'pending' THEN campaign_verify_records.before END, "integratedAt" = NULL, "updatedAt" = now(),
                "destinationId" = EXCLUDED."destinationId"
         RETURNING cedula`,
        [part, clean.note, clean.fields.join(','), a.user.username, a.user.name, now, a.destinationId],
      );
      return rowsOf(out).length;
    });
    if (returned === 0) throw new ConflictException('Esas personas ya se verificaron');
    await this.recordActivity(this.main, a.destinationId, a.user.username, a.sourceId, now, { returned });
    await this.touchHolds(this.main, a.sourceId, a.user.username, now);
    return { returned };
  }

  // «Tabla»: corregir un dato en la celda, sin decidir todavía. Queda en la
  // campaña de origen; cómo estaba se guarda (para «Deshacer» y para que
  // deshacer la decisión después lo devuelva todo).
  async fix(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown, input: Record<string, unknown>) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const cedula = text(cedulaInput);
    const field = text(input.field) as VerifyEditable;
    if (!(VERIFY_EDITABLE as readonly string[]).includes(field)) throw new BadRequestException('Ese dato no se corrige aquí');
    const value = typeof input.value === 'string' ? input.value : input.value === null ? null : '';
    const out = await this.main.transaction(async (m) => {
      const person = await this.pendingPerson(m, a, cedula);
      const cleaned = draftColumns({ ...person, [field]: value, cedula } as never) as Record<VerifyEditable, string | null>;
      if (!cleaned.firstName || !cleaned.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
      const now = cleaned[field] ?? null;
      const fixed = (person.fixedBefore && typeof person.fixedBefore === 'object' ? person.fixedBefore : {}) as Record<string, string | null>;
      if (now === (person[field] ?? null)) return { value: now, changed: false, fixed };
      const merged = { ...fixed, ...(field in fixed ? {} : { [field]: person[field] ?? null }) };
      // Volvió a quedar como estaba: ya no cuenta como corregido
      if (merged[field] === now) delete merged[field];
      await m.query(`UPDATE ${a.S}.persons SET "${field}" = $2 WHERE cedula = $1`, [cedula, now]);
      await m.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, before, "updatedAt") VALUES ($1, 'pending', $2::jsonb, now())
         ON CONFLICT (cedula) DO UPDATE SET before = $2::jsonb, "updatedAt" = now()`,
        [cedula, Object.keys(merged).length ? JSON.stringify(merged) : null],
      );
      return { value: now, changed: true, fixed: merged };
    });
    if (out.changed) await this.dataVersions?.bump([a.sourceId]);
    return { field, value: out.value, fixed: out.fixed };
  }

  // «Deshacer» lo corregido en una celda (mientras siga por verificar)
  async unfix(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown, input: Record<string, unknown>) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const cedula = text(cedulaInput);
    const field = text(input.field) as VerifyEditable;
    if (!(VERIFY_EDITABLE as readonly string[]).includes(field)) throw new BadRequestException('Ese dato no se corrige aquí');
    const out = await this.main.transaction(async (m) => {
      const person = await this.pendingPerson(m, a, cedula);
      const fixed = { ...((person.fixedBefore && typeof person.fixedBefore === 'object' ? person.fixedBefore : {}) as Record<string, string | null>) };
      if (!(field in fixed)) return { value: person[field] ?? null, fixed };
      const was = fixed[field];
      delete fixed[field];
      await m.query(`UPDATE ${a.S}.persons SET "${field}" = $2 WHERE cedula = $1`, [cedula, was]);
      await m.query(`UPDATE ${a.S}.campaign_verify_records SET before = $2::jsonb, "updatedAt" = now() WHERE cedula = $1`, [
        cedula,
        Object.keys(fixed).length ? JSON.stringify(fixed) : null,
      ]);
      return { value: was, fixed };
    });
    await this.dataVersions?.bump([a.sourceId]);
    return { field, ...out };
  }

  // Decidir varios a la vez (✓ · ⚠ · ✗ con su motivo), sin corregir datos.
  // Solo los que siguen por verificar; lo corregido antes en la tabla se
  // conserva para «Deshacer». La pantalla solo deja aprobar así a los que no
  // tienen avisos (o a un grupo que se está mirando con «Ver los N»).
  async decideMany(me: CurrentUser, sourceIdInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const clean = cleanDecision(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const cedulas = [...new Set((Array.isArray(input.cedulas) ? input.cedulas : []).map(text).filter(Boolean))];
    if (cedulas.length === 0) throw new BadRequestException('Escoge al menos uno');
    if (cedulas.length > VERIFY_RETURN_MAX) throw new BadRequestException(`Máximo ${VERIFY_RETURN_MAX.toLocaleString('es-CO')} a la vez`);
    const decided = await sumInParts(cedulas, async (part) => {
      const out = await this.main.query(
        `INSERT INTO ${a.S}.campaign_verify_records (cedula, status, reason, note, "returnFields", "decidedBy", "decidedByName", "decidedAt", fingerprint, before, "updatedAt", "destinationId")
         SELECT s.cedula, $2, $3, $4, NULL, $5, $6, $7, ${personFingerprintSql('p')}, NULL, now(), $8
           FROM (${statusesSql(a.S, undefined, '$1')}) s JOIN ${a.S}.persons p ON p.cedula = s.cedula
          WHERE s.status = 'pending'
         ON CONFLICT (cedula) DO UPDATE SET status = $2, reason = $3, note = $4, "returnFields" = NULL, "decidedBy" = $5, "decidedByName" = $6,
                "decidedAt" = $7, fingerprint = EXCLUDED.fingerprint,
                before = CASE WHEN campaign_verify_records.status = 'pending' THEN campaign_verify_records.before END, "integratedAt" = NULL, "updatedAt" = now(),
                "destinationId" = EXCLUDED."destinationId"
         RETURNING cedula`,
        [part, clean.decision, clean.reason, clean.note, a.user.username, a.user.name, now, a.destinationId],
      );
      return rowsOf(out).length;
    });
    if (decided === 0) throw new ConflictException('Esas personas ya se verificaron');
    await this.recordActivity(this.main, a.destinationId, a.user.username, a.sourceId, now, clean.decision === 'rejected' ? { notIn: decided } : { approved: decided });
    await this.touchHolds(this.main, a.sourceId, a.user.username, now);
    return { decided, decision: clean.decision };
  }

  // «Ver los N»: las personas de la campaña de origen con el mismo celular o
  // la misma dirección que una, con cómo va cada una y quién la decidió.
  async group(me: CurrentUser, sourceIdInput: unknown, query: { cedula?: unknown; kind?: unknown }) {
    const a = await this.verifierAccess(me, sourceIdInput);
    const cedula = text(query.cedula);
    const kind = text(query.kind);
    if (kind !== 'phone' && kind !== 'address') throw new BadRequestException('Escoge qué se repite: el celular o la dirección');
    const S = a.S;
    // Solo la gente que se está verificando (coordinadores, líderes y afiliados de hoy en la campaña de origen): de
    // alguien que el origen ya quitó no se dice nada, ni su dato ni cuántos lo comparten (hallazgo n.º 35)
    const inScope = async (list: string[]): Promise<string[]> =>
      ((await this.main.query(`SELECT u.cedula FROM (${universeSql(S, undefined, '$1')}) u`, [list])) as Array<{ cedula: string }>).map(
        (r) => r.cedula,
      );
    if (!cedula || (await inScope([cedula])).length === 0) throw new NotFoundException('Esa persona no está en lo que verificas');
    const [person] = (await this.main.query(`SELECT phone, address FROM ${S}.persons WHERE cedula = $1`, [cedula])) as Array<Record<string, any>>;
    const value: string | null = person?.[kind] ?? null;
    if (!person || !value) throw new NotFoundException('Esa persona no tiene ese dato');
    const same: Array<{ cedula: string }> = await this.main.query(`SELECT cedula FROM ${S}.persons WHERE ${kind === 'phone' ? 'phone' : 'address'} = $1`, [value]);
    const cedulas = await inScope(same.map((r) => r.cedula));
    const rows: Array<Record<string, any>> = await this.main.query(
      `SELECT s.cedula, s.level, s.status, p."firstName", p."lastName", p.phone, p.address, p.neighborhood, p."photoPath", p."photoAt",
              v.reason, v.note, v."returnFields", v."decidedBy", v."decidedByName", v."decidedAt", v."integratedAt", v."destinationId",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              h."verifierUsername" AS "heldBy"
         FROM (${statusesSql(S, undefined, '$1')}) s
         JOIN ${S}.persons p ON p.cedula = s.cedula
         LEFT JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
         LEFT JOIN ${S}.persons lp ON lp.cedula = CASE WHEN s.level = 2 THEN s.leader END
         LEFT JOIN ${S}.persons cp ON cp.cedula = s.coord
         LEFT JOIN public.campaign_verify_holds h ON h."sourceId" = $2 AND h.cedula = s.cedula
        ORDER BY (s.cedula = $3) DESC, (s.status = 'pending') DESC, p."firstName", p."lastName", s.cedula
        LIMIT ${GROUP_LIMIT}`,
      [cedulas, a.sourceId, cedula],
    );
    const holders = [...new Set(rows.map((r) => r.heldBy).filter((u) => u && u !== a.user.username))];
    const photos = await personPhotos(rows);
    const names = new Map((await this.destinationVerifiers(a.destinationId)).map((v) => [v.username, v.name]));
    return {
      kind,
      value,
      total: cedulas.length,
      truncated: cedulas.length > GROUP_LIMIT,
      leaders: new Set(rows.filter((r) => Number(r.level) === 2).map((r) => fullName(r.leaderFirst, r.leaderLast))).size,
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
          leaderName: level === 2 ? fullName(r.leaderFirst, r.leaderLast) || null : null,
          coordinatorName: fullName(r.coordFirst, r.coordLast) || null,
          status: r.status,
          // Lo decidido: el motivo de ✗ o qué se devolvió, quién y cuándo
          reason: r.status === 'rejected' ? r.reason : null,
          returnFields: r.status === 'returned' ? String(r.returnFields ?? '').split(',').filter(Boolean) : [],
          // Quién decidió, solo si fue para este destino (si la verificación venía de otro, su gente no se ve, n.º 10)
          decidedByName: r.status === 'pending' || r.destinationId !== a.destinationId ? null : r.decidedByName,
          decidedAt: r.status === 'pending' ? null : r.decidedAt,
          mine: r.status !== 'pending' && r.decidedBy === a.user.username,
          integrated: !!r.integratedAt,
          photo: photos.get(r.cedula) ?? null,
          // En el paquete de otro verificador (se puede decidir igual)
          heldByName: r.status === 'pending' && r.heldBy && r.heldBy !== a.user.username ? (names.get(r.heldBy) ?? null) : null,
        };
      }),
      others: holders.length,
    };
  }

  // Deshacer una decisión suya mientras no haya entrado a la campaña destino:
  // vuelve a quedar por verificar, con los datos como estaban antes de corregirlos
  async undo(me: CurrentUser, sourceIdInput: unknown, cedulaInput: unknown) {
    const a = await this.verifierAccess(me, sourceIdInput);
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
      // Si la campaña de origen lo había corregido (o pidió revisarlo), eso se conserva (el verificador lo vuelve a ver)
      if (rec.correctedAt || rec.reviewAskedAt) {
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
      `SELECT count(*)::int AS returned FROM (${statusesSql(S, undefined, recordsWhere(S, "status = 'returned'"))}) s WHERE s.status = 'returned'`,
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
    const returned = `SELECT s.cedula, s.coord, s.leader, s.level, v."returnFields", v.note, v."decidedAt"
                        FROM (${statusesSql(S, undefined, recordsWhere(S, "status = 'returned'"))}) s JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
                       WHERE s.status = 'returned'`;
    const [rows, counts] = await Promise.all([
      this.main.query(
        `SELECT r.*, p."firstName", p."lastName", p.phone, p.phone2, p.email, p.address, p.neighborhood, p.municipality, p."photoPath", p."photoAt",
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
    const [all, photos] = await Promise.all([
      this.main.query(`SELECT count(*)::int AS n FROM (${returned}) r`) as Promise<Array<{ n: number }>>,
      personPhotos(rows),
    ]);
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
          // La foto de registro, y si ya le pusieron una nueva después de que se la devolvieran
          photo: photos.get(r.cedula) ?? null,
          photoChanged: photoAfter(r.photoAt, r.decidedAt),
          note: r.note,
          // Lo decidió la otra campaña: no se dice qué digitador (para que nadie lo presione)
          at: r.decidedAt,
          // La cédula solo se cambia aquí si es solo afiliado (la de un líder o coordinador, en Organización)
          canChangeCedula: level === 2,
        };
      }),
    };
  }

  private async returnedRow(m: EntityManager, S: string, cedula: string) {
    const [row] = (await m.query(
      `SELECT s.level, v.* FROM (${statusesSql(S, undefined, '$1')}) s JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
        WHERE s.status = 'returned'`,
      [[cedula]],
    )) as Array<Record<string, any>>;
    if (!row) throw new ConflictException('Esa persona ya no está por corregir');
    return row;
  }

  // «No entraron» con un motivo que puede ser un error (ver REVIEWABLE_REASONS)
  private async rejectedRow(m: EntityManager, S: string, cedula: string) {
    const [row] = (await m.query(
      `SELECT s.level, v.* FROM (${statusesSql(S, undefined, '$1')}) s JOIN ${S}.campaign_verify_records v ON v.cedula = s.cedula
        WHERE s.status = 'rejected' AND s."integratedAt" IS NULL`,
      [[cedula]],
    )) as Array<Record<string, any>>;
    if (!row) throw new ConflictException('Esa persona ya no está en «No entraron»');
    if (!canAskReview(row.reason)) throw new ConflictException('Ese motivo es definitivo: no se puede pedir que lo revisen otra vez');
    return row;
  }

  // «Corregir y pedir revisión»: lo que no entró por un motivo que puede ser
  // un error vuelve a la cola del verificador, con la nota de la campaña
  async requestReview(me: CurrentUser, cedulaInput: unknown, input: Record<string, unknown>, now = new Date()) {
    const clean = cleanReviewNote(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    return this.correct(me, cedulaInput, input, now, clean.note);
  }

  // Lo corrige y vuelve a la cola del verificador. Si la cédula estaba mal (y
  // es solo afiliado), queda con la nueva, con su mismo líder, foto y datos.
  // review: es de «No entraron» y se pide revisarlo otra vez (con esa nota).
  async correct(me: CurrentUser, cedulaInput: unknown, input: Record<string, unknown>, now = new Date(), review: string | null = null) {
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
      const rec = review ? await this.rejectedRow(m, S, cedula) : await this.returnedRow(m, S, cedula);
      const [person] = (await m.query(`SELECT * FROM ${S}.persons WHERE cedula = $1 FOR UPDATE`, [cedula])) as Array<Record<string, any>>;
      // Se la devolvieron por la foto: no vuelve al verificador con la misma
      if (!review && String(rec.returnFields ?? '').split(',').includes('photo') && !photoAfter(person?.photoAt, rec.decidedAt))
        throw new BadRequestException('Te pidieron cambiar la foto: ponle una nueva antes de mandarla');
      const sent = Object.fromEntries(Object.entries(input).filter(([k]) => (VERIFY_EDITABLE as readonly string[]).includes(k)));
      const cleaned = draftColumns({ ...person, ...sent, cedula } as never) as Record<VerifyEditable, string | null>;
      if (!cleaned.firstName || !cleaned.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
      let target = cedula;
      if (newCedula !== cedula) {
        if (Number(rec.level) !== 2) throw new ConflictException('Es líder o coordinador: su cédula no se cambia aquí (de ella dependen sus afiliados o líderes y su usuario)');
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
          if ((err as { code?: string })?.code === '23503') throw new ConflictException('No se pudo cambiar la cédula aquí: otra parte de tu campaña la nombra (por ejemplo, una revisión de su foto)');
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
      if (review) {
        await m.query(
          `INSERT INTO ${S}.campaign_verify_records (cedula, status, "reviewAskedAt", "reviewNote", "reviewWas", "correctedByName", "previousCedula", "updatedAt")
           VALUES ($1, 'pending', $2, $3, $4, $5, $6, now())
           ON CONFLICT (cedula) DO UPDATE SET status = 'pending', reason = NULL, note = NULL, "returnFields" = NULL, "decidedBy" = NULL, "decidedByName" = NULL,
                  "decidedAt" = NULL, fingerprint = NULL, before = NULL, "integratedAt" = NULL, "reviewAskedAt" = $2, "reviewNote" = $3, "reviewWas" = $4,
                  "correctedByName" = $5, "previousCedula" = $6, "updatedAt" = now()`,
          [target, now, review, rejectText(rec.reason, rec.note), byName, rekeyed ? cedula : null],
        );
        return;
      }
      await m.query(
        `INSERT INTO ${S}.campaign_verify_records (cedula, status, "lastReturnFields", "lastReturnNote", "lastReturnByName", "correctedAt", "correctedByName", "previousCedula", "updatedAt", "destinationId")
         VALUES ($1, 'pending', $2, $3, $4, $5, $6, $7, now(), $8)
         ON CONFLICT (cedula) DO UPDATE SET status = 'pending', reason = NULL, note = NULL, "returnFields" = NULL, "decidedBy" = NULL, "decidedByName" = NULL,
                "decidedAt" = NULL, fingerprint = NULL, before = NULL, "integratedAt" = NULL, "lastReturnFields" = $2, "lastReturnNote" = $3,
                "lastReturnByName" = $4, "correctedAt" = $5, "correctedByName" = $6, "previousCedula" = $7, "updatedAt" = now(), "destinationId" = $8`,
        // De qué destino era quien lo devolvió (si la cédula cambió, la fila es nueva)
        [target, rec.returnFields, rec.note, rec.decidedByName, now, byName, rekeyed ? cedula : null, rec.destinationId ?? null],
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
