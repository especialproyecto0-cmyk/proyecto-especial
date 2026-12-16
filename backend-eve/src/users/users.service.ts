import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, IsNull, Not } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { hashMany } from '../auth/password-hash.js';
import { cleanCedulas } from '../shared/id-list.js';
import { User, UserRole, PublicUser, publicUser } from './user.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LEGACY_SECURITY_CODE } from '../tenancy/campaign.entity.js';
import { LoginAttempts, loginKey } from '../auth/login-attempts.service.js';
import { recordActivity } from '../digitizers/coordinator-activity.js';
import { recordLoginDay, syncDigitizerPeriods } from '../digitizers/digitizer-activity.js';
import { ROWS_PER_INSERT } from '../shared/in-parts.js';
import { seal } from '../auth/secret-box.js';
import { NEXT_SESSION, accountUpdated, updateAccount, updateAccounts } from './account-writes.js';
import { RemovedAccountsService } from './removed-accounts.service.js';
import { isRecoverable, nameKey } from './removed-accounts.rules.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';
import { randomInt } from 'node:crypto';

// Contraseña nueva: 8 letras y números sin los que se confunden (0/O, 1/l/I), con el
// generador seguro (randomInt de node:crypto). Ver UsersService.generateRandomPassword.
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function generatePassword(length = 8): string {
  let password = '';
  for (let i = 0; i < length; i++) password += PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)];
  return password;
}

// Plazo de acceso mínimo (ver setAccessUntil). Un minuto de gracia por la
// diferencia de reloj entre el celular del Admin y el servidor.
const MIN_ACCESS_MS = 59 * 60 * 1000;

interface GenerateCredentialsInput {
  personCedula: string;
  role: UserRole;
}

// Para las 5 cuentas de "staff" (sin cédula real, ver createStaffAccount): el
// username lleva el rol en vez del apellido — "jorge.pafiliados" en vez de
// "jorge.perez" — para que se note a simple vista qué rol es cada cuenta,
// sobre todo porque esa misma persona puede tener OTRO login aparte como
// Líder/Coordinador con su cédula real.
const STAFF_ROLE_USERNAME_TAG: Partial<Record<UserRole, string>> = {
  reviewer: 'revisor',
  pedagogo: 'plideres',
  pedagogo_afiliados: 'pafiliados',
  supervisor: 'supervisor',
  viewer: 'visor',
  llamador: 'llamador',
  digitador: 'digitador',
};

// Prefijo del id sintético de cada cuenta de staff que se puede cargar en
// masa (ver createStaffAccount y bulkCreateStaffAccounts).
const STAFF_ID_PREFIX: Partial<Record<UserRole, string>> = {
  reviewer: 'REV',
  pedagogo: 'PED',
  pedagogo_afiliados: 'PEDA',
  supervisor: 'SUP',
  viewer: 'VIS',
  llamador: 'LLA',
};

// Un Digitador solo se crea desde Digitadores, dentro del cupo
// (ver DigitizersService) — nunca por Credenciales ni por la API de usuarios.
const DIGITIZER_ONLY_FROM_TEAM = 'Los digitadores se crean en Digitadores';
// «Generar credenciales» (Credenciales) es para la gente de campo: las demás cuentas se crean en su pantalla, y las de
// Admin solo las crea el Super Admin (hallazgo n.º 29)
export const FIELD_ACCOUNT_ROLES: readonly UserRole[] = ['coordinator', 'leader'];
export const ONLY_FIELD_ACCOUNTS = 'Aquí solo se generan cuentas de Coordinador y de Líder.';
export const NOT_A_COORDINATOR = 'No es coordinador de esta campaña.';
export const NOT_A_LEADER = 'No es líder de esta campaña.';
// Las cuentas de Admin no se eliminan desde la campaña (la pantalla tampoco lo ofrece): un Admin no puede quitarle la
// cuenta a otro y volver a crearla con una clave que él sepa (hallazgo n.º 28)
export const ADMIN_NOT_REMOVABLE = 'Las cuentas de Admin no se eliminan desde la campaña.';
export const DIGITIZER_REMOVED_ELSEWHERE = 'A un digitador se le quita el acceso en Cargas › Digitadores, con el código de seguridad.';

// Cuentas por pedido al generar, restablecer o crear de a varias (punto 58): la pantalla las
// manda de a partes y muestra el avance. Así ningún pedido tarda minutos, ni se pierden las
// contraseñas de miles si se corta la señal a mitad.
export const BULK_ACCOUNTS_MAX = 500;
function assertBulkSize(list: unknown): void {
  if (Array.isArray(list) && list.length > BULK_ACCOUNTS_MAX)
    throw new BadRequestException(
      `Son muchas de una vez (hasta ${BULK_ACCOUNTS_MAX}). Recarga la página: la versión nueva las manda de a partes.`,
    );
}
// Dos que generan cuentas a la vez (en esta campaña o en otra) pueden elegir el mismo usuario, o la misma persona: la
// base no deja guardar el segundo (23505). Antes eso era un error para quien generaba; ahora se cifra primero, se elige
// el usuario justo antes de guardar y, si choca, se vuelve a elegir (observación de la revisión del 29 nov 2026).
const SAVE_ROUNDS = 3;
const isDuplicate = (err: unknown) => {
  const e = err as { code?: unknown; driverError?: { code?: unknown } } | null;
  return (e?.code ?? e?.driverError?.code) === '23505';
};
export const ACCOUNTS_AT_THE_SAME_TIME = 'Otra persona estaba creando cuentas al mismo tiempo y no se pudieron guardar. Vuelve a intentarlo.';
async function untilSaved<T>(save: () => Promise<T>): Promise<T> {
  for (let round = 1; ; round++) {
    try {
      return await save();
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      if (round >= SAVE_ROUNDS) throw new ConflictException(ACCOUNTS_AT_THE_SAME_TIME);
    }
  }
}
// Lo mismo un Ayudante de coordinador (ver CoordinatorHelpersService)
const HELPER_ONLY_FROM_COORDINATORS = 'Los ayudantes se crean en Digitadores › Coordinadores';
// Y un Auxiliar del Visor (ver notebook/visor-aux.service.ts)
const AUX_ONLY_FROM_VISORS = 'Los auxiliares del Visor se crean en Credenciales › Auxiliares del Visor';

// Darle contraseña nueva pide el código de seguridad: al Admin (es quien maneja la campaña) y al Visor, porque con
// su contraseña se leen sus notas, que son privadas (el Admin solo las abre con el código, ver notebook-admin). Antes
// el Visor no lo pedía: el Admin le cambiaba la contraseña, entraba como él y leía sus notas (por validar n.º 1 de la
// fase 4). En bloque no entran: se restablecen de a una.
export const CODE_TO_RESET: ReadonlyArray<UserRole> = ['admin', 'viewer'];
export const resetNeedsCode = (role: string) => (CODE_TO_RESET as readonly string[]).includes(role);

const NO_ACCOUNT = 'Esta persona no tiene credenciales';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    // Los nombres de usuario son únicos entre TODAS las campañas (el login
    // encuentra la campaña por el usuario) — ver TenancyService.
    @Optional() private readonly tenancy?: TenancyService,
    // Quién está en pausa por intentos fallidos al entrar (ver LoginAttempts)
    @Optional() private readonly loginAttempts?: LoginAttempts,
    // Las cuentas de staff eliminadas, para recuperarlas (punto 49, ver docs/adr/0013)
    @Optional() private readonly removed?: RemovedAccountsService,
    // Un solo contador de intentos del código de seguridad (hallazgo n.º 15)
    @Optional() private readonly securityCodes?: SecurityCodeService,
    // Para «Generar credenciales»: que sea coordinador o líder de verdad (hallazgo n.º 29)
    @Optional() @InjectRepository(Coordinator) private readonly coordinatorsRepository?: Repository<Coordinator>,
    @Optional() @InjectRepository(Leader) private readonly leadersRepository?: Repository<Leader>,
  ) {}

  // loginPausedUntil: en pausa por intentos fallidos al entrar, hasta esa hora
  // (Credenciales lo muestra con «Desbloquear»)
  async findAll(): Promise<Array<PublicUser & { loginPausedUntil: Date | null }>> {
    const [users, paused] = await Promise.all([
      this.usersRepository.find({ relations: ['person'] }),
      this.loginAttempts?.paused() ?? new Map<string, Date>(),
    ]);
    return users.map((u) => ({ ...publicUser(u), loginPausedUntil: paused.get(loginKey(u.username)) ?? null }));
  }

  // Desbloquear (Credenciales): quita la pausa por intentos fallidos y la
  // cuenta vuelve a cero. Solo a los de esta campaña (se buscan aquí).
  async unlockLogin(cedulasInput: unknown) {
    const cedulas = cleanCedulas(cedulasInput);
    if (cedulas.length === 0) throw new BadRequestException('Marca a quién vas a desbloquear');
    const users = await this.usersRepository.find({ where: { personCedula: In(cedulas) }, select: ['id', 'username'] });
    return { unlocked: await this.clearLoginAttempts(users) };
  }

  // Con contraseña nueva puede entrar de una vez, aunque estuviera en pausa
  private async clearLoginAttempts(users: Array<Pick<User, 'username'>>): Promise<number> {
    if (!this.loginAttempts || users.length === 0) return 0;
    return this.loginAttempts.clear(users.map((u) => loginKey(u.username)));
  }

  findByUsername(username: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { username },
      relations: ['person'],
    });
  }

  // Comprobación liviana (sin traer la relación con Person) — se usa en CADA
  // petición autenticada (ver jwt.strategy.ts) para saber si a alguien le
  // quitaron el acceso, lo suspendieron o le cambiaron la contraseña, así que
  // debe ser lo más rápida posible. null = ya no tiene cuenta.
  // helperOf: el coordinador de un Ayudante (ver CoordinatorHelpersService)
  sessionState(username: string): Promise<Pick<User, 'id' | 'role' | 'suspendedAt' | 'sessionVersion' | 'accessUntil' | 'helperOf' | 'transportPointId'> | null> {
    return this.usersRepository.findOne({ where: { username }, select: ['id', 'role', 'suspendedAt', 'sessionVersion', 'accessUntil', 'helperOf', 'transportPointId'] });
  }

  private normalizeUsernamePart(raw: string): string {
    return raw
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '') // quita espacios internos (ej. "de la Rosa" -> "delarosa")
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''); // quita tildes (José -> jose)
  }

  // Base del username a partir del nombre: "juan.perez" — el sufijo numérico
  // que lo hace único (si ya existe) lo resuelve cada llamador a su manera.
  private usernameBase(firstName: string, lastName: string): string {
    return this.normalizeUsernamePart(`${firstName}.${lastName}`);
  }

  // Para las 4 cuentas de staff (ver STAFF_ROLE_USERNAME_TAG): "jorge.pafiliados".
  private staffUsernameBase(firstName: string, role: UserRole): string {
    const tag = STAFF_ROLE_USERNAME_TAG[role] ?? role;
    return this.normalizeUsernamePart(`${firstName}.${tag}`);
  }

  // "juan.perez", "juan.perez2" si ya existe, etc. — contra la base de datos.
  private async generateUniqueUsername(base: string): Promise<string> {
    let candidate = base;
    let suffix = 1;

    while ((await this.usersRepository.findOneBy({ username: candidate })) || (await this.tenancy?.isUsernameTakenElsewhere(candidate))) {
      suffix++;
      candidate = `${base}${suffix}`;
    }

    return candidate;
  }

  // Los usuarios ocupados ahora mismo: los de esta campaña y los de las demás
  private async takenUsernames(): Promise<Set<string>> {
    const [mine, elsewhere] = await Promise.all([
      this.usersRepository.find({ select: ['username'] }),
      this.tenancy?.usernamesTakenElsewhere() ?? new Set<string>(),
    ]);
    return new Set([...mine.map((u) => u.username), ...elsewhere]);
  }

  // Misma idea, pero resuelta en memoria contra un Set — para
  // bulkGenerateCredentials, donde consultar la base de datos un par de veces
  // POR CANDIDATO (con cientos de ellos) era la causa real de la demora.
  // `taken` se va actualizando según se asignan usernames, para que dos
  // candidatos del mismo lote con nombres iguales tampoco choquen entre sí.
  private pickUniqueUsername(base: string, taken: Set<string>): string {
    let candidate = base;
    let suffix = 1;

    while (taken.has(candidate)) {
      suffix++;
      candidate = `${base}${suffix}`;
    }

    return candidate;
  }

  // Genera una contraseña aleatoria simple pero segura: 8 caracteres, letras y números
  // Con el generador seguro de node:crypto (randomInt), como helperPassword: Math.random()
  // no es para claves (hallazgo n.º 16 de docs/seguridad/hallazgos.md)
  private generateRandomPassword(): string {
    return generatePassword();
  }

  // Genera y crea credenciales automáticas para UNA persona
  async generateCredentials(personCedula: string, role: UserRole) {
    // Los digitadores sí pasan por aquí (los crea DigitizersService); los ayudantes, no
    if (role === 'ayudante') throw new BadRequestException(HELPER_ONLY_FROM_COORDINATORS);
    if (role === 'visor_aux') throw new BadRequestException(AUX_ONLY_FROM_VISORS);
    const person = await this.peopleRepository.findOneBy({ cedula: personCedula });
    if (!person) {
      throw new Error(`No existe una persona con cédula ${personCedula}`);
    }

    // Si ya tiene usuario, no generamos uno nuevo (evita duplicar/perder acceso existente)
    const hasAccount = async () => {
      if (await this.usersRepository.findOneBy({ personCedula })) throw new Error('Esta persona ya tiene credenciales');
    };
    await hasAccount();

    const usernameBase = STAFF_ROLE_USERNAME_TAG[role]
      ? this.staffUsernameBase(person.firstName, role)
      : this.usernameBase(person.firstName, person.lastName);
    const plainPassword = this.generateRandomPassword();
    const passwordHash = await bcrypt.hash(plainPassword, 10);

    // El usuario, justo antes de guardar (y otra vez si otro lo tomó en ese instante)
    const username = await untilSaved(async () => {
      await hasAccount();
      const free = await this.generateUniqueUsername(usernameBase);
      await this.usersRepository.save(this.usersRepository.create({ personCedula, username: free, passwordHash, role }));
      return free;
    });

    // Aquí es la ÚNICA vez que la contraseña en texto plano existe — nunca se vuelve a poder recuperar
    return {
      personCedula,
      firstName: person.firstName,
      lastName: person.lastName,
      role,
      username,
      password: plainPassword,
    };
  }

  // Genera un id sintético que nunca choca con una cédula real (que es solo dígitos)
  private generateSyntheticId(prefix: string): string {
    return `${prefix}-${Math.floor(10_000_000 + Math.random() * 90_000_000)}`;
  }

  // Crea una cuenta "de staff" (Revisor, Pedagogo...): a diferencia de
  // Coordinador/Líder, no hace falta su cédula real — el Admin solo la ubica
  // por el nombre, y son pocas. Con id real habría chocado con el "una cédula
  // = una cuenta" de generateCredentials si esa misma persona ya es
  // Coordinador o Líder; con uno sintético, su cuenta nueva queda totalmente
  // aparte, aunque sea la misma persona.
  private async createStaffAccount(firstName: string, lastName: string, role: UserRole, prefix: string) {
    let personCedula = this.generateSyntheticId(prefix);
    while (await this.peopleRepository.findOneBy({ cedula: personCedula })) {
      personCedula = this.generateSyntheticId(prefix);
    }

    const person = this.peopleRepository.create({ cedula: personCedula, firstName, lastName });
    await this.peopleRepository.save(person);

    return this.generateCredentials(personCedula, role);
  }

  // Admin de una campaña nueva (lo crea el Super Admin, ver PlatformService).
  createCampaignAdmin(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'admin', 'ADM');
  }

  createReviewer(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'reviewer', 'REV');
  }

  // Pedagogo: visita a los líderes de campo (ver PedagogyModule) — mismo
  // patrón de cuenta sintética que el Revisor.
  createPedagogo(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'pedagogo', 'PED');
  }

  // Pedagogo de Afiliados: sube la foto de cada afiliado por ronda (ver
  // AffiliatePedagogyModule) — rol y credenciales totalmente aparte del
  // Pedagogo de Líderes, aunque sea la misma persona en la vida real.
  createPedagogoAfiliados(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'pedagogo_afiliados', 'PEDA');
  }

  // Supervisor: un "admin" recortado (ver UserRole) — mismo patrón de cuenta sintética.
  createSupervisor(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'supervisor', 'SUP');
  }

  // Visor: solo consulta — ve Organización, Informes, Gráficas, Pedagogía
  // (Líderes y Afiliados), Mapa de planeación y Transporte, pero no puede
  // crear, marcar, asignar ni borrar NADA (ni calcular distancias en
  // Transporte) — a diferencia de Supervisor, que sí puede actuar en varias
  // de esas mismas pantallas. El candado real está en el backend: este rol
  // nunca se agrega a un endpoint que escriba, solo a los que consultan.
  createViewer(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'viewer', 'VIS');
  }

  // Digitador: digita afiliados (y líderes o coordinadores si se lo permiten)
  // de lo que le asignen — lo crea DigitizersService, que revisa el cupo que
  // aprobó el Super Admin. Por eso no se puede crear por ninguna otra ruta.
  createDigitizer(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'digitador', 'DIG');
  }

  // Llamador: solo registra llamadas a Afiliados (ver CallsService) — sin
  // asignación, busca y llama a quien quiera. No puede ver nada más del
  // sistema (ni Organización, ni Pedagogía, ni Mapa).
  createLlamador(firstName: string, lastName: string) {
    return this.createStaffAccount(firstName, lastName, 'llamador', 'LLA');
  }

  // Carga masiva de cuentas de staff (Revisor, Pedagogo de Líderes, Pedagogo
  // de Afiliados, Supervisor, Visor, Llamador) desde un Excel de
  // Nombres/Apellidos — mismo patrón de cuenta sintética que crearlas una por
  // una, solo que de varias de un golpe. Antes se creaban una por una (una
  // docena de consultas por cuenta, en fila): 6 cuentas tardaban ~10 s en
  // producción. Ahora, como bulkGenerateCredentials: lo ocupado se trae de una
  // vez, las contraseñas se cifran en paralelo y todo se guarda en dos tandas.
  async bulkCreateStaffAccounts(role: UserRole, people: Array<{ firstName: string; lastName: string }>) {
    const prefix = STAFF_ID_PREFIX[role];
    if (!prefix) {
      throw new Error('Rol inválido para carga masiva de staff');
    }

    assertBulkSize(people);
    const rows = people.map((row) => ({ firstName: (row.firstName ?? '').trim(), lastName: (row.lastName ?? '').trim() }));
    const valid = rows.filter((r) => r.firstName && r.lastName);

    // Primero las claves (lo que tarda); los ids y los usuarios, justo antes de guardar (y otra vez si chocan)
    const prepared = valid.map((row) => ({ ...row, personCedula: '', username: '', password: this.generateRandomPassword() }));
    const hashes = await hashMany(prepared.map((p) => p.password));

    if (prepared.length > 0) {
      await untilSaved(async () => {
        const [takenUsernames, ids] = await Promise.all([this.takenUsernames(), this.freshSyntheticIds(prefix, prepared.length)]);
        prepared.forEach((p, i) => {
          p.personCedula = ids[i];
          p.username = this.pickUniqueUsername(this.staffUsernameBase(p.firstName, role), takenUsernames);
          takenUsernames.add(p.username);
        });
        const persons = prepared.map((p) => this.peopleRepository.create({ cedula: p.personCedula, firstName: p.firstName, lastName: p.lastName }));
        await this.peopleRepository.save(persons, { chunk: ROWS_PER_INSERT });
        try {
          await this.usersRepository.save(
            prepared.map((p, i) => this.usersRepository.create({ personCedula: p.personCedula, username: p.username, passwordHash: hashes[i], role })),
            { chunk: ROWS_PER_INSERT },
          );
        } catch (err) {
          // Sin sus cuentas, esas personas sintéticas no le sirven a nadie
          await this.peopleRepository.delete({ cedula: In(prepared.map((p) => p.personCedula)) });
          throw err;
        }
      });
    }

    // Los que ya existieron con ese rol y se eliminaron: se crean igual, y la pantalla
    // avisa al final que se podían recuperar (punto 49)
    const existed = (await this.removed?.existedBefore(role, valid)) ?? new Set<string>();

    // Aquí es la ÚNICA vez que las contraseñas en texto plano existen
    const created = new Map(valid.map((row, i) => [row, prepared[i]]));
    return rows.map((row) => {
      const p = created.get(row);
      if (!p) return { ...row, role, success: false, message: 'Falta el nombre o el apellido' };
      const existedBefore = existed.has(nameKey(p.firstName, p.lastName));
      return {
        personCedula: p.personCedula,
        firstName: p.firstName,
        lastName: p.lastName,
        role,
        username: p.username,
        password: p.password,
        success: true,
        ...(existedBefore ? { existedBefore: true } : {}),
      };
    });
  }

  // `count` ids sintéticos nuevos (ver generateSyntheticId) que no choquen con
  // ninguna Persona ya guardada, revisados todos en una sola consulta.
  private async freshSyntheticIds(prefix: string, count: number): Promise<string[]> {
    const ids = new Set<string>();
    while (ids.size < count) {
      const batch = new Set<string>();
      while (batch.size < count - ids.size) {
        const id = this.generateSyntheticId(prefix);
        if (!ids.has(id)) batch.add(id);
      }
      const taken = await this.peopleRepository.find({ select: ['cedula'], where: { cedula: In([...batch]) } });
      const takenIds = new Set(taken.map((p) => p.cedula));
      batch.forEach((id) => {
        if (!takenIds.has(id)) ids.add(id);
      });
    }
    return [...ids];
  }

  // Genera credenciales para VARIAS personas de una vez. Antes hacía todo el
  // trabajo de generateCredentials (~4 consultas + 1 hash) UNA POR UNA, en
  // fila — con cientos de candidatos eso se sentía lento de verdad (cada
  // consulta viaja hasta Railway). Acá se trae de un solo golpe lo que antes
  // se pedía por candidato, y el hash (lo único que sí pesa CPU) corre en
  // paralelo — el resultado sigue en el mismo orden que `candidates`.
  async bulkGenerateCredentials(candidates: GenerateCredentialsInput[]) {
    assertBulkSize(candidates);
    const cedulas = candidates.map((c) => c.personCedula);

    const [people, existingUsers, coordinators, leaders] = await Promise.all([
      this.peopleRepository.find({ where: { cedula: In(cedulas) } }),
      this.usersRepository.find({ where: { personCedula: In(cedulas) } }),
      this.coordinatorsRepository?.find({ where: { personCedula: In(cedulas) }, select: ['personCedula'] }),
      this.leadersRepository?.find({ where: { personCedula: In(cedulas) }, select: ['personCedula'] }),
    ]);
    // Quién es qué en esta campaña (sin las tablas, en las pruebas que arman el servicio a mano, no se revisa)
    const isRole: Partial<Record<UserRole, Set<string> | undefined>> = {
      coordinator: coordinators && new Set(coordinators.map((c) => c.personCedula)),
      leader: leaders && new Set(leaders.map((l) => l.personCedula)),
    };
    const peopleByCedula = new Map(people.map((p) => [p.cedula, p]));
    const alreadyHasAccount = new Set(existingUsers.map((u) => u.personCedula));

    interface Prepared {
      candidate: GenerateCredentialsInput;
      person: Person;
      username: string;
      plainPassword: string;
    }
    const outcomes = new Map<string, any>(); // personCedula -> resultado final
    const prepared: Prepared[] = [];
    // Alguien como Adriana (Coordinadora Y Líder, misma cédula) puede venir
    // dos veces EN EL MISMO lote (una candidatura por rol) — pero el sistema
    // exige "una cédula = un User" (ver auth.service.ts). alreadyHasAccount
    // solo ve cuentas que YA existían ANTES de este lote, así que sin
    // seenInBatch las dos pasarían de largo y el INSERT reventaría contra esa
    // restricción a mitad de lote, tumbando el lote entero.
    const seenInBatch = new Set<string>();
    const rolesByCedula = new Map<string, string[]>();
    for (const c of candidates) {
      const roles = rolesByCedula.get(c.personCedula) ?? [];
      if (!roles.includes(c.role)) roles.push(c.role);
      rolesByCedula.set(c.personCedula, roles);
    }

    for (const candidate of candidates) {
      if (candidate.role === 'digitador') {
        outcomes.set(candidate.personCedula, { personCedula: candidate.personCedula, success: false, message: DIGITIZER_ONLY_FROM_TEAM });
        continue;
      }
      if (!FIELD_ACCOUNT_ROLES.includes(candidate.role)) {
        outcomes.set(candidate.personCedula, { personCedula: candidate.personCedula, success: false, message: ONLY_FIELD_ACCOUNTS });
        continue;
      }
      const members = isRole[candidate.role];
      if (members && !members.has(candidate.personCedula)) {
        const message = candidate.role === 'leader' ? NOT_A_LEADER : NOT_A_COORDINATOR;
        outcomes.set(candidate.personCedula, { personCedula: candidate.personCedula, success: false, message });
        continue;
      }
      const person = peopleByCedula.get(candidate.personCedula);
      if (!person) {
        outcomes.set(candidate.personCedula, {
          personCedula: candidate.personCedula,
          success: false,
          message: `No existe una persona con cédula ${candidate.personCedula}`,
        });
        continue;
      }
      if (alreadyHasAccount.has(candidate.personCedula) || seenInBatch.has(candidate.personCedula)) {
        outcomes.set(candidate.personCedula, {
          personCedula: candidate.personCedula,
          success: false,
          message: 'Esta persona ya tiene credenciales',
        });
        continue;
      }
      seenInBatch.add(candidate.personCedula);
      // El usuario se elige justo antes de guardar (abajo)
      prepared.push({ candidate, person, username: '', plainPassword: this.generateRandomPassword() });
    }

    const hashes = await hashMany(prepared.map((p) => p.plainPassword));
    const hashOf = new Map(prepared.map((p, i) => [p, hashes[i]]));

    // Los usuarios, justo antes de guardar; si otro tomó alguno en ese instante (o le hizo cuenta a la misma persona),
    // se vuelve a mirar y a elegir. De a ROWS_PER_INSERT cuentas por consulta (ver in-parts.ts)
    let toSave = prepared;
    if (toSave.length > 0) {
      await untilSaved(async () => {
        const [takenUsernames, nowWithAccount] = await Promise.all([
          this.takenUsernames(),
          this.usersRepository.find({ where: { personCedula: In(toSave.map((p) => p.candidate.personCedula)) }, select: ['personCedula'] }),
        ]);
        const taken = new Set(nowWithAccount.map((u) => u.personCedula));
        for (const p of toSave.filter((x) => taken.has(x.candidate.personCedula))) {
          outcomes.set(p.candidate.personCedula, { personCedula: p.candidate.personCedula, success: false, message: 'Esta persona ya tiene credenciales' });
        }
        toSave = toSave.filter((p) => !taken.has(p.candidate.personCedula));
        for (const p of toSave) {
          p.username = this.pickUniqueUsername(this.usernameBase(p.person.firstName, p.person.lastName), takenUsernames);
          takenUsernames.add(p.username);
        }
        const newUsers = toSave.map((p) =>
          this.usersRepository.create({ personCedula: p.candidate.personCedula, username: p.username, passwordHash: hashOf.get(p), role: p.candidate.role }),
        );
        if (newUsers.length > 0) await this.usersRepository.save(newUsers, { chunk: ROWS_PER_INSERT });
      });
    }

    toSave.forEach((p) => {
      outcomes.set(p.candidate.personCedula, {
        personCedula: p.candidate.personCedula,
        firstName: p.person.firstName,
        lastName: p.person.lastName,
        role: p.candidate.role,
        username: p.username,
        password: p.plainPassword,
        success: true,
        roles: rolesByCedula.get(p.candidate.personCedula),
      });
    });

    // Una fila por persona: quien es Coordinador Y Líder vino dos veces (una
    // por rol), tiene UNA sola cuenta y sale una vez, con sus dos roles.
    return [...new Set(cedulas)].map((cedula) => outcomes.get(cedula));
  }

  // Elimina el acceso de una persona: ya no podrá iniciar sesión. Las cuentas de
  // staff (sin cédula real) quedan en «Eliminados», para recuperarlas con su mismo
  // usuario e historial; las de líderes y coordinadores se borran (van con su
  // cédula y vuelven con «Generar credenciales»).
  // Quitar desde Credenciales: igual, menos un digitador, que se quita en su pantalla con el código de seguridad
  // (antes aquí se quitaba sin el código: hallazgo n.º 94)
  async deleteFromCredentials(personCedula: string) {
    const user = await this.usersRepository.findOneBy({ personCedula });
    if (user?.role === 'digitador') throw new ForbiddenException(DIGITIZER_REMOVED_ELSEWHERE);
    return this.deleteByPersonCedula(personCedula);
  }

  async deleteByPersonCedula(personCedula: string) {
    const user = await this.usersRepository.findOneBy({ personCedula });
    // Sin cuenta: «no está» (404), no un error del servidor (pasada 2 de la fase 4, paso 0)
    if (!user) throw new NotFoundException(NO_ACCOUNT);
    if (user.role === 'admin') throw new ForbiddenException(ADMIN_NOT_REMOVABLE);
    if (this.removed && isRecoverable(user.role)) {
      await this.removed.archive(user);
      return { deleted: true, personCedula, recoverable: true };
    }
    await this.usersRepository.remove(user);
    return { deleted: true, personCedula, recoverable: false };
  }

  // «BORRAR CREDENCIALES»: todas las cuentas menos las de Admin, en una sola
  // orden a la base (sin mandarle la lista de cuentas). Sus sesiones abiertas
  // dejan de servir en la siguiente petición: la cuenta ya no existe. Las de
  // staff quedan en «Eliminados» (recoverable), para recuperarlas de una en una.
  async deleteAllAccess(): Promise<{ deleted: number; recoverable: number }> {
    if (this.removed) return this.removed.archiveAllButAdmins();
    const result = await this.usersRepository.createQueryBuilder().delete().from(User).where('role <> :admin', { admin: 'admin' }).execute();
    return { deleted: result.affected ?? 0, recoverable: 0 };
  }

  // Genera una contraseña NUEVA para alguien que ya tenía usuario.
  // Si es un Admin, exige un código especial adicional — restablecer el acceso
  // del propio Admin es una acción sensible que no debería hacerse por accidente.
  // trusted: lo pide el Super Admin (para el responsable de una campaña, que
  // no tiene pantalla de Credenciales) — no hace falta el código de seguridad.
  async resetPassword(personCedula: string, specialCode?: string, { trusted = false }: { trusted?: boolean } = {}) {
    const user = await this.usersRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
    if (!user) throw new NotFoundException(NO_ACCOUNT);

    if (resetNeedsCode(user.role) && !trusted) {
      // Con el contador de intentos del código (5 malos: 15 minutos de espera)
      if (this.securityCodes) await this.securityCodes.assert(specialCode);
      else if (specialCode !== (this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE)) {
        // BadRequestException: así el mensaje le llega a la pantalla (con un
        // Error normal Nest responde "Internal server error").
        throw new BadRequestException('Código de seguridad incorrecto');
      }
    }

    const plainPassword = this.generateRandomPassword();
    // El Ayudante: su coordinador y el admin la siguen viendo (cifrada en la base). La sesión abierta con la
    // contraseña vieja se cierra (sube la versión). Si otra persona la quitó mientras tanto, no vuelve a existir.
    await updateAccount(
      this.usersRepository,
      user.id,
      {
        passwordHash: await bcrypt.hash(plainPassword, 10),
        ...(user.role === 'ayudante' || user.role === 'visor_aux' ? { helperSecret: seal(plainPassword) } : {}),
        sessionVersion: NEXT_SESSION,
      },
      NO_ACCOUNT,
    );
    await this.clearLoginAttempts([user]);

    return {
      personCedula,
      firstName: user.person.firstName,
      lastName: user.person.lastName,
      role: user.role,
      username: user.username,
      password: plainPassword,
    };
  }

  // Contraseña nueva para varias personas de una vez (las marcadas en
  // Credenciales). Sale la misma lista que al generar credenciales, para
  // descargarla y entregársela a cada uno. Las cuentas de Admin no entran:
  // esas se restablecen una por una, con el código de seguridad.
  async bulkResetPasswords(cedulasInput: unknown) {
    const cedulas = cleanCedulas(cedulasInput);
    if (cedulas.length === 0) throw new BadRequestException('Marca a quién le restableces la contraseña');
    assertBulkSize(cedulas);
    const users = await this.usersRepository.find({ where: { personCedula: In(cedulas) }, relations: ['person'] });
    const byCedula = new Map(users.map((u) => [u.personCedula, u]));
    const toReset = users.filter((u) => !resetNeedsCode(u.role));
    const passwords = toReset.map(() => this.generateRandomPassword());
    const hashes = await hashMany(passwords);
    // Una por una (cada una con su clave): la que otra persona quitó mientras tanto no vuelve a existir
    const plainByCedula = new Map<string, string>();
    for (const [i, u] of toReset.entries()) {
      const change = {
        passwordHash: hashes[i],
        ...(u.role === 'ayudante' || u.role === 'visor_aux' ? { helperSecret: seal(passwords[i]) } : {}),
        sessionVersion: NEXT_SESSION,
      };
      if (await accountUpdated(this.usersRepository, u.id, change)) plainByCedula.set(u.personCedula, passwords[i]);
    }
    await this.clearLoginAttempts(toReset.filter((u) => plainByCedula.has(u.personCedula)));

    return cedulas.map((personCedula) => {
      const user = byCedula.get(personCedula);
      if (!user || (!resetNeedsCode(user.role) && !plainByCedula.has(personCedula))) return { personCedula, success: false, message: NO_ACCOUNT };
      const base = { personCedula, firstName: user.person?.firstName, lastName: user.person?.lastName, role: user.role, username: user.username };
      if (resetNeedsCode(user.role)) {
        const who = user.role === 'admin' ? 'Es Admin' : 'Es Visor';
        return { ...base, success: false, message: `${who}: se restablece sola, con el código de seguridad` };
      }
      return { ...base, password: plainByCedula.get(personCedula), success: true };
    });
  }

  // Suspender / reactivar a los marcados en Credenciales (uno o varios). Nunca
  // a un Admin: así nadie deja la campaña sin quien la maneje (ni se suspende
  // a sí mismo). Suspender también cierra su sesión abierta (sessionVersion).
  async setSuspended(cedulasInput: unknown, suspend: boolean) {
    const cedulas = cleanCedulas(cedulasInput);
    if (cedulas.length === 0) {
      throw new BadRequestException(suspend ? 'Marca a quién vas a suspender' : 'Marca a quién vas a reactivar');
    }
    const users = await this.usersRepository.find({ where: { personCedula: In(cedulas) } });
    const admins = users.filter((u) => u.role === 'admin').length;
    const toChange = users.filter((u) => u.role !== 'admin' && (suspend ? !u.suspendedAt : !!u.suspendedAt));
    // Solo las que siguen ahí y siguen como se leyeron (la que otra persona quitó no vuelve a existir)
    const changed = await updateAccounts(
      this.usersRepository,
      toChange.map((u) => u.id),
      suspend ? { suspendedAt: new Date(), sessionVersion: NEXT_SESSION } : { suspendedAt: null },
      { role: Not('admin'), suspendedAt: suspend ? IsNull() : Not(IsNull()) },
    );
    // El historial de plazos de los digitadores (su calendario de actividad)
    if (toChange.some((u) => u.role === 'digitador')) await syncDigitizerPeriods(this.usersRepository);
    return { changed, skippedAdmins: admins };
  }

  // Plazo de acceso a los marcados (uno o varios): hasta esa fecha y hora pueden
  // entrar; null lo quita. Mínimo 1 hora desde ahora (un error al elegir no
  // deja a nadie por fuera a los pocos minutos). Nunca a un Admin.
  async setAccessUntil(cedulasInput: unknown, untilInput: unknown, now = new Date()) {
    const cedulas = cleanCedulas(cedulasInput);
    if (cedulas.length === 0) throw new BadRequestException('Marca a quién le pones el plazo');
    let until: Date | null = null;
    if (untilInput !== null && untilInput !== undefined && untilInput !== '') {
      until = new Date(String(untilInput));
      if (Number.isNaN(until.getTime())) throw new BadRequestException('Esa fecha no es válida');
      if (until.getTime() < now.getTime() + MIN_ACCESS_MS) throw new BadRequestException('El plazo mínimo es 1 hora desde ahora');
    }
    const users = await this.usersRepository.find({ where: { personCedula: In(cedulas) } });
    const admins = users.filter((u) => u.role === 'admin').length;
    const toChange = users.filter((u) => u.role !== 'admin');
    const changed = await updateAccounts(this.usersRepository, toChange.map((u) => u.id), { accessUntil: until }, { role: Not('admin') });
    if (toChange.some((u) => u.role === 'digitador')) await syncDigitizerPeriods(this.usersRepository, now);
    return { changed, skippedAdmins: admins, accessUntil: until };
  }

  // Actualiza la "última vez visto" de un usuario — llamado por el heartbeat del frontend.
  // Si es un coordinador, marca el día en su calendario de actividad («entró a EVE»).
  async touchLastSeen(personCedula: string, lat?: number, lng?: number, user?: { username: string; role: string }): Promise<{ ok: true }> {
    const patch: Partial<User> = { lastSeenAt: new Date() };
    if (typeof lat === 'number' && typeof lng === 'number') {
      patch.lat = lat;
      patch.lng = lng;
      patch.locationUpdatedAt = new Date();
    }
    await this.usersRepository.update({ personCedula }, patch);
    if (user?.role === 'coordinator') {
      await recordActivity(this.usersRepository, [{ coordinator: personCedula, username: user.username, role: 'coordinator', at: new Date(), login: true }]);
    }
    if (user?.role === 'digitador') await recordLoginDay(this.usersRepository, user.username);
    return { ok: true };
  }
}