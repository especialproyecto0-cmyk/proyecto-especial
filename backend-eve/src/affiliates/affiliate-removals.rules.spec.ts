import { describe, expect, it, vi } from 'vitest';
import {
  parseRemovalsQuery,
  removalsListSql,
} from './affiliate-removals.rules.js';
import {
  listRow,
  removalsExcelColumns,
  removalsExcelRow,
  type RemovalListRow,
} from './affiliate-removals.service.js';
import { AffiliatesService } from './affiliates.service.js';
import { mockRepository } from '../../test/mock-repository.js';

// Validación › Eliminados (punto 77)
describe('Eliminados: los filtros', () => {
  it('sin nada: «volvieron a entrar»; lo que no está en la lista se rechaza', () => {
    expect(parseRemovalsQuery({})).toMatchObject({
      tab: 'volvieron',
      search: '',
      reason: null,
      how: null,
    });
    expect(() => parseRemovalsQuery({ tab: 'todos' })).toThrow(
      'Esa pestaña no existe',
    );
    expect(() => parseRemovalsQuery({ reason: 'cualquiera' })).toThrow(
      'Ese motivo no está en la lista',
    );
    expect(() => parseRemovalsQuery({ how: 'otro' })).toThrow(
      'Ese «cómo volvió» no está en la lista',
    );
    expect(() => parseRemovalsQuery({ from: '27/11/2026' })).toThrow(
      'Las fechas van como 2026-11-27',
    );
  });

  it('«siguen eliminados» no filtra por cómo volvió; el coordinador queda solo con números', () => {
    expect(
      parseRemovalsQuery({
        tab: 'siguen',
        how: 'excel',
        coordinator: "1.000'; drop",
      }),
    ).toMatchObject({ tab: 'siguen', how: null, coordinator: '1000' });
  });

  it('cada pestaña con su condición y los valores siempre como parámetros', () => {
    const params: unknown[] = [];
    const q = parseRemovalsQuery({
      tab: 'volvieron',
      search: 'ana robles',
      reason: 'none',
      source: 'pedagogia',
      how: 'planilla',
      coordinator: '123',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    const sql = removalsListSql(q, params);
    expect(sql.where).toContain(`a."personCedula" IS NOT NULL`);
    expect(sql.where).toContain(`x.reason IS NULL`);
    expect(sql.where).toContain(`x.source = $`);
    expect(sql.where).toContain(`l2."coordinatorCedula" = $`);
    expect(sql.where).not.toContain('robles');
    expect(params).toEqual([
      '%ana%',
      '%robles%',
      'pedagogia',
      'planilla',
      '123',
      '2026-11-01',
      '2026-11-30',
    ]);
    expect(sql.order).toContain('coalesce(x."returnedAt", x."removedAt") DESC');

    const siguen = removalsListSql(parseRemovalsQuery({ tab: 'siguen' }), []);
    expect(siguen.where).toContain(`a."personCedula" IS NULL`);
    expect(siguen.order).toContain('x."removedAt" DESC');
    const revisar = removalsListSql(parseRemovalsQuery({ tab: 'revisar' }), []);
    expect(revisar.from).toContain(
      `r."returnedVia" = 'digitado' AND r."reviewedAt" IS NULL`,
    );
  });
});

const row = (extra: Partial<RemovalListRow> = {}): RemovalListRow => ({
  id: 1,
  personCedula: '1000000123',
  name: 'PEDRO GOMEZ',
  leaderCedula: '9',
  leaderName: 'JORGE PEREZ',
  coordinatorName: 'MARIO DIAZ',
  source: 'pedagogia',
  reason: 'no_vive_aqui',
  reasonNote: null,
  roundName: 'Ronda 1',
  flaggedByName: 'ANA TORRES',
  removedByName: 'ADMIN',
  removedAt: new Date('2026-11-20T15:00:00Z'),
  returnedAt: new Date('2026-11-26T15:00:00Z'),
  returnedVia: 'digitado',
  returnedByName: 'CARLA RUIZ',
  reviewedAt: null,
  returnedHow: 'directo',
  nowLeaderName: 'LUIS MORA',
  coordinatorCedula: '8',
  nowCoordinatorName: 'SOFIA CANO',
  ...extra,
});

describe('Eliminados: cada fila', () => {
  it('dónde, por qué y quién; si está por revisar o si el Admin lo dejó', () => {
    const r = listRow(row());
    expect(r).toMatchObject({
      where: 'Pedagogía de Afiliados (Ronda 1)',
      why: 'No vive aquí',
      who: 'lo marcó ANA TORRES',
      howText: 'Digitado directo',
      pending: true,
      kept: false,
    });
    expect(listRow(row({ reviewedAt: new Date() }))).toMatchObject({
      pending: false,
      kept: true,
    });
    // Lo integró el Admin desde una planilla: no es «lo dejaste»
    expect(
      listRow(row({ reviewedAt: new Date(), returnedHow: 'planilla' })),
    ).toMatchObject({
      pending: false,
      kept: false,
      howText: 'Planilla integrada',
    });
    expect(
      listRow(
        row({
          source: 'lista',
          reason: null,
          returnedAt: null,
          returnedVia: null,
        }),
      ),
    ).toMatchObject({
      where: 'Lista de cédulas',
      why: null,
      who: 'lo eliminó ADMIN',
      how: null,
    });
  });

  it('el Excel: la fecha en Colombia y las columnas de cada pestaña', () => {
    expect(removalsExcelColumns('siguen').map((c) => c.title)).toContain(
      'Coordinador de ese día',
    );
    expect(removalsExcelColumns('volvieron').map((c) => c.title)).toContain(
      'Cómo volvió',
    );
    const x = removalsExcelRow(
      listRow(row({ removedAt: new Date('2026-11-21T03:00:00Z') })),
      'volvieron',
    );
    expect(x).toMatchObject({
      'Se eliminó': '2026-11-20',
      Volvió: '2026-11-26',
      'Cómo volvió': 'Digitado directo',
      Estado: 'Por revisar',
    });
  });
});

describe('Eliminar otra vez a varios', () => {
  function service(
    current: string[],
    latest: Record<
      string,
      { reason: string | null; reasonNote: string | null }
    >,
  ) {
    const affiliates = mockRepository<any>();
    vi.mocked(affiliates.find).mockResolvedValue(
      current.map((personCedula) => ({ personCedula })),
    );
    vi.mocked(affiliates.delete).mockResolvedValue({
      affected: current.length,
      raw: [],
    });
    const claims = mockRepository<any>();
    vi.mocked(claims.delete).mockResolvedValue({ affected: 0, raw: [] });
    const removals = {
      latestFor: vi.fn().mockResolvedValue(new Map(Object.entries(latest))),
      record: vi.fn().mockResolvedValue(1),
      closeReturnsFor: vi.fn().mockResolvedValue(1),
    } as any;
    const repos = Array.from({ length: 6 }, () => mockRepository<any>());
    const s = new AffiliatesService(
      affiliates,
      repos[0],
      repos[1],
      claims,
      repos[2],
      repos[3],
      repos[4],
      removals,
    );
    return { s, removals, affiliates };
  }

  it('solo los que hoy son afiliados y tienen rastro; cada uno con su motivo de antes', async () => {
    const { s, removals } = service(['1', '2'], {
      '1': { reason: 'fallecio', reasonNote: null },
    });
    const r = await s.removeAgainMany(['1', '2', '3'], 'ADMIN', {
      same: true,
      reason: null,
      reasonNote: null,
    });
    expect(r).toEqual({ removed: 2, skipped: 2 });
    const [cedulas, source, by, common, byCedula] =
      removals.record.mock.calls[0];
    expect([cedulas, source, by, common]).toEqual([
      ['1'],
      'otra_vez',
      'ADMIN',
      {},
    ]);
    expect(byCedula.get('1')).toEqual({ reason: 'fallecio', reasonNote: null });
    expect(removals.closeReturnsFor).toHaveBeenCalledWith(['1']);
  });

  it('con otro motivo para todos', async () => {
    const { s, removals } = service(['1'], {
      '1': { reason: 'fallecio', reasonNote: null },
    });
    await s.removeAgainMany(['1'], 'ADMIN', {
      same: false,
      reason: 'repetido',
      reasonNote: 'doble',
    });
    expect(removals.record.mock.calls[0][3]).toEqual({
      reason: 'repetido',
      reasonNote: 'doble',
    });
  });

  it('si nadie cumple, no borra nada', async () => {
    const { s, removals, affiliates } = service([], {});
    expect(
      await s.removeAgainMany(['5'], 'ADMIN', {
        same: true,
        reason: null,
        reasonNote: null,
      }),
    ).toEqual({ removed: 0, skipped: 1 });
    expect(removals.record).not.toHaveBeenCalled();
    expect(affiliates.delete).not.toHaveBeenCalled();
  });
});
