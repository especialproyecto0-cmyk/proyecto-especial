import { describe, it, expect, vi } from 'vitest';
import { HttpException, HttpStatus } from '@nestjs/common';
import { DigitizersService } from './digitizers.service.js';

// Hallazgo n.º 102: guardar una cédula que es de otro líder también contesta «¿de quién es?». Antes eso no
// tenía freno (el de «revisar cédula» y «anotar cruce» se saltaba guardando). Ahora:
// - guardar desde la app: dentro del freno de «anotar cruce» (60 por minuto, y el Admin lo ve);
// - su Excel al subirlo: el cruce queda anotado, pero sin el nombre del dueño (lo vio al revisar el archivo);
// - el Admin subiéndolo a nombre de un digitador: completo;
// - crear un líder que es de otro coordinador: dentro del freno de «revisar cédula».
const X = '1234567890';
const OWNER = { firstName: 'PEDRO', lastName: 'GÓMEZ' };

function setup() {
  const user = {
    username: 'dig.uno',
    personCedula: 'D1',
    role: 'digitador',
    person: { firstName: 'ANA', lastName: 'RUIZ' },
  };
  const claims = {
    create: vi.fn((v) => v),
    save: vi.fn(async (v) => v),
    count: vi.fn(async () => 0),
  };
  const alerts = { create: vi.fn((v) => v), save: vi.fn(async (v) => v) };
  const affiliates = {
    findOne: vi.fn(async () => ({
      personCedula: X,
      leaderCedula: 'L9',
      enteredBy: 'otro',
    })),
  };
  const people = { findOneBy: vi.fn(async () => OWNER) };
  const leaders = {
    findOne: vi.fn(async () => ({ personCedula: X, coordinatorCedula: 'C9' })),
  };
  const sheets = { mode: () => 'direct', pendingFor: vi.fn(async () => null) };
  const tenancy = { currentCampaignId: () => 1 };
  const none = {} as never;
  const s = new DigitizersService(
    none, // usersRepository
    people as never,
    leaders as never,
    none, // coordinatorsRepository
    affiliates as never,
    claims as never,
    none, // groupsRepository
    none, // assignmentsRepository
    none, // requestsRepository
    alerts as never,
    none, // usersService
    none, // affiliatesService
    none, // leadersService
    none, // coordinatorsService
    sheets as never,
    tenancy as never,
    none, // main
    none, // personPhotos
  );
  const scoped = Object.assign(user, {
    scope: {
      affiliates: true,
      leaders: true,
      coordinators: false,
      verify: false,
    },
  });
  const priv = s as unknown as Record<string, unknown>;
  priv.meUser = vi.fn(async () => scoped);
  priv.excelUser = vi.fn(async () => scoped);
  priv.assertLeaderInScope = vi.fn(async () => undefined);
  priv.assertCoordinatorInScope = vi.fn(async () => undefined);
  return { s, claims, alerts };
}

const me = { username: 'dig.uno', role: 'digitador' } as never;
const statusOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return e instanceof HttpException ? e.getStatus() : -1;
  }
};

describe('Guardar no se salta el freno de «de quién es esta cédula» (hallazgo n.º 102)', () => {
  it('guardar desde la app: 60 cruces por minuto; el 61 frena (429), avisa al Admin una vez y no anota más', async () => {
    const { s, claims, alerts } = setup();
    const out: number[] = [];
    for (let i = 0; i < 61; i++)
      out.push(
        await statusOf(
          s.createAffiliate(me, {
            cedula: X,
            firstName: 'A',
            lastName: 'B',
            leaderCedula: 'L1',
          }),
        ),
      );
    expect(out.slice(0, 60).every((st) => st === HttpStatus.CONFLICT)).toBe(
      true,
    );
    expect(out[60]).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(claims.save).toHaveBeenCalledTimes(60);
    expect(alerts.save).toHaveBeenCalledTimes(1);
    expect(alerts.save).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'dig.uno', kind: 'cross' }),
    );
  });

  it('su Excel al subirlo: cada cruce queda anotado, sin el nombre del dueño y sin errores', async () => {
    const { s, claims } = setup();
    const rows = Array.from({ length: 100 }, (_, i) => ({
      line: i + 2,
      leaderCedula: 'L1',
      cedula: X,
      firstName: 'A',
      lastName: 'B',
    }));
    const { results } = await s.excelImport({ me }, rows);
    expect(results).toHaveLength(100);
    expect(results.every((r) => r.kind === 'cross')).toBe(true);
    expect(results.some((r) => /PEDRO|GÓMEZ/i.test(r.message))).toBe(false);
    expect(claims.save).toHaveBeenCalledTimes(100);
  });

  it('el Admin subiéndolo a nombre de un digitador sí ve de quién es', async () => {
    const { s } = setup();
    const { results } = await s.excelImport({ digitizerCedula: 'D1' }, [
      { line: 2, leaderCedula: 'L1', cedula: X, firstName: 'A', lastName: 'B' },
    ]);
    expect(results[0]).toMatchObject({ kind: 'cross' });
    expect(results[0].message).toContain('PEDRO GÓMEZ');
  });

  it('crear un líder que ya es de otro coordinador: 60 por minuto, el 61 frena (429)', async () => {
    const { s, alerts } = setup();
    const out: number[] = [];
    for (let i = 0; i < 61; i++)
      out.push(
        await statusOf(
          s.createLeader(me, {
            cedula: X,
            firstName: 'A',
            lastName: 'B',
            coordinatorCedula: 'C1',
          }),
        ),
      );
    expect(out.slice(0, 60).every((st) => st === HttpStatus.CONFLICT)).toBe(
      true,
    );
    expect(out[60]).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(alerts.save).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'check' }),
    );
  });
});
