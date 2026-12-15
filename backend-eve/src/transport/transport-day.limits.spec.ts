import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import {
  EMIT_GAP_MS,
  POINT_LIMITS,
  TransportDayService,
} from './transport-day.service.js';
import { colombiaDayStart } from '../digitizers/digitizer-rules.js';

// Tanda A8 (Transporte): n.º 92, 93, 153 y 159
function build() {
  const events = { emit: vi.fn() };
  const deliveries = {
    findOne: vi.fn(),
    save: vi.fn(),
    create: vi.fn((x: object) => x),
  };
  const leaders = {
    findOne: vi.fn(async () => ({
      personCedula: 'L1',
      coordinatorCedula: 'C1',
      person: { firstName: 'ANA', lastName: 'P' },
    })),
  };
  const trustedRepo = { findOne: vi.fn(async () => null) };
  const tenancy = { currentCampaignId: () => 3 };
  const none = {} as never;
  const service = new TransportDayService(
    none,
    none,
    trustedRepo as never,
    deliveries as never,
    none,
    leaders as never,
    none,
    none,
    events as never,
    tenancy as never,
  );
  const priv = service as unknown as Record<string, unknown>;
  priv.ctx = vi.fn(async () => ({ pointId: 9, practice: false }));
  priv.findByClientId = vi.fn(async () => null);
  priv.coordinatorsOf = vi.fn(async () => [
    { cedula: 'C1', name: 'COORD', cars: 10 },
  ]);
  priv.plateTaken = vi.fn(async () => null);
  return { service, priv, events, deliveries };
}

describe('Transporte: el día', () => {
  afterEach(() => vi.useRealTimers());

  // n.º 92: con la hora del celular de ayer, la entrega contaba pero no bloqueaba la placa
  it('la hora de una entrega nunca queda antes de hoy', () => {
    const { priv } = build();
    const whenDone = priv.whenDone as (input: unknown, now: Date) => Date;
    const now = new Date('2026-10-25T15:00:00Z');
    const yesterday = new Date('2026-10-24T20:00:00Z').toISOString();
    expect(whenDone.call(priv, yesterday, now).toISOString()).toBe(
      colombiaDayStart(now).toISOString(),
    );
    const earlierToday = new Date('2026-10-25T13:00:00Z').toISOString();
    expect(whenDone.call(priv, earlierToday, now).toISOString()).toBe(
      earlierToday,
    );
  });

  // n.º 93: al escoger un carro que esperaba con otra placa, la regla se revisaba con la placa equivocada
  it('el carro que esperaba tiene que ser de esa placa', async () => {
    const { service, deliveries } = build();
    deliveries.findOne.mockResolvedValue({
      id: 1,
      plate: 'ABC123',
      practice: false,
      deliveredAt: null,
    });
    const input = {
      clientId: 'cliente-0001',
      by: 'PEDRO',
      plate: 'XYZ789',
      leaderCedula: 'L1',
      waitingClientId: 'espera-0001',
      driverName: 'JUAN',
      driverPhone: '3001234567',
    };
    await expect(
      service.record({ userId: 1, transportPointId: 9 } as never, input),
    ).rejects.toThrow('Ese carro llegó con otra placa');
    expect(deliveries.save).not.toHaveBeenCalled();
  });

  // n.º 153: los avisos de un mismo punto se juntan
  it('los avisos de un punto salen como mucho uno cada 2 segundos (el primero enseguida)', () => {
    vi.useFakeTimers();
    const { priv, events } = build();
    const emit = (priv.emit as (p: number, k: string) => void).bind(priv);
    for (let i = 0; i < 50; i++) emit(9, 'delivery');
    emit(9, 'request');
    expect(events.emit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(EMIT_GAP_MS);
    // Los que llegaron mientras tanto, en uno por clase
    expect(events.emit).toHaveBeenCalledTimes(3);
    expect(
      events.emit.mock.calls.map((c) => (c[0] as { kind: string }).kind),
    ).toEqual(['delivery', 'delivery', 'request']);
    // Otro punto no espera
    emit(10, 'delivery');
    expect(events.emit).toHaveBeenCalledTimes(4);
  });

  // n.º 153 y 159: fotos y pedidos de carros con tope por punto
  it('las fotos y los pedidos de carros de un punto tienen tope', () => {
    const { priv } = build();
    const limit = (
      priv.limit as (p: number, k: 'photo' | 'request') => void
    ).bind(priv);
    for (let i = 0; i < POINT_LIMITS.request.max; i++) limit(9, 'request');
    expect(() => limit(9, 'request')).toThrow(HttpException);
    expect(() => limit(9, 'request')).toThrow('el Admin ya lo sabe');
    // Otro punto, aparte
    expect(() => limit(10, 'request')).not.toThrow();
    for (let i = 0; i < POINT_LIMITS.photo.max; i++) limit(9, 'photo');
    expect(() => limit(9, 'photo')).toThrow('Van muchas fotos seguidas');
  });
});
