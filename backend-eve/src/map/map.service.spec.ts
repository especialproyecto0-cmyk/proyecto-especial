import { describe, it, expect, vi } from 'vitest';
import { MapService } from './map.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';

function buildService(leadersOnlyNameAndCedula: boolean) {
  const affiliatesRepository = mockRepository<Affiliate>();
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
    mockRepository<VotingPlace>(),
    settingsRepository,
  );
  return { service, query: vi.mocked(affiliatesRepository.manager.query) };
}

const leader = { role: 'leader', personCedula: '2001' };
const coordinator = { role: 'coordinator', personCedula: '1001' };

// Todas las rutas del mapa, como las llama el controlador
const everyRoute = (service: MapService, user: typeof leader) => [
  () => service.getMap(user, {}),
  () => service.affiliatesAtPlace(user, {}, 'BARRANQUILLA|01|COL. SAN JOSÉ'),
  () => service.getRecentPhotoUploads(user, {}, 15),
  () => service.unlocatedAffiliates(user, {}, 'noCensus', 25, 0),
  () => service.buildExportRows(user, {}),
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
