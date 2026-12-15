import { describe, it, expect, vi } from 'vitest';
import * as bcrypt from 'bcrypt';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService, CAMPAIGN_SUSPENDED } from './auth.service.js';
import { forgetCheckTimes } from './login-pace.js';
import { UsersService } from '../users/users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import {
  InMemoryLoginAttempts,
  LoginAttempts,
  MAX_CONNECTION_FAILURES,
} from './login-attempts.service.js';
import { TwoFactorService } from './two-factor.service.js';

describe('AuthService', () => {
  it('should be defined', () => {
    const service = new AuthService(
      {} as unknown as UsersService,
      {} as unknown as JwtService,
      mockRepository<Leader>(),
      mockRepository<Coordinator>(),
      {} as unknown as TenancyService,
      {} as unknown as TwoFactorService,
    );
    expect(service).toBeDefined();
  });

  describe('login con la cuenta suspendida', () => {
    async function login(
      password: string,
      suspendedAt: Date | null,
      accessUntil: Date | null = null,
    ) {
      const user = {
        id: 7,
        username: 'bladimir',
        role: 'pedagogo',
        personCedula: 'PED-1',
        passwordHash: await bcrypt.hash('clave', 4),
        suspendedAt,
        sessionVersion: 3,
        accessUntil,
        person: {},
      };
      const sign = vi.fn().mockReturnValue('token');
      const service = new AuthService(
        {
          findByUsername: vi.fn().mockResolvedValue(user),
        } as unknown as UsersService,
        { sign } as unknown as JwtService,
        mockRepository<Leader>(),
        mockRepository<Coordinator>(),
        {
          locateUsername: vi.fn().mockResolvedValue({
            kind: 'campaign',
            campaign: { id: 1, active: true, name: 'C', type: 'x' },
          }),
          run: (_id: number, fn: () => unknown) => fn(),
        } as unknown as TenancyService,
        {} as unknown as TwoFactorService,
      );
      return { result: service.login('bladimir', password), sign };
    }

    it('con la contraseña buena dice que está suspendida (403, la pantalla lo muestra tal cual)', async () => {
      const { result } = await login('clave', new Date());
      await expect(result).rejects.toThrow(ForbiddenException);
      await expect((await login('clave', new Date())).result).rejects.toThrow(
        'Tu cuenta está suspendida.',
      );
    });

    it('con la contraseña mala no revela que la cuenta existe', async () => {
      const { result } = await login('otra', new Date());
      await expect(result).rejects.toThrow(UnauthorizedException);
      await expect((await login('otra', new Date())).result).rejects.toThrow(
        'Usuario o contraseña incorrectos',
      );
    });

    it('activa entra, y el pase lleva su versión de sesión', async () => {
      const { result, sign } = await login('clave', null);
      await expect(result).resolves.toMatchObject({ access_token: 'token' });
      expect(sign).toHaveBeenCalledWith(expect.objectContaining({ sv: 3 }));
    });

    it('con el plazo vencido dice que el plazo terminó (403)', async () => {
      const { result } = await login(
        'clave',
        null,
        new Date(Date.now() - 60_000),
      );
      await expect(result).rejects.toThrow('Tu plazo de acceso terminó.');
    });
  });

  describe('verificación en dos pasos del Admin (punto 48)', () => {
    it('activarla al entrar queda en el Historial de lo delicado, sin los códigos', async () => {
      const record = vi.fn().mockResolvedValue(1);
      const adminTwoFactor = {
        isAdminTicket: () => true,
        setupConfirm: vi.fn().mockResolvedValue({ cid: 7, userId: 3, username: 'admin1', recoveryCodes: ['ABCD-1234', 'EFGH-5678'] }),
      };
      const svc = new AuthService(
        {} as unknown as UsersService,
        { sign: vi.fn() } as unknown as JwtService,
        mockRepository<Leader>(),
        mockRepository<Coordinator>(),
        {} as unknown as TenancyService,
        {} as unknown as TwoFactorService,
        undefined,
        undefined,
        adminTwoFactor as never,
        { record } as never,
      );
      vi.spyOn(svc as never, 'adminSession').mockResolvedValue({ access_token: 'pase' } as never);
      const done = await svc.setupConfirm('ticket', '123456', undefined, { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0' });
      expect(done).toEqual({ access_token: 'pase', recoveryCodes: ['ABCD-1234', 'EFGH-5678'] });
      expect(record).toHaveBeenCalledWith(
        { kind: 'cuenta', title: 'Activó la verificación en dos pasos', tags: ['Al entrar'] },
        { campaignId: 7, user: { username: 'admin1', role: 'admin', device: { device: 'computer', os: 'Windows', browser: 'Chrome', app: false } } },
      );
      expect(JSON.stringify(record.mock.calls)).not.toContain('ABCD-1234');
    });
  });

  describe('límite de intentos', () => {
    function service(location: unknown) {
      const attempts = new InMemoryLoginAttempts();
      const svc = new AuthService(
        {
          findByUsername: vi.fn().mockResolvedValue(null),
        } as unknown as UsersService,
        { sign: vi.fn() } as unknown as JwtService,
        mockRepository<Leader>(),
        mockRepository<Coordinator>(),
        {
          locateUsername: vi.fn().mockResolvedValue(location),
          run: (_id: number, fn: () => unknown) => fn(),
        } as unknown as TenancyService,
        new TwoFactorService(
          {} as never,
          { sign: () => 'pase-corto' } as unknown as JwtService,
        ),
        attempts as unknown as LoginAttempts,
      );
      return { svc, attempts };
    }

    it('Super Admin: la contraseña sola no da el pase; sigue la verificación en dos pasos', async () => {
      const admin = {
        id: 1,
        username: 'jorge.super',
        passwordHash: await bcrypt.hash('clave', 4),
        twoFactorEnabledAt: null,
      };
      const { svc } = service({ kind: 'platform', admin });
      const result = await svc.login('jorge.super', 'clave');
      expect(result).toEqual({ twoFactor: 'setup', ticket: 'pase-corto' });
      admin.twoFactorEnabledAt = new Date() as never;
      await expect(svc.login('jorge.super', 'clave')).resolves.toMatchObject({
        twoFactor: 'code',
      });
      await expect(svc.login('jorge.super', 'mala')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('un usuario que no existe responde igual (cuenta y avisa lo que queda)', async () => {
      const { svc } = service(null);
      for (let i = 0; i < 2; i++)
        await svc.login('nadie', 'x').catch(() => null);
      const err = await svc.login('nadie', 'x').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UnauthorizedException);
      expect((err as UnauthorizedException).getResponse()).toMatchObject({
        message: 'Usuario o contraseña incorrectos',
        attemptsLeft: 2,
      });
      await svc.login('nadie', 'x').catch(() => null);
      const paused = await svc.login('nadie', 'x').catch((e: unknown) => e);
      expect((paused as { getStatus(): number }).getStatus()).toBe(429);
    });

    it(`${MAX_CONNECTION_FAILURES} fallos desde la misma conexión, con usuarios distintos, la ponen en pausa`, async () => {
      const { svc } = service(null);
      const from = { key: 'ip:sede', mark: 'sede', route: 'afuera › interna' };
      for (let i = 0; i < MAX_CONNECTION_FAILURES - 1; i++)
        await expect(svc.login(`u${i}`, 'x', from)).rejects.toThrow(
          UnauthorizedException,
        );
      const paused = await svc
        .login('ultimo', 'x', from)
        .catch((e: unknown) => e);
      expect((paused as { getStatus(): number }).getStatus()).toBe(429);
    }, 60_000);

    it('campaña suspendida: con la clave mala dice lo de siempre (y cuenta); con la buena, que está suspendida (n.º 17)', async () => {
      const { svc, attempts } = service({
        kind: 'campaign',
        campaign: { id: 1, active: false },
      });
      const user = { id: 3, username: 'ana', role: 'leader', personCedula: '1', passwordHash: await bcrypt.hash('clave', 4), suspendedAt: null, accessUntil: null };
      (svc as unknown as { usersService: { findByUsername: unknown } }).usersService.findByUsername = vi.fn().mockResolvedValue(user);
      const wrong = await svc.login('ana', 'mala').catch((e: unknown) => e);
      expect(wrong).toBeInstanceOf(UnauthorizedException);
      expect((wrong as UnauthorizedException).getResponse()).toMatchObject({ message: 'Usuario o contraseña incorrectos', attemptsLeft: 4 });
      const right = await svc.login('ana', 'clave').catch((e: unknown) => e);
      expect(right).toBeInstanceOf(ForbiddenException);
      expect((right as ForbiddenException).message).toBe(CAMPAIGN_SUSPENDED);
      // Con la buena no queda en pausa (los intentos se borran)
      expect(await attempts.paused()).toEqual(new Map());
    });

    it('el que no existe tarda como uno que existe: espera lo de una revisión de clave, sin hacerla (n.º 17 y 66)', async () => {
      const { svc } = service(null);
      // Sin las medidas de las otras pruebas (sus claves se cifran con costo 4, más rápido que las de verdad, de 10)
      forgetCheckTimes();
      await svc.login('calentar', 'x').catch(() => null); // la primera vez se mide una revisión de mentira
      const t = performance.now();
      await svc.login('nadie', 'x').catch(() => null);
      expect(performance.now() - t).toBeGreaterThan(15);
    });
  });
});

// Hallazgo n.º 77: una clave que no era texto daba con el usuario del Super Admin un error distinto (500) al de los
// demás (401), y así se podía averiguar cuál era ese usuario
describe('la clave o el usuario que no son texto', () => {
  async function service(kind: 'platform' | 'campaign') {
    const passwordHash = await bcrypt.hash('clave', 4);
    const user = { id: 1, username: 'u', role: 'pedagogo', passwordHash, person: {} };
    return new AuthService(
      { findByUsername: vi.fn().mockResolvedValue(user) } as unknown as UsersService,
      {} as unknown as JwtService,
      mockRepository<Leader>(),
      mockRepository<Coordinator>(),
      {
        locateUsername: vi.fn(async (username: string) =>
          username !== 'u'
            ? null
            : kind === 'platform'
              ? { kind, admin: { username, passwordHash } }
              : { kind, campaign: { id: 1, active: true, name: 'C', type: 'x' } },
        ),
        run: (_id: number, fn: () => unknown) => fn(),
      } as unknown as TenancyService,
      {} as unknown as TwoFactorService,
    );
  }

  it('el Super Admin y una cuenta de campaña responden igual: usuario o contraseña incorrectos', async () => {
    forgetCheckTimes();
    for (const kind of ['platform', 'campaign'] as const) {
      const svc = await service(kind);
      // Cuatro: el quinto fallo seguido ya es la pausa de 15 minutos (también igual para todos)
      for (const password of [12345, { $ne: '' }, ['clave'], null])
        await expect(svc.login('u', password as unknown as string)).rejects.toThrow(UnauthorizedException);
      // Un usuario que no es texto es como uno que no existe
      await expect(svc.login({ u: 1 } as unknown as string, 'clave')).rejects.toThrow(UnauthorizedException);
    }
  }, 20_000);
});
