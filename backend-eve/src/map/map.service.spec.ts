import { describe, it, expect, vi } from 'vitest';
import { MapService, NOTE_MAX } from './map.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';

function buildService(leadersOnlyNameAndCedula: boolean) {
  const affiliatesRepository = mockRepository<Affiliate>();
  const placesRepository = mockRepository<VotingPlace>();
  vi.mocked(placesRepository.existsBy).mockResolvedValue(true);
  const settingsRepository = mockRepository<SystemSetting>();
  vi.mocked(settingsRepository.findOneBy).mockResolvedValue({
    id: 1,
    leadersOnlyNameAndCedula,
  } as SystemSetting);
  // Sin filas: lo que importa es si la consulta llega a la base o no
  vi.mocked(affiliatesRepository.manager.query).mockResolvedValue([]);
  const service = new MapService(
    affiliatesRepository,
    mockRepository<Leader>(),
    placesRepository,
    settingsRepository,
  );
  return {
    service,
    query: vi.mocked(affiliatesRepository.manager.query),
    places: vi.mocked(placesRepository.existsBy),
    manager: affiliatesRepository.manager as unknown as { connection: unknown },
  };
}

const leader = { role: 'leader', personCedula: '2001' };
const coordinator = { role: 'coordinator', personCedula: '1001' };

// Todas las rutas del mapa, como las llama el controlador
const everyRoute = (service: MapService, user: typeof leader) => [
  () => service.getMap(user, {}),
  () => service.affiliatesAtPlace(user, {}, 'BARRANQUILLA|01|COL. SAN JOSÉ'),
  () => service.getRecentPhotoUploads(user, {}, 15),
  () => service.unlocatedAffiliates(user, {}, 'noCensus', 25, 0),
  () => service.exportPlan(user, {}),
];

describe('MapService con «Los líderes solo ven nombre y cédula»', () => {
  it('prendido, el líder no pide ninguna ruta del mapa (traen el puesto) y no se consulta la base', async () => {
    const { service, query } = buildService(true);
    for (const call of everyRoute(service, leader))
      await expect(call()).rejects.toThrow('solo el nombre y la cédula');
    expect(query).not.toHaveBeenCalled();
  });

  it('prendido, el coordinador sigue viendo su mapa', async () => {
    const { service, query } = buildService(true);
    await expect(
      service.getRecentPhotoUploads(coordinator, {}, 15),
    ).resolves.toEqual([]);
    expect(query).toHaveBeenCalled();
  });

  it('apagado, el líder ve su mapa como siempre', async () => {
    const { service, query } = buildService(false);
    await expect(
      service.getRecentPhotoUploads(leader, {}, 15),
    ).resolves.toEqual([]);
    expect(query).toHaveBeenCalled();
  });
});

describe('MapService: el mapa y «Actividad en vivo», livianos (punto 56)', () => {
  it('«Actividad en vivo» de un coordinador: primero las fotos de su equipo y después las últimas', async () => {
    const { service, query } = buildService(false);
    await service.getRecentPhotoUploads(coordinator, {}, 8);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['1001']);
    // El filtro va en el equipo, antes del LIMIT: si fuera después, saldrían menos de 8
    const team = sql.slice(sql.indexOf('WITH team AS MATERIALIZED'), sql.indexOf('latest AS'));
    expect(team).toContain('JOIN leaders l ON l."personCedula" = a."leaderCedula"');
    expect(team).toContain('AND l."coordinatorCedula" = $1');
    expect(sql).toContain('FROM team ORDER BY "uploadedAt" DESC LIMIT 8');
  });

  it('«Actividad en vivo» sin filtro (Admin): las últimas directo, sin equipo aparte', async () => {
    const { service, query } = buildService(false);
    await service.getRecentPhotoUploads({ role: 'admin', personCedula: '9' }, {}, 8);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([]);
    expect(sql).not.toContain('team');
    expect(sql.replace(/\s+/g, ' ')).toContain('WHERE a."uploadedAt" IS NOT NULL ORDER BY a."uploadedAt" DESC LIMIT 8');
  });

  it('el mapa sale de una sola consulta, con el filtro del líder dentro del conteo', async () => {
    const { service, query } = buildService(false);
    query.mockResolvedValueOnce([
      { key: 'P1', name: 'COL. UNO', address: null, municipality: 'BARRANQUILLA', locality: null, lat: 10.9, lng: -74.8, precision: null, covered: true, registeredVoters: null, count: 4, approved: 1, uploaded: 2, recentUploads: 1 },
      { key: null, name: null, address: null, municipality: null, locality: null, lat: null, lng: null, precision: null, covered: null, registeredVoters: null, count: 2, approved: 0, uploaded: 0, recentUploads: 0 },
    ]);
    const map = await service.getMap(leader, {});
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['2001']);
    expect(sql.slice(0, sql.indexOf('GROUP BY'))).toContain('AND a."leaderCedula" = $1');
    expect(map.summary).toEqual({ total: 6, located: 4, noCensus: 2, noCoordinates: 0, places: 1, covered: 1 });
  });
});

describe('MapService: «Cubierto» y la nota, de cada campaña (punto 55)', () => {
  const admin = { role: 'admin', personCedula: '9', username: 'ana.admin' };
  const sql = (call: unknown[]) => String(call[0]).replace(/\s+/g, ' ');

  it('marcar un puesto: en la tabla de la campaña, con el nombre de quien lo marca', async () => {
    const { service, query } = buildService(false);
    query.mockResolvedValueOnce([{ name: 'ANA PÉREZ' }]);
    query.mockResolvedValueOnce([{ covered: true, coveredBy: 'ANA PÉREZ', coveredAt: new Date('2026-11-18T15:00:00Z') }]);
    const mark = await service.setCovered(admin, 'P1', true);
    expect(mark).toEqual({ covered: true, coveredBy: 'ANA PÉREZ', coveredAt: '2026-11-18T15:00:00.000Z' });
    const insert = sql(query.mock.calls[1]);
    expect(insert).toContain('INSERT INTO voting_place_marks');
    expect(insert).not.toContain('voting_places SET');
    expect(query.mock.calls[1][1]).toEqual(['P1', true, 'ANA PÉREZ']);
  });

  it('un puesto que no existe no se marca', async () => {
    const { service, query, places } = buildService(false);
    places.mockResolvedValueOnce(false);
    await expect(service.setCovered(admin, 'NO', true)).rejects.toThrow('Ese puesto no existe');
    expect(query).not.toHaveBeenCalled();
  });

  it('el Super Admin dando soporte queda como «Soporte de EVE», sin su usuario ni el del Admin', async () => {
    const { service, query } = buildService(false);
    query.mockResolvedValueOnce([{ covered: true, coveredBy: 'x', coveredAt: null }]);
    await service.setCovered({ ...admin, impersonatedBy: 'jorge.super' }, 'P1', true);
    expect(query.mock.calls[0][1]).toEqual(['P1', true, 'Soporte de EVE']);
  });

  it('varios a la vez: sin repetidos, solo los que cambian, y cuenta los cambiados', async () => {
    const { service, query } = buildService(false);
    query.mockResolvedValueOnce([{ name: 'ANA PÉREZ' }]);
    query.mockResolvedValueOnce([{ placeKey: 'P1' }, { placeKey: 'P2' }]);
    const r = await service.setCoveredMany(admin, ['P1', 'P2', 'P1', 'P3'], true);
    expect(r).toMatchObject({ changed: 2, covered: true, coveredBy: 'ANA PÉREZ' });
    const [text, params] = query.mock.calls[1] as [string, unknown[]];
    expect(params[0]).toEqual(['P1', 'P2', 'P3']);
    expect(text.replace(/\s+/g, ' ')).toContain('WHERE voting_place_marks.covered IS DISTINCT FROM EXCLUDED.covered');
    expect(text).toContain('FROM voting_places vp WHERE vp.key = ANY($1::text[])');
  });

  it('la nota: se guarda sin espacios de más; vacía, se borra; muy larga, no', async () => {
    const { service, query } = buildService(false);
    query.mockResolvedValueOnce([{ name: 'ANA PÉREZ' }]);
    query.mockResolvedValueOnce([{ note: 'Entrar por la 54', noteBy: 'ANA PÉREZ', noteAt: new Date('2026-11-18T15:00:00Z') }]);
    expect(await service.setNote(admin, 'P1', '  Entrar por la 54  ')).toEqual({
      note: 'Entrar por la 54',
      noteBy: 'ANA PÉREZ',
      noteAt: '2026-11-18T15:00:00.000Z',
    });
    expect(query.mock.calls[1][1]).toEqual(['P1', 'Entrar por la 54', 'ANA PÉREZ']);
    query.mockResolvedValueOnce([{ note: null, noteBy: null, noteAt: null }]);
    await service.setNote(admin, 'P1', '   ');
    expect(query.mock.calls[2][1]).toEqual(['P1', null, null]);
    await expect(service.setNote(admin, 'P1', 'x'.repeat(NOTE_MAX + 1))).rejects.toThrow(`hasta ${NOTE_MAX} letras`);
  });

  it('el mapa y los colegios sin afiliados leen «Cubierto» de la campaña, no de la tabla de puestos', async () => {
    const { service, query } = buildService(false);
    await service.getMap(coordinator, {});
    await service.emptyPlaces(coordinator, {});
    for (const call of query.mock.calls) {
      expect(sql(call)).toContain('LEFT JOIN voting_place_marks m ON m."placeKey" = vp.key');
      expect(sql(call)).not.toContain('vp.covered');
    }
    // Los sin afiliados: con el filtro del coordinador, en sus municipios
    expect(sql(query.mock.calls[1])).toContain('AND l."coordinatorCedula" = $1');
    expect(query.mock.calls[1][1]).toEqual(['1001']);
  });

  it('los puestos solo por la calle (punto 80): no salen entre los sin afiliados y sí en «Sin ubicar», con su motivo', async () => {
    const { service, query } = buildService(false);
    await service.emptyPlaces(coordinator, {});
    expect(sql(query.mock.calls[0])).toContain(`vp.precision IS DISTINCT FROM 'calle'`);
    query.mockResolvedValueOnce([{ total: 1 }]);
    query.mockResolvedValueOnce([
      { cedula: '7', firstName: 'ANA', lastName: 'GIL', photoStatus: 'pending', placeKey: 'P1', placeName: 'COL. UNO', placeAddress: 'KR 2F', placeMunicipality: 'BARRANQUILLA', placePrecision: 'calle' },
    ]);
    const list = await service.unlocatedAffiliates(coordinator, {}, 'noCoordinates', 25, 0);
    expect(sql(query.mock.calls[1])).toContain(`vp.precision = 'calle'`);
    expect(list.affiliates[0].place).toMatchObject({ key: 'P1', approximate: true });
  });

  it('el Excel del puesto: solo ese puesto, con el filtro del rol después; cuenta y después lee de a partes', async () => {
    const { service, query, manager } = buildService(false);
    query.mockResolvedValueOnce([{ total: 1 }]);
    // La lectura de a partes (un cursor): una fila y se acaba
    const runnerCalls: Array<[string, unknown[] | undefined]> = [];
    let fetched = false;
    manager.connection = {
      createQueryRunner: () => ({
        connect: async () => undefined,
        release: async () => undefined,
        query: async (text: string, params?: unknown[]) => {
          runnerCalls.push([text, params]);
          if (!text.startsWith('FETCH') || fetched) return [];
          fetched = true;
          return [{ cedula: '3001', firstName: 'ANA', lastName: 'PÉREZ', placeName: 'IE SAN JOSÉ', covered: true, mesa: 7 }];
        },
      }),
    };
    const { total, sheet } = await service.exportPlan(coordinator, {}, 'P1');
    expect(total).toBe(1);
    const [text, params] = query.mock.calls[0] as [string, unknown[]];
    expect(text).toContain('count(*)');
    expect(text).toContain('WHERE a."votingPlaceKey" = $1 AND l."coordinatorCedula" = $2');
    expect(params).toEqual(['P1', '1001']);
    const parts = [];
    for await (const part of sheet.rows as AsyncIterable<unknown[]>) parts.push(part);
    const declare = runnerCalls.find(([t]) => t.startsWith('DECLARE'));
    expect(declare?.[0]).toContain('WHERE a."votingPlaceKey" = $1 AND l."coordinatorCedula" = $2');
    expect(declare?.[1]).toEqual(['P1', '1001']);
    expect(parts).toHaveLength(1);
    expect(parts[0][0]).toMatchObject({ Puesto: 'IE SAN JOSÉ', Cedula: '3001', Cubierto: 'Sí' });
    expect(runnerCalls.at(-1)?.[0]).toBe('ROLLBACK');
  });
});
