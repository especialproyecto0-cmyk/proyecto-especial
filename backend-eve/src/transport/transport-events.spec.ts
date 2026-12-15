import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LIVE_MAX_MS,
  LIVE_PER_ACCOUNT,
  TransportEventsService,
} from './transport-events.service.js';

// Hallazgo n.º 152: los avisos en vivo de Transporte no tenían tope de conexiones ni vida máxima, y seguían abiertos
// aunque al punto le cambiaran la clave.
describe('los avisos en vivo de Transporte', () => {
  afterEach(() => vi.useRealTimers());

  function open(
    service: TransportEventsService,
    account: string,
    campaignId = 1,
  ) {
    const got: unknown[] = [];
    let done = false;
    const sub = service
      .stream(campaignId, 5, account)
      .subscribe({
        next: (m) => got.push(m.data),
        complete: () => (done = true),
      });
    return { got, sub, isDone: () => done };
  }

  it('por cuenta hay tope: con una más, se cierra la más vieja de esa cuenta', () => {
    const service = new TransportEventsService();
    const first = open(service, 'punto.norte');
    for (let i = 1; i < LIVE_PER_ACCOUNT; i++) open(service, 'punto.norte');
    expect(service.liveCount).toBe(LIVE_PER_ACCOUNT);
    expect(first.isDone()).toBe(false);
    open(service, 'Punto.Norte');
    expect(first.isDone()).toBe(true);
    expect(service.liveCount).toBe(LIVE_PER_ACCOUNT);
    // Otra cuenta no se toca
    const other = open(service, 'admin');
    expect(other.isDone()).toBe(false);
  });

  it('cada conexión dura como mucho 30 minutos (la pantalla se vuelve a conectar y se revisa el pase)', () => {
    vi.useFakeTimers();
    const service = new TransportEventsService();
    const c = open(service, 'punto.norte');
    vi.advanceTimersByTime(LIVE_MAX_MS - 1000);
    expect(c.isDone()).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(c.isDone()).toBe(true);
    expect(service.liveCount).toBe(0);
  });

  it('cambiarle la clave al punto cierra sus conexiones; el aviso de cerrar nunca le llega a la pantalla', () => {
    const service = new TransportEventsService();
    const point = open(service, 'punto.norte');
    const admin = open(service, 'admin');
    service.emit({ campaignId: 1, pointId: 5, kind: 'delivery' });
    service.closeAccount(1, 'PUNTO.NORTE');
    expect(point.isDone()).toBe(true);
    expect(admin.isDone()).toBe(false);
    expect(point.got).toEqual([
      { campaignId: 1, pointId: 5, kind: 'delivery' },
    ]);
    expect(
      admin.got.some((e) => (e as { kind: string }).kind === 'close'),
    ).toBe(false);
  });
});
