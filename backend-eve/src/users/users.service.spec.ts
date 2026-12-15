import { describe, it, expect, vi } from 'vitest';
import * as bcrypt from 'bcrypt';
import { In, IsNull, Not } from 'typeorm';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ACCOUNTS_AT_THE_SAME_TIME, NOT_A_COORDINATOR, NOT_A_LEADER, ONLY_FIELD_ACCOUNTS, UsersService, resetNeedsCode } from './users.service.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { mockRepository } from '../../test/mock-repository.js';
import { User } from './user.entity.js';
import { Person } from '../people/person.entity.js';
import { InMemoryLoginAttempts, LoginAttempts } from '../auth/login-attempts.service.js';
import { NEXT_SESSION } from './account-writes.js';

// update de TypeORM: cuántas filas cambió (0 si la cuenta ya no estaba)
const updated = (affected = 1) => ({ affected, raw: [], generatedMaps: [] });

describe('UsersService', () => {
  it('should be defined', () => {
    const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
    expect(service).toBeDefined();
  });

  // La contraseña cifrada y la versión de sesión son solo del servidor: nunca
  // salen en una respuesta (antes la lista de Credenciales las traía).
  it('la lista de usuarios no lleva la contraseña cifrada', async () => {
    const usersRepo = mockRepository<User>();
    const row = { id: 1, personCedula: '1', username: 'ana.p', role: 'leader', passwordHash: '$2b$10$secreto', sessionVersion: 2, suspendedAt: null } as User;
    vi.mocked(usersRepo.find).mockResolvedValue([row]);
    const service = new UsersService(usersRepo, mockRepository<Person>());

    const [listed] = await service.findAll();
    expect(listed).toMatchObject({ username: 'ana.p', suspendedAt: null });
    expect(listed).not.toHaveProperty('passwordHash');
    expect(listed).not.toHaveProperty('sessionVersion');
    // (la creación suelta, POST /users, se quitó: hallazgo n.º 8)
    expect((service as unknown as Record<string, unknown>).create).toBeUndefined();
  });

  describe('bulkGenerateCredentials', () => {
    // Reproduce el error real: alguien como Adriana (Coordinadora Y Líder,
    // misma cédula) seleccionada en las dos listas del panel de Credenciales
    // manda un solo lote con su cédula dos veces — antes de este fix, el
    // segundo INSERT reventaba contra el "una cédula = un User" (código
    // 23505 de Postgres) y tumbaba el lote entero con un 500.
    it('crea una sola cuenta y la muestra una vez cuando la misma cédula viene dos veces en el lote', async () => {
      const usersRepo = mockRepository<User>();
      const peopleRepo = mockRepository<Person>();

      const person = { cedula: '44154202', firstName: 'Adriana', lastName: 'Ramos' } as Person;
      vi.mocked(peopleRepo.find).mockResolvedValue([person]);
      vi.mocked(usersRepo.find)
        .mockResolvedValueOnce([]) // existingUsers: nadie tiene cuenta todavía
        .mockResolvedValueOnce([]) // allUsers: ningún username tomado
        .mockResolvedValueOnce([]); // justo antes de guardar: todavía nadie
      vi.mocked(usersRepo.create).mockImplementation((data) => data as User);
      vi.mocked(usersRepo.save).mockResolvedValue(undefined as never);

      const service = new UsersService(usersRepo, peopleRepo);

      const result = await service.bulkGenerateCredentials([
        { personCedula: '44154202', role: 'coordinator' },
        { personCedula: '44154202', role: 'leader' },
      ]);

      expect(usersRepo.save).toHaveBeenCalledTimes(1);
      expect(vi.mocked(usersRepo.save).mock.calls[0][0]).toHaveLength(1); // solo UNA cuenta creada, no dos

      // Una sola fila (antes salía dos veces con el mismo usuario y contraseña), con sus dos roles
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ personCedula: '44154202', success: true, roles: ['coordinator', 'leader'] });
    });

    // Dos generando a la vez (revisión del 29 nov 2026): el usuario se elige justo antes de guardar y, si choca, otra vez
    describe('dos generando a la vez', () => {
      const duplicate = () => Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
      const setup = () => {
        const usersRepo = mockRepository<User>();
        const peopleRepo = mockRepository<Person>();
        vi.mocked(peopleRepo.find).mockResolvedValue([{ cedula: '44154202', firstName: 'Adriana', lastName: 'Ramos' } as Person]);
        vi.mocked(usersRepo.create).mockImplementation((data) => data as User);
        return { usersRepo, peopleRepo, service: new UsersService(usersRepo, peopleRepo) };
      };

      it('si otro tomó el usuario en ese instante, elige otro y guarda', async () => {
        const { usersRepo, service } = setup();
        let first = '';
        vi.mocked(usersRepo.find)
          .mockResolvedValueOnce([]) // quién ya tenía cuenta
          .mockResolvedValueOnce([]) // usuarios ocupados, primera vuelta
          .mockResolvedValueOnce([]) // justo antes de guardar, primera vuelta
          .mockImplementationOnce(async () => [{ username: first } as User]) // segunda vuelta: el otro se lo llevó
          .mockResolvedValueOnce([]);
        vi.mocked(usersRepo.save)
          .mockImplementationOnce(async (users) => {
            first = (users as unknown as User[])[0].username;
            throw duplicate();
          })
          .mockResolvedValueOnce(undefined as never);
        const [result] = await service.bulkGenerateCredentials([{ personCedula: '44154202', role: 'coordinator' }]);
        expect(usersRepo.save).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ personCedula: '44154202', success: true });
        expect(result.username).not.toBe(first);
      });

      it('si otro le hizo la cuenta a la misma persona en ese instante, lo dice sin error', async () => {
        const { usersRepo, service } = setup();
        vi.mocked(usersRepo.find)
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ personCedula: '44154202' } as User]);
        vi.mocked(usersRepo.save).mockRejectedValueOnce(duplicate());
        const [result] = await service.bulkGenerateCredentials([{ personCedula: '44154202', role: 'coordinator' }]);
        expect(result).toMatchObject({ personCedula: '44154202', success: false, message: 'Esta persona ya tiene credenciales' });
      });

      it('si choca tres veces seguidas, pide volver a intentarlo (no un error del servidor)', async () => {
        const { usersRepo, service } = setup();
        vi.mocked(usersRepo.find).mockResolvedValue([]);
        vi.mocked(usersRepo.save).mockRejectedValue(duplicate());
        await expect(service.bulkGenerateCredentials([{ personCedula: '44154202', role: 'coordinator' }])).rejects.toThrow(ACCOUNTS_AT_THE_SAME_TIME);
        expect(usersRepo.save).toHaveBeenCalledTimes(3);
      });

      it('una cuenta suelta: si otro tomó el usuario en ese instante, elige otro y guarda', async () => {
        const { usersRepo, peopleRepo, service } = setup();
        vi.mocked(peopleRepo.findOneBy).mockResolvedValue({ cedula: '44154202', firstName: 'Adriana', lastName: 'Ramos' } as Person);
        const saved: string[] = [];
        // La cuenta de la persona: no tiene. El usuario: libre la primera vez; la segunda, ya lo tiene el otro
        vi.mocked(usersRepo.findOneBy).mockImplementation(async (where) => {
          const w = where as { username?: string };
          return (w.username && saved.includes(w.username) ? ({ username: w.username } as User) : null) as never;
        });
        vi.mocked(usersRepo.save)
          .mockImplementationOnce(async (user) => {
            saved.push((user as unknown as User).username);
            throw duplicate();
          })
          .mockImplementationOnce(async (user) => user as never);
        const result = await service.generateCredentials('44154202', 'coordinator');
        expect(usersRepo.save).toHaveBeenCalledTimes(2);
        expect(result.username).not.toBe(saved[0]);
      });

      it('otro error de la base no se repite', async () => {
        const { usersRepo, service } = setup();
        vi.mocked(usersRepo.find).mockResolvedValue([]);
        vi.mocked(usersRepo.save).mockRejectedValue(new Error('se cayó la base'));
        await expect(service.bulkGenerateCredentials([{ personCedula: '44154202', role: 'coordinator' }])).rejects.toThrow('se cayó la base');
        expect(usersRepo.save).toHaveBeenCalledTimes(1);
      });
    });

    // Hallazgo n.º 29: aquí solo la gente de campo, y solo quien lo es en la campaña
    it('solo crea cuentas de Coordinador y de Líder, y solo para quien lo es', async () => {
      const usersRepo = mockRepository<User>();
      const peopleRepo = mockRepository<Person>();
      const coordinators = mockRepository<Coordinator>();
      const leaders = mockRepository<Leader>();
      vi.mocked(peopleRepo.find).mockResolvedValue([
        { cedula: '1', firstName: 'Ana', lastName: 'Coordinadora' },
        { cedula: '2', firstName: 'Beto', lastName: 'Lider' },
      ] as Person[]);
      vi.mocked(usersRepo.find).mockResolvedValue([]);
      vi.mocked(coordinators.find).mockResolvedValue([{ personCedula: '1' }] as Coordinator[]);
      vi.mocked(leaders.find).mockResolvedValue([{ personCedula: '2' }] as Leader[]);
      vi.mocked(usersRepo.create).mockImplementation((data) => data as User);
      vi.mocked(usersRepo.save).mockResolvedValue(undefined as never);
      const service = new UsersService(usersRepo, peopleRepo, undefined, undefined, undefined, undefined, coordinators, leaders);

      const one = async (personCedula: string, role: string) =>
        (await service.bulkGenerateCredentials([{ personCedula, role: role as User['role'] }]))[0];
      for (const role of ['admin', 'supervisor', 'viewer', 'reviewer', 'pedagogo', 'llamador']) {
        expect(await one('1', role), role).toMatchObject({ success: false, message: ONLY_FIELD_ACCOUNTS });
      }
      expect(await one('1', 'leader')).toMatchObject({ success: false, message: NOT_A_LEADER });
      expect(await one('2', 'coordinator')).toMatchObject({ success: false, message: NOT_A_COORDINATOR });
      expect(usersRepo.save).not.toHaveBeenCalled();
      expect(await one('1', 'coordinator')).toMatchObject({ success: true, role: 'coordinator' });
      expect(await one('2', 'leader')).toMatchObject({ success: true, role: 'leader' });
    });
  });

  // Hallazgo n.º 28: las cuentas de Admin no se eliminan desde la campaña
  describe('deleteByPersonCedula', () => {
    it('una cuenta de Admin no se elimina; las demás sí', async () => {
      const usersRepo = mockRepository<User>();
      const remove = vi.fn().mockResolvedValue(undefined);
      Object.assign(usersRepo, { remove });
      const service = new UsersService(usersRepo, mockRepository<Person>());
      vi.mocked(usersRepo.findOneBy).mockResolvedValueOnce({ id: 1, personCedula: 'ADM-1', role: 'admin' } as User);
      await expect(service.deleteByPersonCedula('ADM-1')).rejects.toThrow(ForbiddenException);
      expect(remove).not.toHaveBeenCalled();
      vi.mocked(usersRepo.findOneBy).mockResolvedValueOnce({ id: 2, personCedula: '2', role: 'leader' } as User);
      await expect(service.deleteByPersonCedula('2')).resolves.toMatchObject({ deleted: true, recoverable: false });
    });

    it('sin cuenta: «no está» (404), no un error del servidor', async () => {
      const usersRepo = mockRepository<User>();
      const service = new UsersService(usersRepo, mockRepository<Person>());
      vi.mocked(usersRepo.findOneBy).mockResolvedValueOnce(null);
      await expect(service.deleteByPersonCedula('9')).rejects.toThrow(NotFoundException);
      vi.mocked(usersRepo.findOne).mockResolvedValueOnce(null);
      await expect(service.resetPassword('9')).rejects.toThrow(NotFoundException);
    });
  });

  describe('bulkCreateStaffAccounts', () => {
    // Antes se creaban una por una (una docena de consultas por cuenta):
    // ahora todo el lote se guarda en dos tandas, sin repetir usuarios.
    it('crea el lote de un golpe, con usuarios sin repetir y el mismo orden del Excel', async () => {
      const usersRepo = mockRepository<User>();
      const peopleRepo = mockRepository<Person>();
      vi.mocked(usersRepo.find).mockResolvedValue([{ username: 'maria.revisor' } as User]);
      vi.mocked(peopleRepo.find).mockResolvedValue([]); // ningún id sintético choca
      vi.mocked(peopleRepo.create).mockImplementation((data) => data as Person);
      vi.mocked(usersRepo.create).mockImplementation((data) => data as User);

      const service = new UsersService(usersRepo, peopleRepo);
      const result = await service.bulkCreateStaffAccounts('reviewer', [
        { firstName: ' María ', lastName: 'Gómez' },
        { firstName: 'Pedro', lastName: '' },
        { firstName: 'María', lastName: 'Ruiz' },
      ]);

      expect(peopleRepo.save).toHaveBeenCalledTimes(1);
      expect(vi.mocked(peopleRepo.save).mock.calls[0][0]).toHaveLength(2);
      expect(usersRepo.save).toHaveBeenCalledTimes(1);
      const users = vi.mocked(usersRepo.save).mock.calls[0][0] as unknown as User[];
      expect(users.map((u) => u.role)).toEqual(['reviewer', 'reviewer']);
      expect(users[0].passwordHash).toMatch(/^\$2[aby]\$10\$/);

      expect(result).toHaveLength(3);
      expect(result[0]).toMatchObject({ firstName: 'María', lastName: 'Gómez', username: 'maria.revisor2', success: true });
      expect(result[0].personCedula).toMatch(/^REV-\d{8}$/);
      expect(result[1]).toMatchObject({ firstName: 'Pedro', success: false, message: 'Falta el nombre o el apellido' });
      expect(result[2]).toMatchObject({ firstName: 'María', lastName: 'Ruiz', username: 'maria.revisor3', success: true });
      expect(result[2].personCedula).not.toBe(result[0].personCedula);
    });

    it('si no se pueden guardar las cuentas, quita las personas que acababa de crear', async () => {
      const usersRepo = mockRepository<User>();
      const peopleRepo = mockRepository<Person>();
      vi.mocked(usersRepo.find).mockResolvedValue([]);
      vi.mocked(peopleRepo.find).mockResolvedValue([]);
      vi.mocked(peopleRepo.create).mockImplementation((data) => data as Person);
      vi.mocked(usersRepo.create).mockImplementation((data) => data as User);
      vi.mocked(usersRepo.save).mockRejectedValue(new Error('caída'));

      const service = new UsersService(usersRepo, peopleRepo);
      await expect(service.bulkCreateStaffAccounts('viewer', [{ firstName: 'Ana', lastName: 'Paz' }])).rejects.toThrow('caída');
      expect(peopleRepo.delete).toHaveBeenCalledTimes(1);
    });

    it('rechaza un rol que no es de staff', async () => {
      const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
      await expect(service.bulkCreateStaffAccounts('admin', [{ firstName: 'Ana', lastName: 'Paz' }])).rejects.toThrow('Rol inválido');
    });
  });

  describe('bulkResetPasswords', () => {
    it('da contraseña nueva a los marcados, salta Admin y a quien no tiene cuenta', async () => {
      const usersRepo = mockRepository<User>();
      const ana = { id: 1, personCedula: '1', role: 'leader', username: 'ana.p', passwordHash: 'viejo', person: { firstName: 'Ana', lastName: 'P' } } as User;
      const admin = { id: 2, personCedula: '2', role: 'admin', username: 'admin', passwordHash: 'viejo-admin', person: { firstName: 'Ad', lastName: 'Min' } } as User;
      vi.mocked(usersRepo.find).mockResolvedValue([ana, admin]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());

      const result = await service.bulkResetPasswords(['1', '2', '3', '1']);

      expect(result).toHaveLength(3);
      expect(result[0]).toMatchObject({ personCedula: '1', success: true, username: 'ana.p', firstName: 'Ana' });
      expect(typeof result[0].password).toBe('string');
      expect(result[1]).toMatchObject({ personCedula: '2', success: false });
      expect(result[2]).toMatchObject({ personCedula: '3', success: false, message: 'Esta persona no tiene credenciales' });
      // Solo se cambia Ana, con su clave nueva hasheada, y su sesión abierta con la contraseña vieja se cierra
      // (ver jwt.strategy.ts); la del Admin no se toca. Nunca con save (hallazgo n.º 95).
      expect(usersRepo.update).toHaveBeenCalledTimes(1);
      const [where, change] = vi.mocked(usersRepo.update).mock.calls[0];
      expect(where).toEqual({ id: 1 });
      expect(change).toMatchObject({ sessionVersion: NEXT_SESSION });
      expect((change as { passwordHash: string }).passwordHash).toMatch(/^\$2/);
      expect(usersRepo.save).not.toHaveBeenCalled();
    });

    // Hallazgo n.º 95: si otra persona la quitó mientras tanto, no vuelve a existir y no sale su clave
    it('a quien quitaron mientras tanto no le da clave ni lo vuelve a crear', async () => {
      const usersRepo = mockRepository<User>();
      const ana = { id: 1, personCedula: '1', role: 'leader', username: 'ana.p', person: { firstName: 'Ana', lastName: 'P' } } as User;
      const beto = { id: 2, personCedula: '2', role: 'leader', username: 'beto.r', person: { firstName: 'Beto', lastName: 'R' } } as User;
      vi.mocked(usersRepo.find).mockResolvedValue([ana, beto]);
      vi.mocked(usersRepo.update).mockResolvedValueOnce(updated(0)).mockResolvedValueOnce(updated(1));
      const service = new UsersService(usersRepo, mockRepository<Person>());

      const [first, second] = await service.bulkResetPasswords(['1', '2']);
      expect(first).toEqual({ personCedula: '1', success: false, message: 'Esta persona no tiene credenciales' });
      expect(second).toMatchObject({ personCedula: '2', success: true });
      expect(usersRepo.save).not.toHaveBeenCalled();
      expect(usersRepo.insert).not.toHaveBeenCalled();
    });

    it('sin nadie marcado es un error', async () => {
      const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
      await expect(service.bulkResetPasswords([])).rejects.toThrow('Marca a quién');
    });

    it('el Visor tampoco entra: se restablece solo, con el código (sus notas son privadas)', async () => {
      const usersRepo = mockRepository<User>();
      const visor = { personCedula: 'VIS-1', role: 'viewer', username: 'visor', passwordHash: 'viejo', person: { firstName: 'Vera', lastName: 'V' } } as User;
      vi.mocked(usersRepo.find).mockResolvedValue([visor]);
      const service = new UsersService(usersRepo, mockRepository<Person>());
      const [result] = await service.bulkResetPasswords(['VIS-1']);
      expect(result).toMatchObject({ success: false, message: 'Es Visor: se restablece sola, con el código de seguridad' });
      expect(result).not.toHaveProperty('password');
      expect(usersRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('al Visor, solo con el código de seguridad (por validar n.º 1 de la fase 4)', async () => {
      const usersRepo = mockRepository<User>();
      const visor = { id: 7, personCedula: 'VIS-1', role: 'viewer', username: 'visor', passwordHash: 'viejo', person: { firstName: 'Vera', lastName: 'V' } } as User;
      vi.mocked(usersRepo.findOne).mockResolvedValue(visor);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const codes = { assert: vi.fn().mockRejectedValue(new BadRequestException('Código de seguridad incorrecto')) };
      const service = new UsersService(usersRepo, mockRepository<Person>(), undefined, undefined, undefined, codes as never);
      await expect(service.resetPassword('VIS-1')).rejects.toThrow('Código de seguridad incorrecto');
      expect(codes.assert).toHaveBeenCalledWith(undefined);
      expect(usersRepo.update).not.toHaveBeenCalled();
      codes.assert.mockResolvedValue(undefined);
      await expect(service.resetPassword('VIS-1', 'el-código')).resolves.toMatchObject({ username: 'visor' });
      expect(codes.assert).toHaveBeenLastCalledWith('el-código');
      expect(resetNeedsCode('viewer') && resetNeedsCode('admin') && !resetNeedsCode('visor_aux')).toBe(true);
    });

    it('la contraseña nueva cierra la sesión abierta', async () => {
      const usersRepo = mockRepository<User>();
      const ana = { id: 3, personCedula: '1', role: 'pedagogo', username: 'ana.p', passwordHash: 'viejo', sessionVersion: 2, person: { firstName: 'Ana', lastName: 'P' } } as User;
      vi.mocked(usersRepo.findOne).mockResolvedValue(ana);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());
      const { password } = await service.resetPassword('1');
      const [where, change] = vi.mocked(usersRepo.update).mock.calls[0];
      expect(where).toEqual({ id: 3 });
      expect(change).toMatchObject({ sessionVersion: NEXT_SESSION });
      expect(NEXT_SESSION()).toBe('"sessionVersion" + 1'); // sube en la base
      expect(await bcrypt.compare(password, (change as { passwordHash: string }).passwordHash)).toBe(true);
      expect(change).not.toHaveProperty('helperSecret'); // solo el ayudante y el auxiliar la guardan cifrada
    });

    // Hallazgo n.º 95: antes se guardaba con save, y si la cuenta se quitaba mientras tanto, volvía a existir
    it('si otra persona la quitó mientras tanto, avisa y no la vuelve a crear', async () => {
      const usersRepo = mockRepository<User>();
      const ana = { id: 3, personCedula: '1', role: 'pedagogo', username: 'ana.p', person: { firstName: 'Ana', lastName: 'P' } } as User;
      vi.mocked(usersRepo.findOne).mockResolvedValue(ana);
      vi.mocked(usersRepo.update).mockResolvedValue(updated(0));
      const service = new UsersService(usersRepo, mockRepository<Person>());
      await expect(service.resetPassword('1')).rejects.toThrow(NotFoundException);
      expect(usersRepo.save).not.toHaveBeenCalled();
      expect(usersRepo.insert).not.toHaveBeenCalled();
    });
  });

  describe('en pausa por intentos fallidos al entrar', () => {
    // ana.p en pausa (5 fallos); beto.r con 2 fallos, sin pausa
    async function setup() {
      const attempts = new InMemoryLoginAttempts();
      const wrong = () => Promise.reject(new UnauthorizedException('mala'));
      for (let i = 0; i < 5; i++) await attempts.guard('ana.p', wrong).catch(() => null);
      for (let i = 0; i < 2; i++) await attempts.guard('beto.r', wrong).catch(() => null);
      const usersRepo = mockRepository<User>();
      const ana = { id: 1, personCedula: '1', username: 'Ana.P', role: 'leader', passwordHash: 'x', person: { firstName: 'Ana', lastName: 'P' } } as User;
      const beto = { id: 2, personCedula: '2', username: 'beto.r', role: 'leader', passwordHash: 'x', person: { firstName: 'Beto', lastName: 'R' } } as User;
      vi.mocked(usersRepo.find).mockResolvedValue([ana, beto]);
      vi.mocked(usersRepo.findOne).mockResolvedValue(ana);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>(), undefined, attempts as unknown as LoginAttempts);
      return { service, attempts, usersRepo };
    }

    it('la lista dice hasta cuándo está en pausa cada uno', async () => {
      const { service } = await setup();
      const [ana, beto] = await service.findAll();
      expect(ana.loginPausedUntil).toBeInstanceOf(Date);
      expect(ana.loginPausedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      expect(beto.loginPausedUntil).toBeNull();
    });

    it('desbloquear lo deja entrar de una vez', async () => {
      const { service, attempts, usersRepo } = await setup();
      vi.mocked(usersRepo.find).mockResolvedValue([{ username: 'Ana.P' } as User]);
      expect(await service.unlockLogin(['1'])).toEqual({ unlocked: 1 });
      expect(await attempts.paused()).toEqual(new Map());
      await expect(attempts.guard('ana.p', () => Promise.resolve('ok'))).resolves.toBe('ok');
    });

    it('con contraseña nueva también sale de la pausa', async () => {
      const { service, attempts } = await setup();
      await service.resetPassword('1');
      expect(await attempts.paused()).toEqual(new Map());
    });

    it('desbloquear sin nadie marcado es un error', async () => {
      const { service } = await setup();
      await expect(service.unlockLogin([])).rejects.toThrow('Marca a quién');
    });
  });

  describe('setSuspended', () => {
    const people = () => {
      const bladimir = { id: 1, personCedula: 'PED-1', role: 'pedagogo', username: 'bladimir', sessionVersion: 0, suspendedAt: null } as User;
      const yaSuspendida = { id: 2, personCedula: 'PED-2', role: 'pedagogo', username: 'marta', sessionVersion: 4, suspendedAt: new Date('2026-10-01') } as User;
      const admin = { id: 3, personCedula: 'ADM-1', role: 'admin', username: 'admin', sessionVersion: 0, suspendedAt: null } as User;
      return { bladimir, yaSuspendida, admin };
    };

    it('suspender: marca la fecha, cierra la sesión y nunca toca a un Admin', async () => {
      const usersRepo = mockRepository<User>();
      const { bladimir, yaSuspendida, admin } = people();
      vi.mocked(usersRepo.find).mockResolvedValue([bladimir, yaSuspendida, admin]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());

      expect(await service.setSuspended(['PED-1', 'PED-2', 'ADM-1'], true)).toEqual({ changed: 1, skippedAdmins: 1 });
      // Solo Bladimir (la ya suspendida no se vuelve a tocar), solo si sigue sin suspender y nunca un Admin
      const [where, change] = vi.mocked(usersRepo.update).mock.calls[0];
      expect(where).toEqual({ id: In([1]), role: Not('admin'), suspendedAt: IsNull() });
      expect(change).toEqual({ suspendedAt: expect.any(Date), sessionVersion: NEXT_SESSION });
      expect(usersRepo.save).not.toHaveBeenCalled();
    });

    // Hallazgo n.º 95: la que otra persona quitó mientras tanto no vuelve a existir y no se cuenta
    it('suspender a quien quitaron mientras tanto: no lo cuenta ni lo vuelve a crear', async () => {
      const usersRepo = mockRepository<User>();
      const { bladimir } = people();
      vi.mocked(usersRepo.find).mockResolvedValue([bladimir]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated(0));
      const service = new UsersService(usersRepo, mockRepository<Person>());
      expect(await service.setSuspended(['PED-1'], true)).toEqual({ changed: 0, skippedAdmins: 0 });
      expect(usersRepo.save).not.toHaveBeenCalled();
    });

    it('reactivar: quita la marca y no le cambia la contraseña', async () => {
      const usersRepo = mockRepository<User>();
      const { bladimir, yaSuspendida } = people();
      vi.mocked(usersRepo.find).mockResolvedValue([bladimir, yaSuspendida]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());

      expect(await service.setSuspended(['PED-1', 'PED-2'], false)).toEqual({ changed: 1, skippedAdmins: 0 });
      const [where, change] = vi.mocked(usersRepo.update).mock.calls[0];
      expect(where).toEqual({ id: In([2]), role: Not('admin'), suspendedAt: Not(IsNull()) });
      expect(change).toEqual({ suspendedAt: null }); // ni la contraseña ni la sesión
    });

    it('sin nadie marcado es un error', async () => {
      const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
      await expect(service.setSuspended([], true)).rejects.toThrow('Marca a quién vas a suspender');
    });
  });

  describe('setAccessUntil', () => {
    const now = new Date('2026-10-13T15:15:00Z');
    const people = () => [
      { id: 1, personCedula: 'PEDA-1', role: 'pedagogo_afiliados', accessUntil: null } as User,
      { id: 2, personCedula: 'ADM-1', role: 'admin', accessUntil: null } as User,
    ];

    it('pone el plazo a los marcados, nunca a un Admin', async () => {
      const usersRepo = mockRepository<User>();
      const [ped, admin] = people();
      vi.mocked(usersRepo.find).mockResolvedValue([ped, admin]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());
      const until = '2026-10-21T04:59:00.000Z'; // martes 20/10 11:59 p. m. en Colombia
      expect(await service.setAccessUntil(['PEDA-1', 'ADM-1'], until, now)).toMatchObject({ changed: 1, skippedAdmins: 1 });
      const [where, change] = vi.mocked(usersRepo.update).mock.calls[0];
      expect(where).toEqual({ id: In([ped.id]), role: Not('admin') });
      expect((change as { accessUntil: Date }).accessUntil.toISOString()).toBe(until);
      expect(usersRepo.save).not.toHaveBeenCalled(); // la que quitaron mientras tanto no vuelve (hallazgo n.º 95)
    });

    it('null quita el plazo', async () => {
      const usersRepo = mockRepository<User>();
      const [ped] = people();
      ped.accessUntil = new Date('2026-10-20T00:00:00Z');
      vi.mocked(usersRepo.find).mockResolvedValue([ped]);
      vi.mocked(usersRepo.update).mockResolvedValue(updated());
      const service = new UsersService(usersRepo, mockRepository<Person>());
      await service.setAccessUntil(['PEDA-1'], null, now);
      expect(vi.mocked(usersRepo.update).mock.calls[0][1]).toEqual({ accessUntil: null });
    });

    it('mínimo 1 hora, fecha válida y alguien marcado', async () => {
      const service = new UsersService(mockRepository<User>(), mockRepository<Person>());
      await expect(service.setAccessUntil(['PEDA-1'], '2026-10-13T15:45:00Z', now)).rejects.toThrow('El plazo mínimo es 1 hora');
      await expect(service.setAccessUntil(['PEDA-1'], 'mañana', now)).rejects.toThrow('Esa fecha no es válida');
      await expect(service.setAccessUntil([], null, now)).rejects.toThrow('Marca a quién');
    });
  });
});

// Hallazgo n.º 94: quitar un digitador pide el código de seguridad en su pantalla, pero desde Credenciales se quitaba sin él
describe('quitar una cuenta desde Credenciales', () => {
  it('a un digitador no: se quita en Cargas › Digitadores, con el código; a los demás sí', async () => {
    const usersRepo = mockRepository<User>();
    const remove = vi.fn(async (u: User) => u);
    (usersRepo as unknown as { remove: unknown }).remove = remove;
    const service = new UsersService(usersRepo, mockRepository<Person>());
    vi.mocked(usersRepo.findOneBy).mockResolvedValue({ personCedula: 'D1', role: 'digitador' } as User);
    await expect(service.deleteFromCredentials('D1')).rejects.toThrow('Cargas › Digitadores');
    expect(remove).not.toHaveBeenCalled();
    const ped = { personCedula: 'P1', role: 'pedagogo' } as User;
    vi.mocked(usersRepo.findOneBy).mockResolvedValue(ped);
    await expect(service.deleteFromCredentials('P1')).resolves.toMatchObject({ deleted: true });
  });
});
