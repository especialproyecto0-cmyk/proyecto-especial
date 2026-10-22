import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  JwtStrategy,
  SUSPENDED_MESSAGE,
  PASSWORD_CHANGED_MESSAGE,
  EXPIRED_MESSAGE,
} from './jwt.strategy.js';
import type { UsersService } from '../users/users.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

// La revisión que corre en CADA petición: cuenta borrada, suspendida o con la
// contraseña cambiada → afuera en el siguiente clic.
function strategy(
  account: { suspendedAt: Date | null; sessionVersion: number } | null,
) {
  const usersService = {
    sessionState: vi.fn().mockResolvedValue(account),
  } as unknown as UsersService;
  const tenancy = {
    currentCampaignId: () => 1,
    findCampaign: () => ({ id: 1, active: true }),
    findCampaignFresh: () => Promise.resolve({ id: 1, active: true }),
  } as unknown as TenancyService;
  return new JwtStrategy(usersService, tenancy, {} as DataSource);
}
const payload = {
  sub: 7,
  username: 'bladimir',
  role: 'pedagogo',
  personCedula: 'PED-1',
  cid: 1,
};

describe('JwtStrategy.validate', () => {
  it('deja pasar a quien sigue igual', async () => {
    await expect(
      strategy({ suspendedAt: null, sessionVersion: 2 }).validate({
        ...payload,
        sv: 2,
      }),
    ).resolves.toMatchObject({ username: 'bladimir' });
  });

  it('los pases de antes (sin sv) siguen sirviendo mientras no le cambien la contraseña', async () => {
    await expect(
      strategy({ suspendedAt: null, sessionVersion: 0 }).validate(payload),
    ).resolves.toMatchObject({ role: 'pedagogo' });
  });

  it('con la contraseña cambiada, afuera', async () => {
    await expect(
      strategy({ suspendedAt: null, sessionVersion: 3 }).validate({
        ...payload,
        sv: 2,
      }),
    ).rejects.toThrow(PASSWORD_CHANGED_MESSAGE);
  });

  it('suspendido, afuera', async () => {
    await expect(
      strategy({ suspendedAt: new Date(), sessionVersion: 3 }).validate({
        ...payload,
        sv: 3,
      }),
    ).rejects.toThrow(SUSPENDED_MESSAGE);
  });

  it('sin cuenta, afuera', async () => {
    await expect(
      strategy(null).validate({ ...payload, sv: 0 }),
    ).rejects.toThrow('Tu acceso fue revocado');
  });

  it('el Super Admin dando soporte (imp) entra igual', async () => {
    await expect(
      strategy({ suspendedAt: null, sessionVersion: 5 }).validate({
        ...payload,
        role: 'admin',
        imp: 'jorge.super',
      }),
    ).resolves.toMatchObject({
      impersonatedBy: 'jorge.super',
    });
  });

  it('con el plazo vencido, afuera; con plazo vigente pasa y la app recibe la fecha', async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3_600_000);
    await expect(
      strategy({
        suspendedAt: null,
        sessionVersion: 0,
        accessUntil: past,
      }).validate(payload),
    ).rejects.toThrow(EXPIRED_MESSAGE);
    await expect(
      strategy({
        suspendedAt: null,
        sessionVersion: 0,
        accessUntil: future,
      }).validate(payload),
    ).resolves.toMatchObject({
      accessUntil: future,
    });
  });
});
