import { describe, it, expect, vi } from 'vitest';
import { ExternalCrossService } from './external-cross.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { PART_SIZE } from '../shared/in-parts.js';

function buildService(
  matches: Partial<Affiliate>[],
  inCampaignRows: unknown[],
) {
  const affiliatesRepository = mockRepository<Affiliate>();
  vi.mocked(affiliatesRepository.find).mockResolvedValue(
    matches as Affiliate[],
  );
  vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue({
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    getRawMany: vi
      .fn()
      .mockResolvedValue([{ leaderCedula: '2001', total: '4' }]),
  } as never);
  const query = vi
    .mocked(affiliatesRepository.manager.query)
    .mockResolvedValue(inCampaignRows);
  return { service: new ExternalCrossService(affiliatesRepository), query };
}

const affiliate = (cedula: string) =>
  ({
    personCedula: cedula,
    leaderCedula: '2001',
    person: { firstName: 'MARÍA', lastName: 'ROJAS' },
    leader: {
      coordinatorCedula: '1001',
      person: { firstName: 'CARLOS', lastName: 'RUIZ' },
      coordinator: { person: { firstName: 'ANA', lastName: 'GÓMEZ' } },
    },
  }) as unknown as Affiliate;

describe('ExternalCrossService — comparar con otra base', () => {
  it('de las que no son afiliados, marca las que están en la campaña con otro rol (el de más arriba), en el orden de la lista', async () => {
    const { service, query } = buildService(
      [affiliate('111')],
      [
        {
          cedula: '444',
          firstName: 'LUIS',
          lastName: 'PARRA',
          isCoordinator: false,
          isLeader: false,
        },
        {
          cedula: '222',
          firstName: 'ANA',
          lastName: 'GÓMEZ',
          isCoordinator: true,
          isLeader: true,
        },
        {
          cedula: '555',
          firstName: 'SANDRA',
          lastName: 'VEGA',
          isCoordinator: false,
          isLeader: true,
        },
      ],
    );

    const result = await service.cross(['111', '222', '333', '444', '555']);

    expect(result.totalCoincidencias).toBe(1);
    expect(result.noCoincidencias).toEqual(['222', '333', '444', '555']);
    expect(result.enCampana).toEqual([
      { cedula: '222', nombre: 'ANA GÓMEZ', rol: 'coordinator' },
      { cedula: '444', nombre: 'LUIS PARRA', rol: 'person' },
      { cedula: '555', nombre: 'SANDRA VEGA', rol: 'leader' },
    ]);
    // Solo pregunta por las que no coincidieron
    expect(query.mock.calls[0][1]).toEqual([['222', '333', '444', '555']]);
  });

  it('con todas coincidiendo no pregunta nada más', async () => {
    const { service, query } = buildService([affiliate('111')], []);
    expect((await service.cross(['111'])).enCampana).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('una lista enorme va a la base por partes', async () => {
    const { service, query } = buildService([], []);
    const cedulas = Array.from({ length: PART_SIZE * 2 + 5 }, (_, i) =>
      String(1_000_000 + i),
    );
    await service.cross(cedulas);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls.map((c) => (c[1] as string[][])[0].length)).toEqual(
      [PART_SIZE, PART_SIZE, 5],
    );
  });
});
