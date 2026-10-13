import { describe, it, expect, vi } from 'vitest';
import * as bcrypt from 'bcrypt';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import { UsersService } from '../users/users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

describe('AuthService', () => {
  it('should be defined', () => {
    const service = new AuthService(
      {} as unknown as UsersService,
      {} as unknown as JwtService,
      mockRepository<Leader>(),
      mockRepository<Coordinator>(),
      {} as unknown as TenancyService,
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
});
