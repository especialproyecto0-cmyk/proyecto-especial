import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { EntityManager, In, Repository } from 'typeorm';
import { seal } from '../auth/secret-box.js';
import { LoginAttempts, loginKey } from '../auth/login-attempts.service.js';
import { helperPassword } from '../digitizers/coordinator-helpers.rules.js';
import { syncDigitizerPeriods } from '../digitizers/digitizer-activity.js';
import { roleLabel } from '../sensitive-log/sensitive-rules.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';
import { oneAtATimeInQuota } from '../digitizers/digitizer-quota-lock.js';
import { RemovedAccount } from './removed-account.entity.js';
import {
  type AccountCounts,
  type RemovedGroup,
  RECOVERABLE_ROLES,
  accessUntilOf,
  assignedText,
  didText,
  goneText,
  nameKey,
  rolesOf,
  splitSaved,
} from './removed-accounts.rules.js';
import { User } from './user.entity.js';
import { normText, numberedParams, wordsCondition } from '../people/person-search.js';

// «Eliminados» (punto 49, ver docs/adr/0013): eliminar una cuenta de staff la
// guarda aquí en vez de borrarla, y «Recuperar» la devuelve con su mismo
// usuario, su historial y lo que tenía asignado, con una contraseña nueva.

const fullName = (first?: string | null, last?: string | null) => [first, last].map((v) => (v ?? '').trim()).filter(Boolean).join(' ');
const PAGE_MAX = 100;

export interface RemovedView {
  id: number;
  name: string;
  role: string;
  roleLabel: string;
  username: string;
  removedAt: Date;
  removedByName: string | null;
  via: 'una' | 'todas';
  // Solo el ayudante: de qué coordinador era
  coordinatorName: string | null;
  // «42 visitas» y «3 coordinadores»
  did: string[];
  assigned: string[];
}

@Injectable()
export class RemovedAccountsService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RemovedAccount) private readonly removed: Repository<RemovedAccount>,
    @Optional() private readonly tenancy?: TenancyService,
    @Optional() private readonly loginAttempts?: LoginAttempts,
    @Optional() private readonly securityCodes?: SecurityCodeService,
  ) {}

  // ---- Eliminar: la cuenta pasa a «Eliminados» ----

  // Quién elimina (el Admin de la petición), para la lista
  private async actor(m: EntityManager): Promise<{ username: string | null; name: string | null }> {
    const username = tenantStorage.getStore()?.user?.username ?? null;
    if (!username) return { username: null, name: null };
    const rows: Array<{ firstName: string | null; lastName: string | null }> = await m.query(
      `SELECT p."firstName", p."lastName" FROM users u JOIN persons p ON p.cedula = u."personCedula" WHERE u.username = $1 LIMIT 1`,
      [username],
    );
    return { username, name: fullName(rows[0]?.firstName, rows[0]?.lastName) || username };
  }

  // Una cuenta: la guarda y la borra de users (ya no puede entrar), todo junto.
  // Al digitador se le guardan y se le quitan sus asignaciones (como siempre se
  // le quitaban); las de pedagogos y llamadores se quedan donde están.
  async archive(user: User): Promise<void> {
    if (!RECOVERABLE_ROLES.includes(user.role)) throw new BadRequestException('Esa cuenta no se guarda en Eliminados');
    await this.users.manager.transaction(async (m) => {
      const person: Array<{ firstName: string | null; lastName: string | null }> = await m.query(
        `SELECT "firstName", "lastName" FROM persons WHERE cedula = $1`,
        [user.personCedula],
      );
      let assignments: RemovedAccount['assignments'] = null;
      if (user.role === 'digitador') {
        const rows: Array<{ c: string | null; l: string | null }> = await m.query(
          `SELECT "coordinatorCedula" AS c, "leaderCedula" AS l FROM digitizer_assignments WHERE "digitizerCedula" = $1`,
          [user.personCedula],
        );
        assignments = {
          coordinators: [...new Set(rows.map((r) => r.c).filter((c): c is string => !!c))],
          leaders: [...new Set(rows.map((r) => r.l).filter((l): l is string => !!l))],
        };
        await m.query(`DELETE FROM digitizer_assignments WHERE "digitizerCedula" = $1`, [user.personCedula]);
      }
      const by = await this.actor(m);
      // Una fila vieja con el mismo usuario no debería existir; si existe, sobra
      await m.delete(RemovedAccount, { username: user.username });
      await m.insert(RemovedAccount, {
        userId: user.id,
        personCedula: user.personCedula,
        username: user.username,
        role: user.role,
        firstName: person[0]?.firstName ?? user.username,
        lastName: person[0]?.lastName ?? '',
        digitizerScope: user.digitizerScope ?? null,
        helperOf: user.helperOf ?? null,
        sessionVersion: user.sessionVersion ?? 0,
        assignments,
        removedBy: by.username,
        removedByName: by.name,
        via: 'una',
      });
      await m.delete(User, { id: user.id });
    });
  }

  // «Borrar TODAS las credenciales»: las cuentas de staff pasan a Eliminados y las
  // de líderes, coordinadores y encargados de punto se borran (vuelven con
  // «Generar credenciales»). Todo en la base, sin traer la lista: sirve igual con miles.
  async archiveAllButAdmins(): Promise<{ deleted: number; recoverable: number }> {
    return this.users.manager.transaction(async (m) => {
      const by = await this.actor(m);
      const roles = [...RECOVERABLE_ROLES];
      await m.query(`DELETE FROM removed_users WHERE username IN (SELECT username FROM users WHERE role = ANY($1))`, [roles]);
      const kept: unknown[] = await m.query(
        `INSERT INTO removed_users ("userId", "personCedula", username, role, "firstName", "lastName", "digitizerScope", "helperOf",
                                    "sessionVersion", assignments, "removedBy", "removedByName", via)
         SELECT u.id, u."personCedula", u.username, u.role, COALESCE(p."firstName", u.username), COALESCE(p."lastName", ''),
                u."digitizerScope", u."helperOf", u."sessionVersion",
                CASE WHEN u.role = 'digitador' THEN (
                  SELECT jsonb_build_object(
                    'coordinators', COALESCE(jsonb_agg(DISTINCT a."coordinatorCedula") FILTER (WHERE a."coordinatorCedula" IS NOT NULL), '[]'::jsonb),
                    'leaders', COALESCE(jsonb_agg(DISTINCT a."leaderCedula") FILTER (WHERE a."leaderCedula" IS NOT NULL), '[]'::jsonb))
                    FROM digitizer_assignments a WHERE a."digitizerCedula" = u."personCedula") END,
                $2, $3, 'todas'
           FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula"
          WHERE u.role = ANY($1)
         RETURNING id`,
        [roles, by.username, by.name],
      );
      await m.query(`DELETE FROM digitizer_assignments WHERE "digitizerCedula" IN (SELECT "personCedula" FROM users WHERE role = 'digitador')`);
      const result = await m.createQueryBuilder().delete().from(User).where('role <> :admin', { admin: 'admin' }).execute();
      return { deleted: result.affected ?? 0, recoverable: kept.length };
    });
  }

  // ---- La lista ----

  async list(group: RemovedGroup, query: Record<string, unknown> = {}): Promise<{ rows: RemovedView[]; total: number }> {
    const limit = Math.min(Math.max(Math.trunc(Number(query.limit ?? 50)) || 0, 0), PAGE_MAX);
    const offset = Math.max(Math.trunc(Number(query.offset ?? 0)) || 0, 0);
    const raw = typeof query.search === 'string' ? query.search.trim().slice(0, 80) : '';
    // Un solo rol (el filtro de la pantalla), o todos los del grupo
    const role = typeof query.role === 'string' && rolesOf(group).includes(query.role as User['role']) ? query.role : null;
    const params: unknown[] = [role ? [role] : [...rolesOf(group)]];
    let where = `role = ANY($1)`;
    // Por nombre o por usuario («maria.pedagogo»), palabra por palabra y sin tildes (ver person-search.ts)
    const search = wordsCondition(normText('"firstName"', '"lastName"', 'username'), raw, numberedParams(params));
    if (search) where += ` AND ${search}`;
    const [rows, total] = await Promise.all([
      limit > 0
        ? (this.removed.manager.query(
            `SELECT * FROM removed_users WHERE ${where} ORDER BY "removedAt" DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
            params,
          ) as Promise<RemovedAccount[]>)
        : Promise.resolve([] as RemovedAccount[]),
      this.removed.manager.query(`SELECT count(*)::int AS n FROM removed_users WHERE ${where}`, params).then((r: Array<{ n: number }>) => r[0]?.n ?? 0),
    ]);
    return { rows: await this.views(rows), total };
  }

  private async views(rows: RemovedAccount[]): Promise<RemovedView[]> {
    if (rows.length === 0) return [];
    const [counts, coordinators] = await Promise.all([this.countsFor(rows), this.coordinatorNames(rows)]);
    return rows.map((r) => {
      const c = counts.get(r.id) ?? {};
      const saved = r.role === 'digitador' ? { coordinators: r.assignments?.coordinators?.length ?? 0, leaders: r.assignments?.leaders?.length ?? 0 } : c;
      return {
        id: r.id,
        name: fullName(r.firstName, r.lastName) || r.username,
        role: r.role,
        roleLabel: roleLabel(r.role),
        username: r.username,
        removedAt: r.removedAt,
        removedByName: r.removedByName,
        via: r.via,
        coordinatorName: r.helperOf ? (coordinators.get(r.helperOf) ?? null) : null,
        did: didText(r.role, c),
        assigned: assignedText(saved),
      };
    });
  }

  private async coordinatorNames(rows: RemovedAccount[]): Promise<Map<string, string>> {
    const cedulas = [...new Set(rows.map((r) => r.helperOf).filter((c): c is string => !!c))];
    if (cedulas.length === 0) return new Map();
    const found: Array<{ cedula: string; firstName: string; lastName: string }> = await this.removed.manager.query(
      `SELECT cedula, "firstName", "lastName" FROM persons WHERE cedula = ANY($1)`,
      [cedulas],
    );
    return new Map(found.map((p) => [p.cedula, fullName(p.firstName, p.lastName)]));
  }

  // Lo que hizo cada una (y lo que tiene asignado todavía), contado en la base: una consulta por
  // tabla para toda la página. Cada rol tiene su identificación (PED-…, LLA-…), así que sumar
  // las tablas de todos los roles no mezcla nada.
  private async countsFor(rows: RemovedAccount[]): Promise<Map<number, AccountCounts>> {
    const cedulas = rows.map((r) => r.personCedula);
    const usernames = rows.map((r) => r.username);
    const userIds = rows.map((r) => r.userId);
    const q = this.removed.manager;
    const byKey = async (sql: string, list: unknown[]): Promise<Map<string, number>> => {
      const found: Array<{ k: string | number; n: number }> = await q.query(sql, [list]).catch(() => []);
      return new Map(found.map((f) => [String(f.k), Number(f.n)]));
    };
    const [visits, photos, calls, reviews, typed, notes, pedCoords, pedLeaders, afLeaders, callCoords, callLeaders] = await Promise.all([
      byKey(`SELECT "reviewedByCedula" AS k, count(*)::int AS n FROM pedagogy_notes WHERE "reviewedByCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(`SELECT "pedagogoCedula" AS k, count(*)::int AS n FROM affiliate_pedagogy_photos WHERE "pedagogoCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(`SELECT "callerCedula" AS k, count(*)::int AS n FROM call_logs WHERE "callerCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(`SELECT "reviewedByCedula" AS k, count(*)::int AS n FROM affiliate_photo_reviews WHERE "reviewedByCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(`SELECT "enteredBy" AS k, count(*)::int AS n FROM digitizer_drafts WHERE "enteredBy" = ANY($1) GROUP BY 1`, usernames),
      // Las notas que escribió: el Visor en su libreta, el Auxiliar del Visor en la de su Visor (authorUserId)
      byKey(
        `SELECT k, count(*)::int AS n FROM (
           SELECT "ownerUserId" AS k FROM notebook_notes WHERE "ownerUserId" = ANY($1::int[]) AND "authorUserId" IS NULL
           UNION ALL SELECT "authorUserId" FROM notebook_notes WHERE "authorUserId" = ANY($1::int[])) x GROUP BY 1`,
        userIds,
      ),
      byKey(`SELECT "pedagogoCedula" AS k, count(*)::int AS n FROM pedagogy_assignments WHERE "pedagogoCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(`SELECT "pedagogoCedula" AS k, count(*)::int AS n FROM pedagogy_leader_assignments WHERE "pedagogoCedula" = ANY($1) GROUP BY 1`, cedulas),
      byKey(
        `SELECT "pedagogoCedula" AS k, count(DISTINCT "leaderCedula")::int AS n FROM affiliate_pedagogy_assignments WHERE "pedagogoCedula" = ANY($1) GROUP BY 1`,
        cedulas,
      ),
      byKey(`SELECT "callerCedula" AS k, count(*)::int AS n FROM call_assignments WHERE "callerCedula" = ANY($1) AND "coordinatorCedula" IS NOT NULL GROUP BY 1`, cedulas),
      byKey(`SELECT "callerCedula" AS k, count(*)::int AS n FROM call_assignments WHERE "callerCedula" = ANY($1) AND "leaderCedula" IS NOT NULL GROUP BY 1`, cedulas),
    ]);
    const out = new Map<number, AccountCounts>();
    for (const r of rows) {
      const c = r.personCedula;
      out.set(r.id, {
        visits: visits.get(c),
        photos: photos.get(c),
        calls: calls.get(c),
        reviews: reviews.get(c),
        typed: typed.get(r.username),
        notes: notes.get(String(r.userId)),
        coordinators: (pedCoords.get(c) ?? 0) + (callCoords.get(c) ?? 0),
        leaders: (pedLeaders.get(c) ?? 0) + (afLeaders.get(c) ?? 0) + (callLeaders.get(c) ?? 0),
      });
    }
    return out;
  }

  private async findInGroup(group: RemovedGroup, idInput: unknown): Promise<RemovedAccount> {
    const id = Number(idInput);
    const found = Number.isInteger(id) && id > 0 ? await this.removed.findOneBy({ id, role: In([...rolesOf(group)]) }) : null;
    if (!found) throw new NotFoundException('Esa cuenta ya no está en Eliminados');
    return found;
  }

  // ---- «Ya existió»: al crear con el mismo nombre y rol ----

  async similar(group: RemovedGroup, query: Record<string, unknown> = {}): Promise<RemovedView[]> {
    const role = typeof query.role === 'string' ? query.role : '';
    const key = nameKey(query.firstName, query.lastName);
    if (!rolesOf(group).includes(role as User['role']) || !key) return [];
    const where: Record<string, unknown> = { role };
    if (role === 'ayudante' && typeof query.helperOf === 'string' && query.helperOf.trim()) where.helperOf = query.helperOf.trim();
    const candidates = await this.removed.find({ where, order: { removedAt: 'DESC' }, take: 200 });
    return this.views(candidates.filter((r) => nameKey(r.firstName, r.lastName) === key).slice(0, 5));
  }

  // De una carga masiva: qué nombres ya existieron con ese rol (para avisar al final)
  async existedBefore(role: string, people: Array<{ firstName: string; lastName: string }>): Promise<Set<string>> {
    if (!RECOVERABLE_ROLES.includes(role as User['role']) || people.length === 0) return new Set();
    const removed = await this.removed.find({ select: ['firstName', 'lastName'], where: { role: role as User['role'] } });
    const keys = new Set(removed.map((r) => nameKey(r.firstName, r.lastName)));
    return new Set(people.map((p) => nameKey(p.firstName, p.lastName)).filter((k) => k && keys.has(k)));
  }

  // ---- Recuperar ----

  private campaignQuota(): number {
    const id = tenantStorage.getStore()?.campaignId;
    return (id ? this.tenancy?.findCampaign(id)?.digitizerQuota : null) ?? 0;
  }

  // Qué vuelve con ella y si algo lo impide (cupo, su coordinador, su usuario)
  async preview(group: RemovedGroup, idInput: unknown) {
    const r = await this.findInGroup(group, idInput);
    const [view] = await this.views([r]);
    let back = view.assigned;
    let notBack: string[] = [];
    let blocked: string | null = null;

    if (await this.tenancy?.isUsernameActive(r.username)) blocked = `Su usuario «${r.username}» ya lo tiene otra cuenta.`;

    if (r.role === 'digitador') {
      const saved = r.assignments ?? { coordinators: [], leaders: [] };
      const [coords, leaders]: Array<Array<{ c: string }>> = await Promise.all([
        this.removed.manager.query(`SELECT "personCedula" AS c FROM coordinators WHERE "personCedula" = ANY($1)`, [saved.coordinators ?? []]),
        this.removed.manager.query(`SELECT "personCedula" AS c FROM leaders WHERE "personCedula" = ANY($1)`, [saved.leaders ?? []]),
      ]);
      const split = splitSaved(saved, { coordinators: new Set(coords.map((x) => x.c)), leaders: new Set(leaders.map((x) => x.c)) });
      back = assignedText({ coordinators: split.coordinators.length, leaders: split.leaders.length });
      notBack = goneText(split);
      const used = await this.users.count({ where: { role: 'digitador' } });
      const quota = this.campaignQuota();
      if (!blocked && used >= quota)
        blocked =
          quota === 0
            ? 'Todavía no tienes digitadores aprobados: pídelos primero para recuperarlo.'
            : `${quota === 1 ? 'Ya tienes el digitador del cupo' : `Ya tienes los ${quota} digitadores del cupo`}. Elimina uno o pide más cupo para recuperarlo.`;
    }

    // El Auxiliar del Visor vuelve con su mismo Visor (punto 60)
    if (r.role === 'visor_aux') {
      const visor: Array<{ name: string | null }> = r.helperOf
        ? await this.removed.manager.query(
            `SELECT nullif(trim(concat_ws(' ', p."firstName", p."lastName")), '') AS name
               FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula" WHERE u.role = 'viewer' AND u."personCedula" = $1`,
            [r.helperOf],
          )
        : [];
      if (visor.length === 0 && !blocked) blocked = 'Su Visor ya no está en la campaña.';
      back = visor.length ? [`Auxiliar de ${visor[0].name ?? 'su Visor'}`] : [];
    }

    if (r.role === 'ayudante') {
      const exists = r.helperOf
        ? (await this.removed.manager.query(`SELECT 1 FROM coordinators WHERE "personCedula" = $1`, [r.helperOf])).length > 0
        : false;
      if (!exists && !blocked) blocked = 'Su coordinador ya no está en la campaña.';
      back = exists && view.coordinatorName ? [`Ayudante de ${view.coordinatorName}`] : [];
    }

    // Recuperar un Visor le da contraseña nueva: pide el código, como restablecérsela (sus notas son privadas)
    return { ...view, back, notBack, blocked, needsCode: r.role === 'viewer' };
  }

  // Le devuelve la cuenta: mismo id, usuario e identificación (su historial), sus
  // asignaciones y una contraseña nueva, que se muestra esta sola vez.
  async recover(group: RemovedGroup, idInput: unknown, input: { accessUntil?: unknown; specialCode?: unknown } = {}, now = new Date()) {
    const accessUntil = accessUntilOf(input?.accessUntil, now);
    const account = await this.findInGroup(group, idInput);
    // El Visor, con el código de seguridad (por validar n.º 1 de la fase 4; ver CODE_TO_RESET en users.service.ts)
    if (account.role === 'viewer') {
      if (!this.securityCodes) throw new BadRequestException('Falta el código de seguridad');
      await this.securityCodes.assert(input?.specialCode);
    }
    // El digitador usa cupo: revisarlo y recuperarlo, de a uno por campaña (ver digitizer-quota-lock.ts)
    if (account.role === 'digitador') {
      const campaignId = tenantStorage.getStore()?.campaignId ?? 0;
      return oneAtATimeInQuota(this.users.manager?.connection, campaignId, () => this.recoverNow(group, idInput, accessUntil, now));
    }
    return this.recoverNow(group, idInput, accessUntil, now);
  }

  private async recoverNow(group: RemovedGroup, idInput: unknown, accessUntil: Date | null, now: Date) {
    const pre = await this.preview(group, idInput);
    if (pre.blocked) throw new BadRequestException(pre.blocked);
    const r = await this.findInGroup(group, idInput);
    const password = helperPassword();
    const passwordHash = await bcrypt.hash(password, 10);

    await this.users.manager.transaction(async (m) => {
      // Su persona sigue ahí (lo que hizo va amarrado a ella); si no, se vuelve a crear con su nombre
      await m.query(`INSERT INTO persons (cedula, "firstName", "lastName") VALUES ($1, $2, $3) ON CONFLICT (cedula) DO NOTHING`, [
        r.personCedula,
        r.firstName,
        r.lastName,
      ]);
      const idFree = (await m.query(`SELECT 1 FROM users WHERE id = $1`, [r.userId])).length === 0;
      const cols = ['"personCedula"', 'username', '"passwordHash"', 'role', '"sessionVersion"', '"accessUntil"', '"digitizerScope"', '"helperOf"', '"helperSecret"'];
      const values: unknown[] = [
        r.personCedula,
        r.username,
        passwordHash,
        r.role,
        (r.sessionVersion ?? 0) + 1,
        accessUntil,
        r.digitizerScope,
        r.helperOf,
        r.role === 'ayudante' || r.role === 'visor_aux' ? seal(password) : null,
      ];
      if (idFree) {
        cols.unshift('id');
        values.unshift(r.userId);
      }
      await m.query(`INSERT INTO users (${cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
      const gone = await m.delete(RemovedAccount, { id: r.id });
      if (!gone.affected) throw new ConflictException('Esa cuenta ya se recuperó');

      if (r.role === 'digitador' && r.assignments) {
        await m.query(
          `INSERT INTO digitizer_assignments ("digitizerCedula", "coordinatorCedula", "leaderCedula")
           SELECT $1, c."personCedula", NULL FROM coordinators c WHERE c."personCedula" = ANY($2)
           ON CONFLICT DO NOTHING`,
          [r.personCedula, r.assignments.coordinators ?? []],
        );
        await m.query(
          `INSERT INTO digitizer_assignments ("digitizerCedula", "coordinatorCedula", "leaderCedula")
           SELECT $1, NULL, l."personCedula" FROM leaders l WHERE l."personCedula" = ANY($2)
           ON CONFLICT DO NOTHING`,
          [r.personCedula, r.assignments.leaders ?? []],
        );
      }
    });

    if (r.role === 'digitador') await syncDigitizerPeriods(this.users, now);
    await this.loginAttempts?.clear([loginKey(r.username)]);

    return {
      personCedula: r.personCedula,
      name: pre.name,
      role: r.role,
      roleLabel: pre.roleLabel,
      username: r.username,
      password,
      accessUntil,
      back: pre.back,
      notBack: pre.notBack,
      did: pre.did,
    };
  }
}
