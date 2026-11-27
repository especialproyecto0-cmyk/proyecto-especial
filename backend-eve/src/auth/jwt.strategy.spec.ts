import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  JwtStrategy,
  SUSPENDED_MESSAGE,
  PASSWORD_CHANGED_MESSAGE,
  EXPIRED_MESSAGE,
  SUPERADMIN_SESSION_CLOSED,
} from './jwt.strategy.js';
import type { UsersService } from '../users/users.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

// La revisión que corre en CADA petición: cuenta borrada, suspendida o con la
// contraseña cambiada → afuera en el siguiente clic.
// platform: el Super Admin (public.platform_admins), para su pase y el de soporte
function strategy(
  account: {
    suspendedAt: Date | null;
    sessionVersion: number;
    accessUntil?: Date | null;
  } | null,
  platform: { id?: number; username: string; sessionVersion: number } | null = {
    id: 1,
    username: 'jorge.super',
    sessionVersion: 4,
  },
  accountId = 7,
) {
  // La cuenta de la base: con su número (el del pase es sub)
  const usersService = {
    sessionState: vi.fn().mockResolvedValue(account && { id: accountId, ...account }),
  } as unknown as UsersService;
  const tenancy = {
    currentCampaignId: () => 1,
    findCampaign: () => ({ id: 1, active: true }),
    findCampaignFresh: () => Promise.resolve({ id: 1, active: true }),
  } as unknown as TenancyService;
  const dataSource = {
    getRepository: () => ({
      findOne: ({ where }: { where: { username: string } }) =>
        Promise.resolve(
          platform && where.username === platform.username ? platform : null,
        ),
    }),
  } as unknown as DataSource;
  return new JwtStrategy(usersService, tenancy, dataSource);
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
        isv: 4,
        isid: 'sesion-del-super',
      }),
    ).resolves.toMatchObject({
      impersonatedBy: 'jorge.super',
    });
  });

  it('el soporte se cierra cuando el Super Admin cierra sus sesiones (o es de antes)', async () => {
    const support = { ...payload, role: 'admin', imp: 'jorge.super' };
    const open = strategy({ suspendedAt: null, sessionVersion: 5 });
    await expect(open.validate({ ...support, isv: 3 })).rejects.toThrow(
      SUPERADMIN_SESSION_CLOSED,
    );
    await expect(open.validate(support)).rejects.toThrow(
      SUPERADMIN_SESSION_CLOSED,
    );
  });

  it('Super Admin: solo con el pase de la verificación en dos pasos y su sesión abierta', async () => {
    const superadmin = { sub: 1, username: 'jorge.super', role: 'superadmin', sid: 'sesion-del-super' };
    const s = strategy(null);
    await expect(
      s.validate({ ...superadmin, mfa: true, sv: 4 }),
    ).resolves.toMatchObject({ role: 'superadmin', campaignId: null });
    // Sin su sesión (sid) no sirve, aunque esté bien firmado (hallazgo n.º 26)
    await expect(
      s.validate({ sub: 1, username: 'jorge.super', role: 'superadmin', mfa: true, sv: 4 }),
    ).rejects.toThrow(SUPERADMIN_SESSION_CLOSED);
    // Un pase de antes de la verificación (sin mfa), o de una sesión cerrada
    await expect(s.validate({ ...superadmin, sv: 4 })).rejects.toThrow(
      SUPERADMIN_SESSION_CLOSED,
    );
    await expect(
      s.validate({ ...superadmin, mfa: true, sv: 3 }),
    ).rejects.toThrow(SUPERADMIN_SESSION_CLOSED);
    await expect(
      strategy(null, null).validate({ ...superadmin, mfa: true, sv: 4 }),
    ).rejects.toThrow('Tu acceso fue revocado');
  });

  it('el pase corto (solo para escribir el código) no sirve para entrar', async () => {
    await expect(
      strategy(null).validate({
        sub: 1,
        username: 'jorge.super',
        purpose: '2fa',
        step: 'code',
      }),
    ).rejects.toThrow('Vuelve a iniciar sesión');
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

// Hallazgo n.º 30: el pase se reconoce por la cuenta (su número), no solo por el usuario
describe('JwtStrategy.validate: la misma cuenta', () => {
  it('si la cuenta se eliminó y hay otra con el mismo usuario, el pase de la vieja no sirve', async () => {
    const otherAccount = strategy({ suspendedAt: null, sessionVersion: 0 }, undefined, 8);
    await expect(otherAccount.validate({ ...payload, sv: 0 })).rejects.toThrow('Tu acceso fue revocado');
    // La misma cuenta, sí (aunque el número venga como texto)
    await expect(strategy({ suspendedAt: null, sessionVersion: 0 }).validate({ ...payload, sub: '7', sv: 0 })).resolves.toMatchObject({
      username: 'bladimir',
    });
    // Un pase sin número de cuenta no sirve
    const { sub: _sub, ...noSub } = payload;
    await expect(strategy({ suspendedAt: null, sessionVersion: 0 }).validate({ ...noSub, sv: 0 })).rejects.toThrow('Tu acceso fue revocado');
  });

  it('el del Super Admin: también por su número', async () => {
    const superadmin = { sub: 2, username: 'jorge.super', role: 'superadmin', mfa: true, sv: 4, sid: 'sesion' };
    await expect(strategy(null).validate(superadmin)).rejects.toThrow('Tu acceso fue revocado');
  });
});
