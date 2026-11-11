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
