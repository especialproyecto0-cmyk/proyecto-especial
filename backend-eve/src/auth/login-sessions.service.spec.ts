import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  CLOSE_HERE,
  LoginSessions,
  SESSION_ENDED,
  isSessionId,
  sessionClosedMessage,
  tracksSessions,
} from './login-sessions.service.js';
import { describeDevice } from './session-device.js';
import { JwtStrategy, SESSION_ENDED_MESSAGE, SUPERADMIN_SESSION_CLOSED } from './jwt.strategy.js';
import type { UsersService } from '../users/users.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';

const SID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const OTHER = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
// De quién es la sesión (y hasta cuándo dura)
const ANA = { username: 'ana.admin', campaignId: 1 };
const LATER = new Date('2999-01-01T00:00:00Z');

// La base, de mentiras: responde la fila de la sesión y anota cada consulta
function sessions(row: Record<string, unknown> | undefined) {
  const query = vi.fn((sql: string) => Promise.resolve(sql.startsWith('SELECT') ? (row ? [row] : []) : [[], 1]));
  return { service: new LoginSessions({ query } as unknown as DataSource), query };
}

describe('Sesiones abiertas: quién las tiene', () => {
  it('admin, supervisor, visor y Super Admin; los de campo no', () => {
    expect(['admin', 'supervisor', 'viewer', 'superadmin'].every(tracksSessions)).toBe(true);
    expect(['coordinator', 'leader', 'digitador', 'ayudante', 'llamador', 'pedagogo', 'reviewer'].some(tracksSessions)).toBe(false);
  });
});

describe('Sesiones abiertas: el equipo', () => {
  const cases: Array<[string, boolean, ReturnType<typeof describeDevice>]> = [
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
      false,
      { device: 'computer', os: 'Windows', browser: 'Chrome', app: false },
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0',
      false,
      { device: 'computer', os: 'Windows', browser: 'Edge', app: false },
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
      true,
      { device: 'phone', os: 'Android', browser: 'Chrome', app: true },
    ],
    [
      'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-A325M) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
      false,
      { device: 'phone', os: 'Android', browser: 'Samsung Internet', app: false },
    ],
    [
      'Mozilla/5.0 (Linux; Android 13; Tab S8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
      false,
      { device: 'tablet', os: 'Android', browser: 'Chrome', app: false },
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      false,
      { device: 'phone', os: 'iPhone', browser: 'Safari', app: false },
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1',
      false,
      { device: 'phone', os: 'iPhone', browser: 'Chrome', app: false },
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      false,
      { device: 'computer', os: 'macOS', browser: 'Safari', app: false },
    ],
    [
      'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0',
      false,
      { device: 'computer', os: 'Linux', browser: 'Firefox', app: false },
    ],
  ];
  for (const [ua, app, expected] of cases) {
    it(`${expected.os} · ${expected.browser}${app ? ' · app' : ''}`, () => {
      expect(describeDevice(ua, app)).toEqual(expected);
    });
  }

  it('sin navegador conocido: un computador sin más datos; «app» solo si viene true', () => {
    expect(describeDevice(undefined, 'sí')).toEqual({ device: 'computer', os: null, browser: null, app: false });
  });
});

describe('Sesiones abiertas: el equipo que se cerró', () => {
  it('le dice qué hacer según quién es', () => {
    expect(sessionClosedMessage('admin')).toBe(
      'Tu sesión en este equipo se cerró desde otro equipo. Si no fuiste tú, cambia tu contraseña cuanto antes (en Credenciales).',
    );
    expect(sessionClosedMessage('supervisor')).toMatch(/pídele al admin una contraseña nueva/);
    expect(sessionClosedMessage('viewer')).toMatch(/pídele al admin una contraseña nueva/);
    expect(sessionClosedMessage('superadmin')).toMatch(/cambia tu contraseña en Railway/);
  });

  it('cerrada desde otro equipo: afuera, con ese aviso', async () => {
    const { service } = sessions({ ...ANA, closedAt: new Date(), closedHow: 'other', lastSeenAt: new Date(), expiresAt: LATER });
    await expect(service.assertOpen(SID, 'admin', ANA)).rejects.toThrow(sessionClosedMessage('admin'));
  });

  it('salió con «Cerrar sesión», o ya no está: el aviso de siempre', async () => {
    await expect(
      sessions({ ...ANA, closedAt: new Date(), closedHow: 'logout', lastSeenAt: new Date(), expiresAt: LATER }).service.assertOpen(SID, 'admin', ANA),
    ).rejects.toThrow(SESSION_ENDED);
    await expect(sessions(undefined).service.assertOpen(SID, 'viewer', ANA)).rejects.toThrow(SESSION_ENDED);
    await expect(sessions(undefined).service.assertOpen('no-es-un-id', 'viewer', ANA)).rejects.toThrow(SESSION_ENDED);
  });

  it('de otra cuenta o de otra campaña: no sirve (hallazgo n.º 33)', async () => {
    const open = { closedAt: null, closedHow: null, lastSeenAt: new Date(), expiresAt: LATER };
    await expect(sessions({ ...open, ...ANA }).service.assertOpen(SID, 'admin', { username: 'otra.admin', campaignId: 1 })).rejects.toThrow(
      SESSION_ENDED,
    );
    await expect(sessions({ ...open, ...ANA }).service.assertOpen(SID, 'admin', { username: 'ana.admin', campaignId: 2 })).rejects.toThrow(
      SESSION_ENDED,
    );
    // La del Super Admin (sin campaña) no sirve para una cuenta de campaña, ni al revés
    await expect(sessions({ ...open, username: 'ana.admin', campaignId: null }).service.assertOpen(SID, 'admin', ANA)).rejects.toThrow(SESSION_ENDED);
    await expect(
      sessions({ ...open, ...ANA }).service.assertOpen(SID, 'superadmin', { username: 'ana.admin', campaignId: null }),
    ).rejects.toThrow(SESSION_ENDED);
    // La misma cuenta y campaña (la base devuelve el número de la campaña): sí
    await expect(sessions({ ...open, username: 'ana.admin', campaignId: '1' }).service.assertOpen(SID, 'admin', ANA)).resolves.toBeUndefined();
  });

  it('vencida (pasaron sus 8 horas), aunque no se haya cerrado: no sirve (hallazgo n.º 32)', async () => {
    const now = new Date('2026-11-02T15:00:00Z');
    const row = { ...ANA, closedAt: null, closedHow: null, lastSeenAt: now };
    await expect(sessions({ ...row, expiresAt: now }).service.assertOpen(SID, 'admin', ANA, now)).rejects.toThrow(SESSION_ENDED);
    await expect(
      sessions({ ...row, expiresAt: new Date(now.getTime() + 1000) }).service.assertOpen(SID, 'admin', ANA, now),
    ).resolves.toBeUndefined();
  });

  it('abierta: sigue, y anota el uso como mucho una vez por minuto', async () => {
    const now = new Date('2026-11-02T15:00:00Z');
    const fresh = sessions({ ...ANA, closedAt: null, closedHow: null, lastSeenAt: new Date(now.getTime() - 30_000), expiresAt: LATER });
    await fresh.service.assertOpen(SID, 'admin', ANA, now);
    expect(fresh.query).toHaveBeenCalledTimes(1);

    const stale = sessions({ ...ANA, closedAt: null, closedHow: null, lastSeenAt: new Date(now.getTime() - 61_000), expiresAt: LATER });
    await stale.service.assertOpen(SID, 'admin', ANA, now);
    expect(stale.query).toHaveBeenCalledTimes(2);
    expect(stale.query.mock.calls[1][0]).toMatch(/^UPDATE public.login_sessions SET "lastSeenAt"/);
  });
});

describe('Sesiones abiertas: cerrar', () => {
  const owner = { username: 'ana.admin', campaignId: 3 };

  it('la de este equipo no se cierra desde la lista (para eso, «Cerrar sesión»)', async () => {
    const { service, query } = sessions(undefined);
    await expect(service.close(owner, SID, SID)).rejects.toThrow(CLOSE_HERE);
    expect(query).not.toHaveBeenCalled();
  });

  it('otra: solo si es de la misma cuenta y campaña', async () => {
    const { service, query } = sessions(undefined);
    await expect(service.close(owner, OTHER, SID)).resolves.toEqual({ closed: 1 });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/username = \$2 AND "campaignId" IS NOT DISTINCT FROM \$3/);
    expect(params.slice(0, 3)).toEqual([OTHER, 'ana.admin', 3]);
  });

  it('un id que no es de una sesión: «ya no está abierta», sin ir a la base', async () => {
    const { service, query } = sessions(undefined);
    await expect(service.close(owner, "1' OR '1'='1", SID)).rejects.toThrow('Esa sesión ya no está abierta.');
    expect(query).not.toHaveBeenCalled();
    expect(isSessionId(SID)).toBe(true);
  });

  it('«Cerrar sesión» con un pase sin sid (de antes): no hace nada', async () => {
    const { service, query } = sessions(undefined);
    await expect(service.logout(null)).resolves.toEqual({ closed: 0 });
    expect(query).not.toHaveBeenCalled();
  });
});

// Hallazgo n.º 46: «Cerrar las otras» también cierra las vencidas (sin contarlas), así dejan de recibir avisos
describe('Sesiones abiertas: cerrar las otras', () => {
  it('cierra las abiertas (las cuenta) y también las vencidas sin cerrar', async () => {
    const { service, query } = sessions(undefined);
    const out = await service.closeOthers(ANA, SID, new Date('2026-11-27T12:00:00Z'));
    expect(out).toEqual({ closed: 1 });
    const sqls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqls).toHaveLength(2);
    expect(sqls[0]).toContain('"expiresAt" > $4');
    expect(sqls[1]).toContain('"expiresAt" <= $4');
    expect(query.mock.calls.every(([, params]) => (params as unknown[])[0] === 'ana.admin' && (params as unknown[])[2] === SID)).toBe(true);
  });
});

describe('Sesiones abiertas: en cada petición', () => {
  function strategy(assertOpen: (id: unknown, role: string, owner: unknown) => Promise<void>) {
    const usersService = {
      sessionState: vi.fn().mockResolvedValue({ id: 1, suspendedAt: null, sessionVersion: 2 }),
    } as unknown as UsersService;
    const tenancy = {
      currentCampaignId: () => 1,
      findCampaignFresh: () => Promise.resolve({ id: 1, active: true }),
    } as unknown as TenancyService;
    const dataSource = {
      getRepository: () => ({ findOne: () => Promise.resolve({ id: 1, sessionVersion: 4 }) }),
    } as unknown as DataSource;
    return new JwtStrategy(usersService, tenancy, dataSource, { assertOpen } as unknown as LoginSessions);
  }
  const admin = { sub: 1, username: 'ana.admin', role: 'admin', personCedula: '1', cid: 1, sv: 2 };

  it('el pase con sid: si la cerraron desde otro equipo, afuera', async () => {
    const closed = vi.fn().mockRejectedValue(new Error(sessionClosedMessage('admin')));
    await expect(strategy(closed).validate({ ...admin, sid: SID })).rejects.toThrow(sessionClosedMessage('admin'));
    expect(closed).toHaveBeenCalledWith(SID, 'admin', { username: 'ana.admin', campaignId: 1 });
  });

  it('abierta: entra y sabe cuál es su sesión', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    await expect(strategy(open).validate({ ...admin, sid: SID })).resolves.toMatchObject({ sessionId: SID, sessionVersion: 2 });
  });

  // Hallazgo n.º 26: sin su sesión, un pase de una cuenta que ve todo no sirve (aunque esté bien firmado: así no se
  // puede fabricar uno ni con la llave), y el de soporte vale lo que la sesión del Super Admin que entró
  it('sin sesión (sid), el pase de una cuenta que ve todo no sirve; el soporte, con la sesión del Super Admin (isid)', async () => {
    const open = vi.fn(async () => undefined);
    await expect(strategy(open).validate(admin)).rejects.toThrow(SESSION_ENDED_MESSAGE);
    await expect(strategy(open).validate({ ...admin, imp: 'jorge.super', isv: 4 })).rejects.toThrow(SUPERADMIN_SESSION_CLOSED);
    await expect(strategy(open).validate({ ...admin, imp: 'jorge.super', isv: 4, isid: SID })).resolves.toMatchObject({ sessionId: null });
    expect(open).toHaveBeenCalledWith(SID, 'superadmin', { username: 'jorge.super', campaignId: null });
    const closed = vi.fn().mockRejectedValue(new Error(sessionClosedMessage('superadmin')));
    await expect(strategy(closed).validate({ ...admin, imp: 'jorge.super', isv: 4, isid: SID })).rejects.toThrow(/cambia tu contraseña en Railway/);
    // Los roles de campo no tienen sesión en la lista: sus pases siguen sin sid
    await expect(strategy(open).validate({ ...admin, role: 'leader' })).resolves.toMatchObject({ role: 'leader' });
  });

  it('el Super Admin también', async () => {
    const closed = vi.fn().mockRejectedValue(new Error(sessionClosedMessage('superadmin')));
    await expect(
      strategy(closed).validate({ sub: 1, username: 'jorge.super', role: 'superadmin', sv: 4, mfa: true, sid: SID }),
    ).rejects.toThrow(/cambia tu contraseña en Railway/);
  });
});
