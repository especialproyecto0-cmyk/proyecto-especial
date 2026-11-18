import { describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { AdminTwoFactorService, ADMIN_TICKET } from './admin-two-factor.service.js';
import { codeAt, newSecret, stepAt } from './totp.js';
import { seal } from './secret-box.js';

// Una base de mentira: guarda la fila de dos pasos y los equipos de confianza en memoria
function fakeDb() {
  const state: { row: Record<string, unknown> | null } = { row: null };
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('SELECT "userId", "totpSecret"')) return state.row ? [state.row] : [];
    if (sql.includes('INSERT INTO') && sql.includes('admin_two_factor')) {
      state.row = { ...(state.row ?? { userId: params[0], totpSecret: null, enabledAt: null, totpLastStep: null, recoveryCodes: [] }), totpPendingSecret: params[1] };
      return [];
    }
    if (sql.includes('SET "totpSecret" = "totpPendingSecret"')) {
      state.row = { ...state.row!, totpSecret: state.row!.totpPendingSecret, totpPendingSecret: null, enabledAt: state.row!.enabledAt ?? new Date(), totpLastStep: params[1], recoveryCodes: params[2] ? JSON.parse(params[2] as string) : state.row!.recoveryCodes };
      return [];
    }
    if (sql.includes('SET "totpLastStep" = $2')) {
      const last = state.row!.totpLastStep as number | null;
      if (last !== null && last >= (params[1] as number)) return [[], 0];
      state.row = { ...state.row!, totpLastStep: params[1] };
      return [[{ userId: params[0] }], 1];
    }
    return [];
  };
  return { state, main: { query } as never };
}

const jwt = new JwtService({ secret: 'prueba' });
const campaign = { id: 7, adminTwoFactor: true } as never;
const admin = { id: 3, username: 'ana.admin', role: 'admin' };

describe('Verificación en dos pasos del Admin de campaña', () => {
  it('solo la pide al Admin y con la campaña prendida', () => {
    const { main } = fakeDb();
    const s = new AdminTwoFactorService(main, jwt);
    expect(s.required({ adminTwoFactor: true } as never, 'admin')).toBe(true);
    expect(s.required({ adminTwoFactor: true } as never, 'supervisor')).toBe(false);
    expect(s.required({ adminTwoFactor: false } as never, 'admin')).toBe(false);
  });

  it('sin activarla: pase corto para activarla; apagada en la campaña: entra directo', async () => {
    const { main } = fakeDb();
    const s = new AdminTwoFactorService(main, jwt);
    expect(await s.afterPassword({ id: 7, adminTwoFactor: false } as never, admin)).toBeNull();
    const r = await s.afterPassword(campaign, admin);
    expect(r).toMatchObject({ twoFactor: 'setup', who: 'admin' });
    expect(s.isAdminTicket(r!.ticket)).toBe(true);
    expect(jwt.decode(r!.ticket)).toMatchObject({ purpose: ADMIN_TICKET, cid: 7, sub: 3, step: 'setup' });
  });

  it('la activa con el primer código, después entra con el código y un código vale una sola vez', async () => {
    const { main, state } = fakeDb();
    const s = new AdminTwoFactorService(main, jwt);
    const setup = await s.afterPassword(campaign, admin);
    await s.setupStart(setup!.ticket);
    // El QR guarda la clave cifrada: la usamos para calcular el código como la app
    const secret = newSecret();
    state.row = { ...state.row!, totpPendingSecret: seal(secret) };
    // La ventana de 30 s se toma una sola vez: si se volviera a calcular y justo cambiara,
    // «el mismo código» sería otro, todavía sin usar, y la prueba fallaría de vez en cuando
    const step = stepAt();
    const done = await s.setupConfirm(setup!.ticket, codeAt(secret, step));
    expect(done.recoveryCodes).toHaveLength(10);
    expect(state.row!.enabledAt).toBeTruthy();

    const login = await s.afterPassword(campaign, admin);
    expect(login).toMatchObject({ twoFactor: 'code' });
    // El mismo código de la activación ya no sirve
    await expect(s.loginWithCode(login!.ticket, codeAt(secret, step))).rejects.toThrow();
    const next = codeAt(secret, step + 1);
    const r = await s.loginWithCode(login!.ticket, next);
    expect(r).toMatchObject({ cid: 7, userId: 3, usedRecovery: false });
  });

  it('el pase corto del Super Admin no es el del Admin', () => {
    const { main } = fakeDb();
    const s = new AdminTwoFactorService(main, jwt);
    expect(s.isAdminTicket(jwt.sign({ sub: 1, purpose: '2fa', step: 'code' }))).toBe(false);
    expect(s.isAdminTicket(undefined)).toBe(false);
  });
});
