import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NEXT_SESSION, updateAccount } from '../users/account-writes.js';
import * as bcrypt from 'bcrypt';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LoginAttempts, loginKey } from '../auth/login-attempts.service.js';
import { seal, unseal } from '../auth/secret-box.js';
import { colombiaDayStart } from './digitizer-rules.js';
import { cleanHelperName, helperPassword, helperPersonName, helperShortName, helperUsernameBase } from './coordinator-helpers.rules.js';
import { RemovedAccountsService } from '../users/removed-accounts.service.js';

const HELPER_GONE = 'Ese ayudante ya no está';

// Los Ayudantes de un coordinador: cuentas que digitan para él, como él (solo
// sus líderes, con su plazo para digitar, y lo revisa su verificador). Lo que
// digitan queda a nombre del coordinador, con quién lo digitó (ver
// CoordinatorDigitService.typist).
//
// - Los crea, suspende, les cambia la contraseña y los quita el Admin, en
//   Cargas › Digitadores › Coordinadores. El coordinador no los pide ni los
//   crea desde la app: si no tiene, no ve nada de esto.
// - El coordinador ve el usuario y la contraseña de cada uno («Tus ayudantes
//   para digitar»), para pasárselos; el Admin también. Por eso la contraseña
//   se guarda además cifrada con la llave del servidor (helperSecret; ver
//   secret-box.ts): en la base no se puede leer. Un ayudante puede menos que su
//   coordinador, así que verla no le da a nadie más de lo que ya tiene.
// - Quitarlo le cierra la sesión al instante; lo que digitó se queda.

const ROLE = 'ayudante';
const ID_PREFIX = 'AYU';
const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');

export interface HelperView {
  id: number;
  name: string;
  username: string;
  // null si no se puede leer (la llave del servidor cambió): con «Nueva contraseña» se arregla
  password: string | null;
  suspended: boolean;
  lastSeenAt: Date | null;
  // Lo que ha digitado: hoy y en total
  today: number;
  total: number;
}

@Injectable()
export class CoordinatorHelpersService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator) private readonly coordinatorsRepository: Repository<Coordinator>,
    private readonly tenancy: TenancyService,
    @Optional() private readonly loginAttempts?: LoginAttempts,
    // Quitar un ayudante lo deja en «Eliminados», para recuperarlo (punto 49, ver docs/adr/0013)
    @Optional() private readonly removed?: RemovedAccountsService,
  ) {}

  private async coordinatorOf(cedulaInput: unknown) {
    const cedula = typeof cedulaInput === 'string' ? cedulaInput.trim() : '';
    const coordinator = cedula ? await this.coordinatorsRepository.findOne({ where: { personCedula: cedula }, relations: ['person'] }) : null;
    if (!coordinator) throw new NotFoundException('Ese coordinador no está en la campaña');
    return coordinator;
  }

  private async helperOrFail(idInput: unknown) {
    const id = Number(idInput);
    const user = Number.isInteger(id) && id > 0 ? await this.usersRepository.findOne({ where: { id, role: ROLE }, relations: ['person'] }) : null;
    if (!user) throw new NotFoundException(HELPER_GONE);
    return user;
  }

  // Los ayudantes de un coordinador, con su usuario y su contraseña y lo que llevan
  private async helpersOf(coordinatorCedula: string, now = new Date()): Promise<HelperView[]> {
    const users = await this.usersRepository.find({ where: { role: ROLE, helperOf: coordinatorCedula }, relations: ['person'], order: { id: 'ASC' } });
    if (users.length === 0) return [];
    const counts: Array<{ username: string; today: number; total: number }> = await this.usersRepository.query(
      `SELECT d."enteredBy" AS username, (count(*) FILTER (WHERE d."createdAt" >= $2))::int AS today, count(*)::int AS total
         FROM digitizer_drafts d
        WHERE d."enteredBy" = ANY($1)
        GROUP BY 1`,
      [users.map((u) => u.username), colombiaDayStart(now)],
    );
    const byUser = new Map(counts.map((c) => [c.username, c]));
    return users.map((u) => ({
      id: u.id,
      name: fullName(u.person?.firstName, u.person?.lastName) || u.username,
      username: u.username,
      password: unseal(u.helperSecret),
      suspended: !!u.suspendedAt,
      lastSeenAt: u.lastSeenAt ?? null,
      today: byUser.get(u.username)?.today ?? 0,
      total: byUser.get(u.username)?.total ?? 0,
    }));
  }

  // ---- El Admin ----

  async listFor(coordinatorInput: unknown) {
    const c = await this.coordinatorOf(coordinatorInput);
    return {
      coordinator: { cedula: c.personCedula, name: fullName(c.person?.firstName, c.person?.lastName) || c.personCedula },
      helpers: await this.helpersOf(c.personCedula),
    };
  }

  // Un ayudante nuevo: su persona (sin cédula real, como el staff), su usuario
  // «carlos.ruiz.ay1» y su contraseña (también cifrada, para verla después)
  async create(input: { coordinator?: unknown; name?: unknown }) {
    const c = await this.coordinatorOf(input?.coordinator);
    const name = cleanHelperName(input?.name);
    if (typeof name !== 'string') throw new BadRequestException(name.error);
    const current = await this.usersRepository.count({ where: { role: ROLE, helperOf: c.personCedula } });
    const person = helperPersonName(name, current + 1, c.person ?? {});

    let personCedula = syntheticId();
    while (await this.peopleRepository.findOneBy({ cedula: personCedula })) personCedula = syntheticId();
    await this.peopleRepository.save(this.peopleRepository.create({ cedula: personCedula, firstName: person.firstName, lastName: person.lastName }));

    const base = helperUsernameBase(c.person ?? {});
    let number = current + 1;
    let username = `${base}.ay${number}`;
    while ((await this.usersRepository.findOneBy({ username })) || (await this.tenancy.isUsernameTakenElsewhere(username))) {
      number++;
      username = `${base}.ay${number}`;
    }
    const password = helperPassword();
    await this.usersRepository.save(
      this.usersRepository.create({
        personCedula,
        username,
        passwordHash: await bcrypt.hash(password, 10),
        role: ROLE,
        helperOf: c.personCedula,
        helperSecret: seal(password),
      }),
    );
    return this.listFor(c.personCedula);
  }

  // Contraseña nueva: la de antes deja de servir y su sesión abierta se cierra
  async newPassword(idInput: unknown) {
    const user = await this.helperOrFail(idInput);
    const password = helperPassword();
    // Si otra persona lo quitó mientras tanto, no vuelve a existir (hallazgo n.º 95)
    const change = { passwordHash: await bcrypt.hash(password, 10), helperSecret: seal(password), sessionVersion: NEXT_SESSION };
    await updateAccount(this.usersRepository, user.id, change, HELPER_GONE);
    await this.loginAttempts?.clear([loginKey(user.username)]);
    return this.listFor(user.helperOf);
  }

  // Suspender (sale en su siguiente clic; nada suyo se borra) o reactivar
  async setSuspended(idInput: unknown, suspend: boolean) {
    const user = await this.helperOrFail(idInput);
    if (suspend && !user.suspendedAt) {
      await updateAccount(this.usersRepository, user.id, { suspendedAt: new Date(), sessionVersion: NEXT_SESSION }, HELPER_GONE);
    } else if (!suspend) {
      await updateAccount(this.usersRepository, user.id, { suspendedAt: null }, HELPER_GONE);
    }
    return this.listFor(user.helperOf);
  }

  // Quitarlo: se le cierra la sesión (su cuenta ya no existe) y lo que digitó se
  // queda. La cuenta queda en «Eliminados» (Cargas › Digitadores) con su persona,
  // para recuperarla con su mismo usuario.
  async remove(idInput: unknown) {
    const user = await this.helperOrFail(idInput);
    const coordinator = user.helperOf;
    if (this.removed) {
      await this.removed.archive(user);
    } else {
      await this.usersRepository.remove(user);
      if (user.personCedula.startsWith(`${ID_PREFIX}-`)) await this.peopleRepository.delete({ cedula: user.personCedula });
    }
    return this.listFor(coordinator);
  }

  // ---- El coordinador: «Tus ayudantes para digitar» ----

  // Los que tiene, con su usuario y su contraseña, y cómo va cada uno: por verificar, por
  // corregir (y desde cuándo), lo que no entró (si el admin se lo deja ver) y lo que entró.
  // Después, los que el admin ya quitó y dejaron algo en su lista (gone), sin usuario.
  async mine(me: { personCedula: string }) {
    const [helpers, coordinator, rows] = await Promise.all([
      this.helpersOf(me.personCedula),
      this.coordinatorsRepository.findOne({ where: { personCedula: me.personCedula } }),
      this.usersRepository.query(
        `SELECT d."enteredBy" AS username, (array_agg(s."enteredByName" ORDER BY s.id DESC))[1] AS "sheetName",
                count(*)::int AS total,
                (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'pending'))::int AS "toVerify",
                (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'returned'))::int AS returned,
                min(d."returnedAt") FILTER (WHERE d.pending AND d."verifyStatus" = 'returned') AS "oldestReturnedAt",
                (count(*) FILTER (WHERE d.result = 'rejected' OR (NOT d.pending AND d.result IS NULL) OR d.result IN ('cross', 'error', 'left-out')))::int AS "notIn",
                (count(*) FILTER (WHERE d.result IN ('new', 'existing')))::int AS "inBase",
                max(d."createdAt") AS "lastAt"
           FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
          WHERE s."fromCoordinator" = $1 AND s."enteredByName" ~* '\\mAYUDANTE\\M'
          GROUP BY 1`,
        [me.personCedula],
      ) as Promise<Array<TeamRow>>,
    ]);
    const showNotIn = !!coordinator?.showRejected;
    const stats = (r: TeamRow | undefined) => ({
      toVerify: r?.toVerify ?? 0,
      returned: r?.returned ?? 0,
      oldestReturnedAt: r?.oldestReturnedAt ?? null,
      notIn: showNotIn ? (r?.notIn ?? 0) : null,
      inBase: r?.inBase ?? 0,
    });
    const byUser = new Map(rows.map((r) => [r.username, r]));
    const current = new Set(helpers.map((h) => h.username));
    const gone = rows
      .filter((r) => !current.has(r.username))
      .map((r) => ({
        id: null,
        name: helperShortName(r.sheetName ?? r.username),
        username: r.username,
        password: null,
        suspended: false,
        lastSeenAt: null,
        today: 0,
        total: r.total,
        lastAt: r.lastAt,
        gone: true,
        ...stats(r),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return [...helpers.map((h) => ({ ...h, gone: false, lastAt: byUser.get(h.username)?.lastAt ?? null, ...stats(byUser.get(h.username)) })), ...gone];
  }
}

interface TeamRow {
  username: string;
  sheetName: string | null;
  total: number;
  toVerify: number;
  returned: number;
  oldestReturnedAt: Date | null;
  notIn: number;
  inBase: number;
  lastAt: Date | null;
}

// Un id que nunca choca con una cédula real (que es solo dígitos), como el del staff
const syntheticId = () => `${ID_PREFIX}-${Math.floor(10_000_000 + Math.random() * 90_000_000)}`;
