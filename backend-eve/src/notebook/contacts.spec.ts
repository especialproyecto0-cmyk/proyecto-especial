import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { cleanContact, cleanContactPatch, cleanReject, idList, sendProblem } from './contacts.rules.js';
import { ContactsService, inEveText } from './contacts.service.js';
import { VisorContactsController } from './visor-contacts.controller.js';

describe('Contactos: lo que se limpia', () => {
  it('nombre obligatorio; cédula y celular solo con números; todo en mayúsculas', () => {
    expect(cleanContact({ clientId: 'abc123', firstName: '' })).toEqual({ error: 'Escribe el nombre' });
    expect(cleanContact({ clientId: 'x' , firstName: 'Ana' })).toEqual({ error: 'Dato inválido' });
    expect(cleanContact({ clientId: 'abc123', firstName: 'Ana', cedula: '12a' })).toEqual({ error: 'La cédula solo lleva números (hasta 10)' });
    expect(cleanContact({ clientId: 'abc123', firstName: 'Ana', phone: 'llamar' })).toEqual({ error: 'El celular solo lleva números' });
    expect(cleanContact({ clientId: 'abc123', firstName: ' ana  maría ', lastName: 'ríos', cedula: '1.045.678', place: 'Mercado' })).toEqual({
      clientId: 'abc123',
      firstName: 'ANA MARÍA',
      lastName: 'RÍOS',
      phone: null,
      cedula: '1045678',
      place: 'Mercado',
      note: null,
    });
  });

  it('cambiar solo lo que vino', () => {
    expect(cleanContactPatch({ lastName: 'gómez' })).toEqual({ lastName: 'GÓMEZ' });
    expect(cleanContactPatch({ firstName: '' })).toEqual({ error: 'Escribe el nombre' });
  });

  it('por qué no se puede mandar al admin', () => {
    const ok = { status: null, cedula: '123', firstName: 'ANA', lastName: 'RÍOS', inEve: null };
    expect(sendProblem(ok)).toBeNull();
    expect(sendProblem({ ...ok, cedula: null })).toBe('falta la cédula');
    expect(sendProblem({ ...ok, lastName: '' })).toBe('faltan los apellidos');
    expect(sendProblem({ ...ok, status: 'pending' })).toBe('ya lo mandaste: está esperando al admin');
    expect(sendProblem({ ...ok, inEve: 'afiliado de MARTA DÍAZ' })).toBe('ya está en la campaña (afiliado de MARTA DÍAZ)');
    // Si el Admin no lo agregó, se puede volver a mandar
    expect(sendProblem({ ...ok, status: 'rejected' })).toBeNull();
  });

  it('«No agregar» pide el motivo («Otro», con la nota); los ids sin repetidos y con tope', () => {
    expect(cleanReject({})).toEqual({ error: 'Escoge por qué no se agrega' });
    expect(cleanReject({ reason: 'otro' })).toEqual({ error: 'Escribe por qué no se agrega' });
    expect(cleanReject({ reason: 'no_vota' })).toEqual({ reason: 'no_vota', note: null });
    expect(idList([3, '3', 4, -1, 'x'], 10)).toEqual({ ids: [3, 4] });
    expect(idList([1, 2, 3], 2)).toEqual({ error: 'Van hasta 2 a la vez' });
  });

  it('quién es en EVE', () => {
    expect(inEveText({ isAffiliate: true, affiliateLeaderName: 'MARTA DÍAZ' })).toBe('afiliado de MARTA DÍAZ');
    expect(inEveText({ isLeader: true })).toBe('líder');
    expect(inEveText({})).toBeNull();
  });
});

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  ownerUserId: 7,
  firstName: 'ANA',
  lastName: 'RÍOS',
  cedula: '111',
  phone: null,
  status: null,
  leaderCedula: null,
  isCoordinator: false,
  isLeader: false,
  isAffiliate: false,
  ...over,
});

function service(queryImpl: (sql: string, params?: unknown[]) => unknown, affiliates?: any) {
  const repo = {
    query: vi.fn(async (sql: string, params?: unknown[]) => queryImpl(sql, params)),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    count: vi.fn().mockResolvedValue(2),
  } as any;
  return { repo, service: new ContactsService(repo, affiliates) };
}

describe('Mandar al admin, en bloque', () => {
  it('manda los que se puede, con el líder para todos, y dice cuáles no y por qué', async () => {
    const rows = [
      row({ id: 1 }),
      row({ id: 2, cedula: null, firstName: 'ÓSCAR', lastName: 'PÁJARO' }),
      row({ id: 3, cedula: '333', isAffiliate: true, affiliateLeaderName: 'MARTA DÍAZ' }),
      row({ id: 4, cedula: '111', firstName: 'ANA', lastName: 'RÍOS (OTRA VEZ)' }),
      row({ id: 5, cedula: '555', lastName: '' }),
    ];
    const { repo, service: s } = service((sql) => (sql.includes('FROM leaders') ? [{ 1: 1 }] : rows));
    const res = await s.send(7, { ids: [1, 2, 3, 4, 5], leaderCedula: 'L1' }, new Date('2026-11-10T15:00:00Z'));
    expect(res.sent).toBe(1);
    expect(res.skipped.map((x) => x.reason)).toEqual([
      'falta la cédula',
      'ya está en la campaña (afiliado de MARTA DÍAZ)',
      'la cédula está repetida en lo que marcaste',
      'faltan los apellidos',
    ]);
    expect(repo.update).toHaveBeenCalledTimes(1);
    expect(repo.update.mock.calls[0][1]).toMatchObject({ status: 'pending', leaderCedula: 'L1' });
  });

  it('sin líder (o uno que ya no está), no manda nada', async () => {
    const { service: s } = service(() => []);
    await expect(s.send(7, { ids: [1] })).rejects.toThrow('Escoge con qué líder quedan');
    await expect(s.send(7, { ids: [1], leaderCedula: 'L9' })).rejects.toThrow('Ese líder ya no está en la campaña');
  });
});

describe('«Del Visor»: agregar y no agregar, en bloque', () => {
  it('agrega cada uno con su líder y «Digitado por <Visor> (Visor)»; un cruce queda como «no entró»', async () => {
    const pending = [
      row({ id: 1, status: 'pending', leaderCedula: 'L1', visorUsername: 'visor', visorName: 'VICTOR VISOR' }),
      row({ id: 2, cedula: '222', status: 'pending', leaderCedula: 'L1', visorUsername: 'visor', visorName: 'VICTOR VISOR' }),
    ];
    const affiliates = {
      create: vi.fn(async (data: any) => {
        if (data.cedula === '222') throw new BadRequestException('Cruzado no ingresado: ya es afiliado de PEDRO');
        return { isNew: true };
      }),
    };
    const { repo, service: s } = service((sql) => (sql.includes('FROM leaders') ? [{ 1: 1 }] : pending), affiliates);
    const res = await s.add({ items: [{ id: 1, leaderCedula: 'L2' }, { id: 2 }] }, 'ADMIN');
    expect(res.added).toBe(1);
    expect(affiliates.create).toHaveBeenCalledWith(
      expect.objectContaining({ cedula: '111', leaderCedula: 'L2', firstName: 'ANA', lastName: 'RÍOS' }),
      // via 'visor': en «Movimientos» queda en un solo movimiento (no se suma uno por uno)
      { enteredBy: { username: 'visor', name: 'VICTOR VISOR (Visor)' }, seenByAdmin: true, via: 'visor' },
    );
    expect(repo.update.mock.calls[0][1]).toMatchObject({ status: 'added', addedLeaderCedula: 'L2', decidedByName: 'ADMIN' });
    expect(repo.update.mock.calls[1][1]).toMatchObject({ status: 'rejected', rejectReason: 'cruce' });
    expect(res.results[1]).toMatchObject({ ok: false, message: expect.stringMatching(/^Cruzado/) });
  });

  it('«No agregar» con el motivo, solo lo que sigue esperando', async () => {
    const { repo, service: s } = service(() => []);
    await s.reject({ ids: [1, 2], reason: 'no_vota' }, 'ADMIN');
    expect(repo.update.mock.calls[0][0]).toMatchObject({ status: 'pending' });
    expect(repo.update.mock.calls[0][1]).toMatchObject({ status: 'rejected', rejectReason: 'no_vota', decidedByName: 'ADMIN' });
  });

  it('el Admin solo ve lo que le mandaron (status pending)', async () => {
    const seen: string[] = [];
    const { service: s } = service((sql) => {
      seen.push(sql);
      if (sql.includes('EXISTS (SELECT 1 FROM census_records)')) return [{ loaded: false }];
      if (sql.includes('count(*)::int AS total')) return [{ total: 0 }];
      return [];
    });
    await s.pending({});
    expect(seen.filter((q) => q.includes('FROM notebook_contacts k') || q.includes('notebook_contacts k\n')).every((q) => q.includes(`k.status = 'pending'`))).toBe(
      true,
    );
  });
});

// Si una ruta se queda sin @Roles, la abriría cualquiera que haya entrado
describe('«Del Visor»: solo el Admin', () => {
  const reflector = new Reflector();
  it('cada ruta con @Roles("admin")', () => {
    const routes = Object.getOwnPropertyNames(VisorContactsController.prototype).filter((n) => n !== 'constructor' && n !== 'who');
    expect(routes.length).toBe(4);
    for (const name of routes) expect(reflector.get('roles', (VisorContactsController.prototype as any)[name]), name).toEqual(['admin']);
  });
});

// Cada consulta lleva justo los parámetros que usa ($1…$n): si sobra o falta uno, Postgres la rechaza
// (pasó con «Los míos» del Auxiliar del Visor, punto 60: la lista llevaba uno de más)
describe('Contactos: la lista con el Visor y con su auxiliar', () => {
  const placeholders = (sql: string) => Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
  const visor = { owner: 7, userId: 7, name: 'Carlos', ownerName: 'Carlos', aux: false };
  const ana = { owner: 7, userId: 12, name: 'Ana', ownerName: 'Carlos', aux: true };
  for (const [who, by] of [
    ['el Visor', visor],
    ['el auxiliar', ana],
    ['sin actor', undefined],
  ] as const) {
    for (const query of [{}, { by: 'mine' }, { search: 'ana', meeting: '3', state: 'pending' }]) {
      it(`${who} ${JSON.stringify(query)}: parámetros completos`, async () => {
        const calls: Array<[string, unknown[]]> = [];
        const repo = {
          query: vi.fn(async (sql: string, params: unknown[] = []) => {
            calls.push([sql, params]);
            return sql.includes('count(*)') ? [{ all: 0, unsent: 0, pending: 0, added: 0, rejected: 0, inEve: 0, mine: 0, byAux: 0 }] : [];
          }),
        } as any;
        const service = new ContactsService(repo);
        await service.list(7, query, by);
        for (const [sql, params] of calls) expect(placeholders(sql), sql.slice(0, 80)).toBe(params.length);
      });
    }
  }
});
