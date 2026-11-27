import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import webpush from 'web-push';
import { isPushEndpoint, LIVE_SUBSCRIPTIONS, NEUTRAL_PUSH_ICON, PUSH_UNSUPPORTED, STALE_SUBSCRIPTIONS, TransportPushService } from './transport-push.service.js';

// Avisos al celular (Web Push), hallazgos n.º 20 y 21: cada aviso queda atado a la sesión y a la versión de la
// cuenta con que se activó; al salir, cerrar esa sesión o cambiarle la clave a la cuenta, ese equipo ya no recibe.
// Con el modo discreto, el aviso del Admin también va sin el ícono de EVE.

function fakeRepo() {
  const saved: Array<Record<string, unknown>> = [];
  const queries: Array<[string, unknown[] | undefined]> = [];
  return {
    saved,
    queries,
    repo: {
      delete: vi.fn(async () => ({})),
      create: (x: Record<string, unknown>) => x,
      save: vi.fn(async (x: Record<string, unknown>) => saved.push(x)),
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push([sql, params]);
        return [];
      }),
    },
  };
}

const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } };

describe('TransportPushService', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    process.env.VAPID_SUBJECT = 'mailto:qa@example.com';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('al activarlos guarda la sesión y la versión de la cuenta', async () => {
    const { repo, saved } = fakeRepo();
    const push = new TransportPushService(repo as never);
    await push.subscribe({ userId: 7, sessionId: 'sid-1', sessionVersion: 3 }, sub);
    expect(saved).toEqual([expect.objectContaining({ userId: 7, endpoint: sub.endpoint, sessionId: 'sid-1', sessionVersion: 3 })]);
  });

  it('dando soporte (Super Admin como un Admin) no se activan en ese equipo', async () => {
    const { repo, saved } = fakeRepo();
    const push = new TransportPushService(repo as never);
    await expect(push.subscribe({ userId: 7, impersonatedBy: 'super', sessionVersion: 0 }, sub)).rejects.toThrow('Dando soporte');
    expect(saved).toHaveLength(0);
  });

  it('antes de mandar borra los que ya no deben recibir, y solo manda a los vivos', async () => {
    const { repo, queries } = fakeRepo();
    const push = new TransportPushService(repo as never);
    await push.notifyAdmins({ title: 'Colegio pide 3 carros', body: 'Lo pidió Ana', tag: 't' });
    await push.notifyPoint(5, { title: 'El admin respondió', body: 'Van 2', tag: 't2' });
    expect(queries.map(([q]) => q)).toEqual([
      STALE_SUBSCRIPTIONS,
      `${LIVE_SUBSCRIPTIONS} AND u.role = 'admin'`,
      STALE_SUBSCRIPTIONS,
      `${LIVE_SUBSCRIPTIONS} AND u."transportPointId" = $1`,
    ]);
    expect(queries[3][1]).toEqual([5]);
    // Vivos: cuenta no suspendida, misma versión, y la sesión con que se activó sigue ahí sin cerrar (si ya no está,
    // tampoco: hallazgo n.º 47); las cuentas sin sesión (encargado de punto), igual que antes
    expect(LIVE_SUBSCRIPTIONS).toContain('u."suspendedAt" IS NULL');
    expect(LIVE_SUBSCRIPTIONS).toContain('s."sessionVersion" = COALESCE(u."sessionVersion", 0)');
    expect(LIVE_SUBSCRIPTIONS).toContain('s."sessionId" IS NULL OR EXISTS');
    expect(LIVE_SUBSCRIPTIONS).toContain('ls."closedAt" IS NULL');
    expect(STALE_SUBSCRIPTIONS).toContain('s."sessionId" IS NOT NULL AND NOT EXISTS');
  });

  // Hallazgo n.º 46: en un navegador compartido, los avisos son de quien los activó último
  it('al activarlos, ese navegador deja de recibir los de las otras campañas', async () => {
    const { repo, queries } = fakeRepo();
    const tenancy = { currentCampaignId: () => 2, listCampaigns: () => [{ id: 1 }, { id: 2 }, { id: 3 }] };
    const push = new TransportPushService(repo as never, tenancy as never);
    await push.subscribe({ userId: 7, sessionId: 'sid-1', sessionVersion: 0 }, sub);
    const others = queries.filter(([q]) => q.includes('DELETE FROM "campaign_'));
    expect(others.map(([q]) => q.match(/"campaign_\d+"/)?.[0])).toEqual(['"campaign_1"', '"campaign_3"']);
    expect(others.every(([, params]) => params?.[0] === sub.endpoint)).toBe(true);
  });

  it('modo discreto: el aviso al Admin va con el ícono escogido o el neutro, como el del punto (n.º 21)', async () => {
    const sent: unknown[] = [];
    const { repo } = fakeRepo();
    const withLook = (look: Record<string, unknown>) =>
      new TransportPushService(repo as never, { look: () => look } as never) as unknown as {
        withLook: (m: { title: string; body: string; tag: string }) => { icon?: string };
      };
    const message = { title: 'Pide carros', body: '', tag: 't' };
    sent.push(withLook({ discreet: true }).withLook(message).icon);
    sent.push(withLook({ discreet: true, icon: { v: 4 }, iconBase: 'https://api.ejemplo' }).withLook(message).icon);
    sent.push(withLook({ discreet: false }).withLook(message).icon);
    expect(sent).toEqual([NEUTRAL_PUSH_ICON, 'https://api.ejemplo/look/icon/192.png?v=4', undefined]);
  });

  it('solo acepta los servicios de avisos de los navegadores (hallazgo n.º 25)', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-by3p.notify.windows.com/w/?token=abc',
      'https://fcm.googleapis.com/fcm/send/dXq9:APA91bH-x_y%2B',
      'https://wns2-by3p.notify.windows.com/w/?token=BQYAAAB%2bA%3d',
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      'https://127.0.0.1:4600/x',
      'https://push.example/abc',
      'https://fcm.googleapis.com.otro.com/x',
      'https://otro.com/fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://quien@fcm.googleapis.com/x',
      'http://fcm.googleapis.com/x',
      'https://push.apple.com.otro.com/x',
      'no es una dirección',
      `https://fcm.googleapis.com/${'a'.repeat(1000)}`,
      null,
      // Escritas raras que la librería de los avisos lee distinto (hallazgo n.º 45)
      'https://fcm.googleapis.com\\@127.0.0.1:9/fcm/send/x',
      'https://fcm.googleapis.com\\@127.0.0.1/x',
      'https://updates.push.services.mozilla.com\\@10.0.0.1/wpush/v2/x',
      'https://fcm.googleapis.com/x@127.0.0.1',
      'https://fcm.googleapis.com/fcm send/x',
      'https://FCM.googleapis.com/fcm/send/x',
      'https://fcm.googleapis.com/fcm/send/x#y',
    ])
      expect(isPushEndpoint(bad), String(bad).slice(0, 60)).toBe(false);
  });

  it('una dirección que no es de un servicio de avisos no se guarda', async () => {
    const { repo, saved } = fakeRepo();
    const push = new TransportPushService(repo as never);
    await expect(push.subscribe({ userId: 7, sessionVersion: 0 }, { ...sub, endpoint: 'https://127.0.0.1:4600/x' })).rejects.toThrow(PUSH_UNSUPPORTED);
    expect(saved).toHaveLength(0);
  });

  it('las guardadas antes con otra dirección se borran sin mandarles nada', async () => {
    const { repo } = fakeRepo();
    const rows = [
      { id: 1, endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'p', auth: 'a' },
      { id: 2, endpoint: 'https://127.0.0.1:4600/x', p256dh: 'p', auth: 'a' },
    ];
    repo.query.mockImplementation(async (sql: string) => (sql === STALE_SUBSCRIPTIONS ? [] : rows) as never);
    const send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never);
    try {
      await new TransportPushService(repo as never).notifyAdmins({ title: 'Pide carros', body: '', tag: 't' });
      expect(send.mock.calls.map(([s]) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/abc']);
      expect(repo.delete).toHaveBeenCalledWith([2]);
    } finally {
      send.mockRestore();
    }
  });
});
