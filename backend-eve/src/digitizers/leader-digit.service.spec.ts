import { describe, expect, it } from 'vitest';
import { LeaderDigitService } from './leader-digit.service.js';

// Cada consulta de «Líderes que digitan» tiene que usar sus parámetros con el tipo que van: la lista
// usa $1 como «ahora» (y su coordinador suspendido o vencido, punto 92) y otras usan $1 como la lista de
// cédulas. Si una consulta de cédulas arrastra lo de la lista, Postgres falla (pasó al prender a un líder).
type Call = { sql: string; params: unknown[] };

function serviceWith(answer: (sql: string) => unknown) {
  const calls: Call[] = [];
  const repo = {
    query: (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return Promise.resolve(answer(sql));
    },
  };
  return { service: new LeaderDigitService(repo as never), calls };
}

// $n::timestamptz con una fecha; ANY($n) con una lista; y ningún $n de más
function expectParamsFit({ sql, params }: Call) {
  const used = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  expect(Math.max(0, ...used), sql).toBeLessThanOrEqual(params.length);
  for (const m of sql.matchAll(/\$(\d+)::timestamptz/g))
    expect(params[Number(m[1]) - 1], `$${m[1]} es una fecha`).toBeInstanceOf(
      Date,
    );
  for (const m of sql.matchAll(/ANY\(\$(\d+)\)/g))
    expect(
      Array.isArray(params[Number(m[1]) - 1]),
      `$${m[1]} es una lista`,
    ).toBe(true);
}

const counts = {
  all: 0,
  open: 0,
  closed: 0,
  off: 0,
  noAccount: 0,
  custom: 0,
  coordinatorBlocked: 0,
};

describe('Líderes que digitan: los parámetros de cada consulta', () => {
  it('prender a un líder (y armar sus mensajes) no usa la consulta de la lista', async () => {
    const { service, calls } = serviceWith((sql) =>
      sql.includes('UPDATE leaders')
        ? [[{ cedula: '123', until: null }], 1]
        : sql.includes('SELECT l."personCedula" AS cedula, p."firstName"')
          ? [
              {
                cedula: '123',
                firstName: 'ANA',
                lastName: 'GÓMEZ',
                phone: null,
                username: null,
                until: null,
              },
            ]
          : [],
    );
    const out = await service.update({
      cedulas: ['123'],
      action: 'on',
      until: 'coordinator',
    });
    expect(out.people).toEqual([
      {
        cedula: '123',
        name: 'ANA GÓMEZ',
        phone: null,
        username: null,
        until: null,
      },
    ]);
    expect(calls.length).toBeGreaterThan(1);
    calls.forEach(expectParamsFit);
  });

  it('la lista, sus filtros nuevos y «Marcar los N de este filtro»', async () => {
    const { service, calls } = serviceWith((sql) =>
      sql.includes('count(*)') ? [counts] : [],
    );
    for (const state of [
      'all',
      'open',
      'custom',
      'coordinatorBlocked',
      'noAccount',
    ]) {
      await service.list({ state, q: 'ana' });
      await service.cedulas({ state, coordinator: '999' });
    }
    calls.forEach(expectParamsFit);
  });

  it('al suspender coordinadores: contar y apagar a sus líderes', async () => {
    const { service, calls } = serviceWith((sql) =>
      sql.includes('count(*)') ? [{ leaders: 2 }] : [[{ cedula: '9' }], 1],
    );
    expect(await service.ofCoordinators({ cedulas: ['9'] })).toEqual({
      leaders: 2,
    });
    expect(await service.offForCoordinators({ cedulas: ['9'] })).toMatchObject({
      leaders: 2,
      coordinators: 1,
    });
    calls.forEach(expectParamsFit);
  });
});
