import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { NEXT_SESSION, updateAccount } from '../users/account-writes.js';
import * as bcrypt from 'bcrypt';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LoginAttempts, loginKey } from '../auth/login-attempts.service.js';
import { seal, unseal } from '../auth/secret-box.js';
import { RemovedAccountsService } from '../users/removed-accounts.service.js';
import { cleanHelperName, helperPassword } from '../digitizers/coordinator-helpers.rules.js';
import { auxPersonName, auxUsernameBase } from './visor-aux.rules.js';

const AUX_GONE = 'Ese auxiliar ya no está';

// Los Auxiliares del Visor (docs/contexto.md, punto 60; ADR 0014): cuentas que le ayudan a UN
// Visor con su libreta (ver notebook-actor.ts). Como los ayudantes del coordinador:
// - Los crea, suspende, les cambia la contraseña y los quita el Admin, en Credenciales ›
//   Auxiliares del Visor. El Visor no los crea: ve el usuario y la contraseña de los suyos en su
//   libreta, para pasárselos. Por eso la contraseña se guarda además cifrada con la llave del
//   servidor (helperSecret; ver secret-box.ts). Un auxiliar puede menos que su Visor.
// - Quitarlo le cierra la sesión al instante; lo que hizo se queda en la libreta del Visor, con
//   su nombre. La cuenta queda en «Eliminados» para recuperarla.

const ROLE = 'visor_aux';
const ID_PREFIX = 'AUX';
const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
const syntheticId = () => `${ID_PREFIX}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

export interface AuxView {
  id: number;
  name: string;
  username: string;
  // null si no se puede leer (la llave del servidor cambió): con «Cambiar contraseña» se arregla
  password: string | null;
  suspended: boolean;
  lastSeenAt: Date | null;
  // Lo que ha hecho en la libreta
  notes: number;
  meetings: number;
  contacts: number;
}

export interface VisorWithAux {
  id: number;
  personCedula: string;
  name: string;
  username: string;
  suspended: boolean;
  auxiliaries: AuxView[];
}

@Injectable()
export class VisorAuxService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    private readonly tenancy: TenancyService,
    @Optional() private readonly loginAttempts?: LoginAttempts,
    @Optional() private readonly removed?: RemovedAccountsService,
  ) {}

  private async visorOrFail(input: unknown): Promise<User> {
    const id = Number(input);
    const visor = Number.isInteger(id) && id > 0 ? await this.usersRepository.findOne({ where: { id, role: 'viewer' }, relations: ['person'] }) : null;
    if (!visor) throw new NotFoundException('Ese Visor ya no está en la campaña');
    return visor;
  }

  private async auxOrFail(input: unknown): Promise<User> {
    const id = Number(input);
    const user = Number.isInteger(id) && id > 0 ? await this.usersRepository.findOne({ where: { id, role: ROLE }, relations: ['person'] }) : null;
    if (!user) throw new NotFoundException(AUX_GONE);
    return user;
  }

  // Los auxiliares de varios Visores (por la cédula de su persona), con lo que han hecho
  private async auxiliariesOf(visors: User[]): Promise<Map<string, AuxView[]>> {
    const out = new Map<string, AuxView[]>(visors.map((v) => [v.personCedula, []]));
    if (visors.length === 0) return out;
    const users = await this.usersRepository.find({
      where: { role: ROLE, helperOf: In(visors.map((v) => v.personCedula)) },
      relations: ['person'],
      order: { id: 'ASC' },
    });
    if (users.length === 0) return out;
    const ids = users.map((u) => u.id);
    const counts: Array<{ id: number; notes: number; meetings: number; contacts: number }> = await this.usersRepository.query(
      `SELECT u.id,
              (SELECT count(*)::int FROM notebook_notes n WHERE n."authorUserId" = u.id) AS notes,
              (SELECT count(*)::int FROM meetings m WHERE m."authorUserId" = u.id) AS meetings,
              (SELECT count(*)::int FROM notebook_contacts k WHERE k."authorUserId" = u.id) AS contacts
         FROM unnest($1::int[]) AS u(id)`,
      [ids],
    );
    const byId = new Map(counts.map((c) => [c.id, c]));
    for (const u of users) {
      const c = byId.get(u.id);
      out.get(u.helperOf ?? '')?.push({
        id: u.id,
        name: fullName(u.person?.firstName, u.person?.lastName) || u.username,
        username: u.username,
        password: unseal(u.helperSecret),
        suspended: !!u.suspendedAt,
        lastSeenAt: u.lastSeenAt ?? null,
        notes: c?.notes ?? 0,
        meetings: c?.meetings ?? 0,
        contacts: c?.contacts ?? 0,
      });
    }
    return out;
  }

  // ---- El Admin (Credenciales › Auxiliares del Visor) ----

  // Cada Visor con sus auxiliares
  async list(): Promise<{ visors: VisorWithAux[] }> {
    const visors = await this.usersRepository.find({ where: { role: 'viewer' }, relations: ['person'], order: { id: 'ASC' } });
    const aux = await this.auxiliariesOf(visors);
    return {
      visors: visors.map((v) => ({
        id: v.id,
        personCedula: v.personCedula,
        name: fullName(v.person?.firstName, v.person?.lastName) || v.username,
        username: v.username,
        suspended: !!v.suspendedAt,
        auxiliaries: aux.get(v.personCedula) ?? [],
      })),
    };
  }

  // Uno nuevo para un Visor: su persona (sin cédula real, como el staff), su usuario
  // «carlos.perez.aux1» y su contraseña (también cifrada, para verla después)
  async create(input: { visor?: unknown; name?: unknown }) {
    const visor = await this.visorOrFail(input?.visor);
    const name = cleanHelperName(input?.name);
    if (typeof name !== 'string') throw new BadRequestException(name.error);
    const current = await this.usersRepository.count({ where: { role: ROLE, helperOf: visor.personCedula } });
    const person = auxPersonName(name, current + 1, visor.person ?? {});

    let personCedula = syntheticId();
    while (await this.peopleRepository.findOneBy({ cedula: personCedula })) personCedula = syntheticId();
    await this.peopleRepository.save(this.peopleRepository.create({ cedula: personCedula, firstName: person.firstName, lastName: person.lastName }));

    const base = auxUsernameBase({ username: visor.username, firstName: visor.person?.firstName, lastName: visor.person?.lastName });
    let number = current + 1;
    let username = `${base}.aux${number}`;
    while ((await this.usersRepository.findOneBy({ username })) || (await this.tenancy.isUsernameTakenElsewhere(username))) {
      number++;
      username = `${base}.aux${number}`;
    }
    const password = helperPassword();
    await this.usersRepository.save(
      this.usersRepository.create({
        personCedula,
        username,
        passwordHash: await bcrypt.hash(password, 10),
        role: ROLE,
        helperOf: visor.personCedula,
        helperSecret: seal(password),
      }),
    );
    return { ...(await this.list()), created: { name: fullName(person.firstName, person.lastName), username } };
  }

  // Contraseña nueva: la de antes deja de servir y su sesión abierta se cierra
  async newPassword(idInput: unknown) {
    const user = await this.auxOrFail(idInput);
    const password = helperPassword();
    // Si otra persona lo quitó mientras tanto, no vuelve a existir (hallazgo n.º 95)
    const change = { passwordHash: await bcrypt.hash(password, 10), helperSecret: seal(password), sessionVersion: NEXT_SESSION };
    await updateAccount(this.usersRepository, user.id, change, AUX_GONE);
    await this.loginAttempts?.clear([loginKey(user.username)]);
    return this.list();
  }

  // Suspender (sale en su siguiente clic; nada suyo se borra) o reactivar
  async setSuspended(idInput: unknown, suspend: boolean) {
    const user = await this.auxOrFail(idInput);
    if (suspend && !user.suspendedAt) {
      await updateAccount(this.usersRepository, user.id, { suspendedAt: new Date(), sessionVersion: NEXT_SESSION }, AUX_GONE);
    } else if (!suspend) {
      await updateAccount(this.usersRepository, user.id, { suspendedAt: null }, AUX_GONE);
    }
    return this.list();
  }

  // Quitarlo: se le cierra la sesión (su cuenta ya no existe) y lo que hizo se queda en la libreta.
  // La cuenta queda en «Eliminados» con su persona, para recuperarla con su mismo usuario.
  async remove(idInput: unknown) {
    const user = await this.auxOrFail(idInput);
    if (this.removed) {
      await this.removed.archive(user);
    } else {
      await this.usersRepository.remove(user);
      if (user.personCedula.startsWith(`${ID_PREFIX}-`)) await this.peopleRepository.delete({ cedula: user.personCedula });
    }
    return this.list();
  }

  // Para el Historial: el nombre de la cuenta antes de cambiarla o quitarla
  async nameOf(idInput: unknown): Promise<string | null> {
    const id = Number(idInput);
    if (!Number.isInteger(id) || id <= 0) return null;
    const user = await this.usersRepository.findOne({ where: { id, role: ROLE }, relations: ['person'] });
    return user ? fullName(user.person?.firstName, user.person?.lastName) || user.username : null;
  }

  // ---- El Visor: «Tus auxiliares», en su libreta ----

  async teamOf(visorUserId: number): Promise<{ auxiliaries: AuxView[] }> {
    const visor = await this.visorOrFail(visorUserId);
    return { auxiliaries: (await this.auxiliariesOf([visor])).get(visor.personCedula) ?? [] };
  }
}
