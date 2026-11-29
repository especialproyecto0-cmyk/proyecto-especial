import { describe, it, expect, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { ExternalCrossService, EXTERNAL_CROSS_BUSY } from './external-cross.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { PART_SIZE } from '../shared/in-parts.js';

type Row = Record<string, unknown>;
const isMatchQuery = (sql: string) => sql.includes('FROM affiliates a');

// manager.query responde según la consulta: las coincidencias (afiliados) o los que están en la campaña con otro rol
function buildService(matches: Row[], inCampaignRows: unknown[], matchQuery?: (part: string[]) => Promise<Row[]>) {
  const affiliatesRepository = mockRepository<Affiliate>();
  vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue({
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    getRawMany: vi.fn().mockResolvedValue([{ leaderCedula: '2001', total: '4' }]),
  } as never);
  const query = vi.mocked(affiliatesRepository.manager.query).mockImplementation((async (sql: string, params: unknown[]) => {
    if (!isMatchQuery(sql)) return inCampaignRows;
    const part = (params[0] as string[]) ?? [];
    if (matchQuery) return matchQuery(part);
    return matches.filter((m) => part.includes(m.cedula as string));
  }) as never);
  const calls = (match: boolean) => query.mock.calls.filter((c) => isMatchQuery(c[0] as string) === match);
  return { service: new ExternalCrossService(affiliatesRepository), query, calls, affiliatesRepository };
}

const affiliate = (cedula: string) => ({
  cedula,
  nombre: 'MARÍA ROJAS',
  leaderCedula: '2001',
  leaderNombre: 'CARLOS RUIZ',
  coordinatorCedula: '1001',
  coordinatorNombre: 'ANA GÓMEZ',
});

describe('ExternalCrossService — comparar con otra base', () => {
  it('de las que no son afiliados, marca las que están en la campaña con otro rol (el de más arriba), en el orden de la lista', async () => {
    const { service, calls } = buildService(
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
    expect(calls(false)[0][1]).toEqual([['222', '333', '444', '555']]);
  });

  it('con todas coincidiendo no pregunta nada más', async () => {
    const { service, calls } = buildService([affiliate('111')], []);
    expect((await service.cross(['111'])).enCampana).toEqual([]);
    expect(calls(false)).toHaveLength(0);
  });

  it('una lista enorme va a la base por partes', async () => {
    const { service, calls } = buildService([], []);
    const cedulas = Array.from({ length: PART_SIZE * 2 + 5 }, (_, i) => String(1_000_000 + i));
    await service.cross(cedulas);
    for (const match of [true, false]) {
      expect(calls(match).map((c) => (c[1] as string[][])[0].length)).toEqual([PART_SIZE, PART_SIZE, 5]);
    }
  });

  // n.º 62: antes traía cada afiliado entero con sus cinco relaciones (1,4 GB con 287 mil coincidencias)
  it('trae solo lo que se muestra, con SQL directo, y arma el resultado y el ranking con eso', async () => {
    const { service, calls, affiliatesRepository } = buildService([affiliate('111'), affiliate('112')], []);
    const result = await service.cross(['111', '112', '999']);
    expect(affiliatesRepository.find).not.toHaveBeenCalled();
    const sql = calls(true)[0][0] as string;
    expect(sql).toContain('a."personCedula" = ANY($1::text[])');
    expect(sql).not.toMatch(/SELECT \*|a\.\*/);
    expect(result.coincidencias).toEqual([affiliate('111'), affiliate('112')]);
    expect(result.ranking).toEqual([
      {
        leaderCedula: '2001',
        leaderNombre: 'CARLOS RUIZ',
        coordinatorCedula: '1001',
        coordinatorNombre: 'ANA GÓMEZ',
        coincidencias: 2,
        totalAfiliados: 4,
        porcentaje: 50,
      },
    ]);
    expect(result).toMatchObject({ totalExterno: 3, totalCoincidencias: 2, totalNoCoincidencias: 1, noCoincidencias: ['999'] });
  });

  it('una comparación a la vez: la segunda espera a que termine la primera', async () => {
    let release!: () => void;
    const started: string[] = [];
    const { service } = buildService([], [], async (part) => {
      started.push(part[0]);
      if (part[0] === 'A') await new Promise<void>((resolve) => (release = resolve));
      return [];
    });
    const first = service.cross(['A']);
    await vi.waitFor(() => expect(started).toEqual(['A']));
    const second = service.cross(['B']);
    await new Promise((r) => setTimeout(r, 20));
    expect(started).toEqual(['A']);
    release();
    await first;
    await second;
    expect(started).toEqual(['A', 'B']);
  });

  it('si ya hay varias esperando, dice que vuelva luego en vez de guardarlas todas en memoria', async () => {
    let release!: () => void;
    const { service } = buildService([], [], async (part) => {
      if (part[0] === 'A') await new Promise<void>((resolve) => (release = resolve));
      return [];
    });
    const first = service.cross(['A']);
    await vi.waitFor(() => expect(release).toBeDefined());
    const waiting = [service.cross(['B']), service.cross(['C']), service.cross(['D'])];
    await expect(service.cross(['E'])).rejects.toThrow(ConflictException);
    await expect(service.cross(['E'])).rejects.toThrow(EXTERNAL_CROSS_BUSY);
    release();
    await Promise.all([first, ...waiting]);
  });
});
