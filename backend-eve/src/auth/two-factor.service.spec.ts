import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { DataSource } from 'typeorm';
import { PlatformAdmin } from '../tenancy/platform-admin.entity.js';
import { resetTwoFactorIfAsked } from '../tenancy/tenancy.bootstrap.js';
import {
  InMemoryLoginAttempts,
  LoginAttempts,
  LoginPausedException,
} from './login-attempts.service.js';
import {
  KEY_CHANGED,
  TwoFactorService,
  WRONG_CODE,
} from './two-factor.service.js';
import { base32Decode, codeAt, stepAt } from './totp.js';

// La base de la cuenta del Super Admin, en memoria: lo justo que usa el servicio
function fakeMain(admin: PlatformAdmin) {
  const repo = {
    findOneBy: (where: Partial<PlatformAdmin>) =>
      Promise.resolve(
        Object.entries(where).every(
          ([k, v]) => admin[k as keyof PlatformAdmin] === v,
        )
          ? admin
          : null,
      ),
    update: (_id: number, patch: Partial<PlatformAdmin>) => {
      Object.assign(admin, patch);
      return Promise.resolve();
    },
    save: (row: PlatformAdmin) => Promise.resolve(Object.assign(admin, row)),
    // useStep y useRecovery: el UPDATE solo pasa si sigue sin usarse
    createQueryBuilder: () => {
      let patch: Partial<PlatformAdmin> = {};
      let params: { step?: number; used?: string } = {};
      const qb = {
        update: () => qb,
        set: (p: Partial<PlatformAdmin>) => ((patch = p), qb),
        where: () => qb,
        andWhere: (_sql: string, p: typeof params) => ((params = p), qb),
        execute: () => {
          const free =
            params.step !== undefined
              ? admin.totpLastStep === null || admin.totpLastStep < params.step
              : (JSON.parse(params.used!) as string[]).every((h) =>
                  admin.recoveryCodes.includes(h),
                );
          if (free) Object.assign(admin, patch);
          return Promise.resolve({ affected: free ? 1 : 0 });
        },
      };
      return qb;
    },
  };
  return { getRepository: () => repo } as unknown as DataSource;
}

const jwt = new JwtService({
  secret: 'prueba',
  signOptions: { expiresIn: '8h' },
});
const T0 = new Date('2026-10-31T15:00:10Z').getTime();

function setup() {
  const admin = Object.assign(new PlatformAdmin(), {
    id: 1,
    username: 'jorge.super',
    name: 'Super Admin',
    passwordHash: 'x',
    totpSecret: null,
    totpPendingSecret: null,
    twoFactorEnabledAt: null,
    totpLastStep: null,
    recoveryCodes: [],
    sessionVersion: 0,
    twoFactorResetMark: null,
  });
  const attempts = new InMemoryLoginAttempts();
  const service = new TwoFactorService(
    fakeMain(admin),
    jwt,
    attempts as unknown as LoginAttempts,
  );
  return { admin, service };
}

// La clave que sale para el QR, sin los espacios
const plain = (grouped: string) => grouped.replace(/ /g, '');
const codeNow = (secret: string, offsetSteps = 0) =>
  codeAt(secret, stepAt() + offsetSteps);

// Activada, con la clave en la mano y los códigos de respaldo
async function activated() {
  const built = setup();
  const { ticket } = built.service.afterPassword(built.admin);
  const { secret } = await built.service.setupStart(ticket);
  const done = await built.service.setupConfirm(ticket, codeNow(plain(secret)));
  vi.setSystemTime(T0 + 30_000); // el siguiente código
  return { ...built, secret: plain(secret), done };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

describe('Verificación en dos pasos: activarla al entrar', () => {
  it('sin activarla, la contraseña buena no da el pase: lleva a activarla', async () => {
    const { admin, service } = setup();
    const after = service.afterPassword(admin);
    expect(after.twoFactor).toBe('setup');
    expect(after).not.toHaveProperty('access_token');
    // Ese pase corto no sirve para escribir un código
    await expect(service.loginWithCode(after.ticket, '123456')).rejects.toThrow(
      'Vuelve a escribir tu usuario y contraseña',
    );
  });

  it('con el primer código de la app queda activa: pase verificado y 10 códigos de respaldo', async () => {
    const { admin, service } = setup();
    const { ticket } = service.afterPassword(admin);
    const start = await service.setupStart(ticket);
    expect(start.otpauthUrl).toContain(
      'otpauth://totp/EVE%3Ajorge.super?secret=',
    );
    expect(base32Decode(plain(start.secret))).toHaveLength(20);
    // La clave no queda a la vista en la base
    expect(admin.totpPendingSecret).not.toContain(plain(start.secret));

    const wrong = await service
      .setupConfirm(ticket, '000000')
      .catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(UnauthorizedException);
    expect((wrong as UnauthorizedException).getResponse()).toMatchObject({
      message: expect.stringContaining('Revisa que sea el de EVE'),
      attemptsLeft: 4,
    });

    const done = await service.setupConfirm(
      ticket,
      codeNow(plain(start.secret)),
    );
    expect(done.recoveryCodes).toHaveLength(10);
    expect(jwt.verify(done.access_token)).toMatchObject({
      role: 'superadmin',
      mfa: true,
      sv: 1,
    });
    expect(admin.twoFactorEnabledAt).toBeInstanceOf(Date);
    expect(admin.recoveryCodes).toHaveLength(10);
    expect(admin.recoveryCodes.join()).not.toContain(
      done.recoveryCodes[0].replace('-', ''),
    );
    // Ya activa: el pase de activar no sirve otra vez
    await expect(service.setupStart(ticket)).rejects.toThrow('ya está activa');
  });
});

describe('Verificación en dos pasos: entrar', () => {
  it('con el código de la app entra; el mismo código no sirve dos veces', async () => {
    const { admin, service, secret } = await activated();
    const after = service.afterPassword(admin);
    expect(after.twoFactor).toBe('code');
    const code = codeNow(secret);
    const ok = await service.loginWithCode(after.ticket, code);
    expect(jwt.verify(ok.access_token)).toMatchObject({ mfa: true, sv: 1 });
    expect(ok).not.toHaveProperty('recoveryLeft');
    await expect(service.loginWithCode(after.ticket, code)).rejects.toThrow(
      WRONG_CODE,
    );
  });

  it('un código de respaldo sirve una sola vez y dice cuántos quedan', async () => {
    const { admin, service, done } = await activated();
    const { ticket } = service.afterPassword(admin);
    const backup = done.recoveryCodes[3].toLowerCase().replace('-', ' ');
    expect(await service.loginWithCode(ticket, backup)).toMatchObject({
      recoveryLeft: 9,
    });
    await expect(service.loginWithCode(ticket, backup)).rejects.toThrow(
      WRONG_CODE,
    );
  });

  it('5 códigos malos y queda en pausa, aunque la contraseña se escriba bien otra vez', async () => {
    const { admin, service, secret } = await activated();
    const { ticket } = service.afterPassword(admin);
    for (let i = 0; i < 4; i++)
      await service.loginWithCode(ticket, '111111').catch(() => null);
    const fifth = await service
      .loginWithCode(ticket, '111111')
      .catch((e: unknown) => e);
    expect(fifth).toBeInstanceOf(LoginPausedException);
    const again = service.afterPassword(admin);
    await expect(
      service.loginWithCode(again.ticket, codeNow(secret)),
    ).rejects.toBeInstanceOf(LoginPausedException);
  });

  it('el pase corto vence a los 10 minutos', async () => {
    const { admin, service, secret } = await activated();
    const { ticket } = service.afterPassword(admin);
    vi.setSystemTime(T0 + 11 * 60_000);
    await expect(
      service.loginWithCode(ticket, codeNow(secret)),
    ).rejects.toThrow('Pasaron más de 10 minutos');
  });

  it('si cambió la llave del servidor lo explica, y un código de respaldo igual sirve', async () => {
    const { admin, service, done } = await activated();
    vi.stubEnv('SUPERADMIN_2FA_KEY', 'otra-llave');
    try {
      const { ticket } = service.afterPassword(admin);
      const err = await service
        .loginWithCode(ticket, '123456')
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as Error).message).toBe(KEY_CHANGED);
      await expect(
        service.loginWithCode(ticket, done.recoveryCodes[0]),
      ).resolves.toMatchObject({
        recoveryLeft: 9,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('Super Admin › Seguridad', () => {
  it('dice desde cuándo está activa y cuántos códigos quedan', async () => {
    const { service } = await activated();
    expect(await service.status('jorge.super')).toMatchObject({
      recoveryLeft: 10,
      recoveryTotal: 10,
    });
  });

  it('un código malo es un 400 (no lo saca de la app)', async () => {
    const { service } = await activated();
    const err = await service
      .closeOtherSessions('jorge.super', '000000')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).getResponse()).toMatchObject({
      message: WRONG_CODE,
      attemptsLeft: 4,
    });
  });

  it('«Cerrar mis otras sesiones»: pase nuevo para este equipo; los de antes no sirven', async () => {
    const { admin, service, secret } = await activated();
    const fresh = await service.closeOtherSessions(
      'jorge.super',
      codeNow(secret),
    );
    expect(admin.sessionVersion).toBe(2);
    expect(jwt.verify(fresh.access_token)).toMatchObject({ sv: 2, mfa: true });
  });

  it('códigos nuevos: los de antes dejan de servir', async () => {
    const { admin, service, secret, done } = await activated();
    const renewed = await service.newCodes('jorge.super', codeNow(secret));
    expect(renewed.recoveryCodes).toHaveLength(10);
    expect(admin.sessionVersion).toBe(2);
    const { ticket } = service.afterPassword(admin);
    await expect(
      service.loginWithCode(ticket, done.recoveryCodes[0]),
    ).rejects.toThrow(WRONG_CODE);
    await expect(
      service.loginWithCode(ticket, renewed.recoveryCodes[0]),
    ).resolves.toMatchObject({
      recoveryLeft: 9,
    });
  });

  it('cambiar de celular: con el código de ahora, luego el del celular nuevo; el viejo deja de servir', async () => {
    const { admin, service, secret } = await activated();
    const next = await service.changePhoneStart('jorge.super', codeNow(secret));
    await expect(
      service.changePhoneConfirm('jorge.super', codeNow(secret, 1)),
    ).rejects.toBeInstanceOf(BadRequestException);
    const fresh = await service.changePhoneConfirm(
      'jorge.super',
      codeNow(plain(next.secret)),
    );
    expect(jwt.verify(fresh.access_token)).toMatchObject({ sv: 2 });
    expect(admin.recoveryCodes).toHaveLength(10);
    vi.setSystemTime(T0 + 90_000);
    const { ticket } = service.afterPassword(admin);
    await expect(
      service.loginWithCode(ticket, codeNow(secret)),
    ).rejects.toThrow(WRONG_CODE);
    await expect(
      service.loginWithCode(ticket, codeNow(plain(next.secret))),
    ).resolves.toHaveProperty('access_token');
  });
});

describe('Apagarla desde Railway (SUPERADMIN_2FA_RESET)', () => {
  it('la apaga una sola vez por valor y cierra las sesiones; al entrar se pide activarla', async () => {
    const { admin, service } = await activated();
    const repo = fakeMain(admin).getRepository(PlatformAdmin);
    expect(await resetTwoFactorIfAsked(repo, admin, '2026-10-31')).toBe(true);
    expect(admin).toMatchObject({
      totpSecret: null,
      twoFactorEnabledAt: null,
      recoveryCodes: [],
      sessionVersion: 2,
    });
    expect(service.afterPassword(admin).twoFactor).toBe('setup');
    // La variable se quedó puesta: en el siguiente reinicio no la vuelve a apagar
    expect(await resetTwoFactorIfAsked(repo, admin, '2026-10-31')).toBe(false);
    expect(await resetTwoFactorIfAsked(repo, admin, '')).toBe(false);
  });
});
