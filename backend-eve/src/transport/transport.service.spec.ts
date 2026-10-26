import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { In } from 'typeorm';
import { TransportService } from './transport.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { geocodeAddress } from '../shared/google-geocoding.util.js';
import { GEOCODE_STOP } from '../shared/geocode-batch.js';

// Google de mentira: ninguna prueba sale a internet
vi.mock('../shared/google-geocoding.util.js', async (original) => ({
  ...(await original<typeof import('../shared/google-geocoding.util.js')>()),
  geocodeAddress: vi.fn().mockResolvedValue({ kind: 'found', lat: 10.98, lng: -74.8 }),
}));

// Query builder "de mentira" encadenable — cada método de encadenado se
// devuelve a sí mismo, y clone() devuelve el MISMO objeto (no una copia
// independiente) porque para las pruebas de getGeocodeStatus solo importa
// el orden en que se resuelven los getCount(), no aislar cada clon.
function fluentQueryBuilder() {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {
    innerJoin: vi.fn(),
    innerJoinAndSelect: vi.fn(),
    leftJoinAndSelect: vi.fn(),
    where: vi.fn(),
    andWhere: vi.fn(),
    orderBy: vi.fn(),
    addOrderBy: vi.fn(),
    select: vi.fn(),
    clone: vi.fn(),
    getMany: vi.fn(),
    getCount: vi.fn(),
    getRawMany: vi.fn(),
  };
  for (const key of ['innerJoin', 'innerJoinAndSelect', 'leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'select']) {
    qb[key].mockReturnValue(qb);
  }
  qb.clone.mockReturnValue(qb);
  return qb;
}

function buildService() {
  const affiliatesRepository = mockRepository<Affiliate>();
  const peopleRepository = mockRepository<Person>();
  const service = new TransportService(affiliatesRepository, peopleRepository);
  return { service, affiliatesRepository, peopleRepository };
}

describe('TransportService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('scope inválido', () => {
    it('rechaza un scope que no sea "leader" ni "coordinator"', async () => {
      const { service } = buildService();
      // @ts-expect-error probamos justo el caso inválido
      await expect(service.getTransportReport('bogus', 'x')).rejects.toThrow(BadRequestException);
    });
  });

  describe('getTransportReport()', () => {
    it('filtra por leaderCedula cuando scope es "leader"', async () => {
      const { service, affiliatesRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getMany.mockResolvedValue([]);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      await service.getTransportReport('leader', 'lider-1');

      expect(qb.where).toHaveBeenCalledWith('a.leaderCedula = :cedula', { cedula: 'lider-1' });
    });

    it('filtra por coordinatorCedula del líder cuando scope es "coordinator"', async () => {
      const { service, affiliatesRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getMany.mockResolvedValue([]);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      await service.getTransportReport('coordinator', 'coord-1');

      expect(qb.where).toHaveBeenCalledWith('leader.coordinatorCedula = :cedula', { cedula: 'coord-1' });
    });

    it('calcula la distancia cuando la casa y el puesto tienen coordenadas, y la deja en null si falta alguna', async () => {
      const { service, affiliatesRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getMany.mockResolvedValue([
        {
          personCedula: 'af-1',
          leaderCedula: 'lider-1',
          leader: { person: { firstName: 'Juan', lastName: 'Torres' } },
          person: { firstName: 'Ana', lastName: 'Perez', address: 'Calle 1', neighborhood: 'Centro', municipality: 'Barranquilla', lat: 10.98, lng: -74.8 },
          votingPlace: 'Colegio X',
          votingAddress: 'Calle 2',
          votingPlaceRef: { lat: 10.99, lng: -74.81 },
        },
        {
          personCedula: 'af-2',
          leaderCedula: 'lider-1',
          leader: { person: { firstName: 'Juan', lastName: 'Torres' } },
          person: { firstName: 'Luis', lastName: 'Gomez', address: 'Calle 3', neighborhood: null, municipality: 'Barranquilla', lat: null, lng: null },
          votingPlace: 'Colegio Y',
          votingAddress: 'Calle 4',
          votingPlaceRef: { lat: 10.99, lng: -74.81 },
        },
        {
          personCedula: 'af-3',
          leaderCedula: 'lider-1',
          leader: { person: { firstName: 'Juan', lastName: 'Torres' } },
          person: { firstName: 'Rosa', lastName: 'Diaz', address: 'Calle 5', neighborhood: null, municipality: 'Barranquilla', lat: 10.98, lng: -74.8 },
          votingPlace: 'Colegio Z',
          votingAddress: 'Calle 6',
          votingPlaceRef: null,
        },
      ] as never);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      const rows = await service.getTransportReport('leader', 'lider-1');

      expect(rows[0].homeGeocoded).toBe(true);
      expect(rows[0].votingPlaceGeocoded).toBe(true);
      expect(rows[0].distanceMeters).toBeGreaterThan(0);
      expect(rows[0].leaderCedula).toBe('lider-1');
      expect(rows[0].leaderName).toBe('Juan Torres');

      expect(rows[1].homeGeocoded).toBe(false);
      expect(rows[1].distanceMeters).toBeNull();

      expect(rows[2].votingPlaceGeocoded).toBe(false);
      expect(rows[2].distanceMeters).toBeNull();
    });
  });

  describe('getGeocodeStatus()', () => {
    it('devuelve los 4 conteos en el orden total/pending/geocoded/failed, y "running" del estado interno', async () => {
      const { service, affiliatesRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getCount
        .mockResolvedValueOnce(10) // total
        .mockResolvedValueOnce(3) // pending
        .mockResolvedValueOnce(6) // geocoded
        .mockResolvedValueOnce(1); // failed
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      const status = await service.getGeocodeStatus('coordinator', 'coord-1');

      expect(status).toEqual({ total: 10, geocoded: 6, pending: 3, failed: 1, running: false, problem: null });
    });
  });

  describe('retryFailedGeocodes()', () => {
    it('sin fallidos, no actualiza nada', async () => {
      const { service, affiliatesRepository, peopleRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getRawMany.mockResolvedValue([]);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      const result = await service.retryFailedGeocodes('leader', 'lider-1');

      expect(result).toEqual({ reset: 0 });
      expect(peopleRepository.update).not.toHaveBeenCalled();
    });

    it('con fallidos, limpia el geocodedAt de esas cédulas', async () => {
      const { service, affiliatesRepository, peopleRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getRawMany.mockResolvedValue([{ personCedula: 'af-1' }, { personCedula: 'af-2' }]);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      const result = await service.retryFailedGeocodes('leader', 'lider-1');

      expect(result).toEqual({ reset: 2 });
      const [criteria, patch] = vi.mocked(peopleRepository.update).mock.calls[0];
      expect((criteria as { cedula: ReturnType<typeof In> }).cedula).toEqual(In(['af-1', 'af-2']));
      expect(patch).toEqual({ geocodedAt: null });
    });
  });

  describe('startGeocoding()', () => {
    it('no deja arrancar una segunda corrida mientras la primera sigue en curso', async () => {
      const { service, affiliatesRepository } = buildService();
      const qb = fluentQueryBuilder();
      let resolveGetMany!: (rows: unknown[]) => void;
      qb.getMany.mockReturnValue(new Promise((resolve) => { resolveGetMany = resolve; }));
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);

      const first = await service.startGeocoding('leader', 'lider-1');
      expect(first).toEqual({ started: true });

      const second = await service.startGeocoding('leader', 'lider-1');
      expect(second).toEqual({ started: false });

      resolveGetMany([]);
    });
  });

  describe('registros del servidor', () => {
    it('al ubicar direcciones no escribe cédulas ni direcciones, solo cuántos', async () => {
      const { service, affiliatesRepository, peopleRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getMany.mockResolvedValue([
        {
          personCedula: '72345678',
          person: { address: 'CALLE 45B # 23-10', neighborhood: 'LAS PALMAS', municipality: 'BARRANQUILLA', geocodedAddress: null, geocodedAt: null },
        },
      ]);
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);
      vi.mocked(peopleRepository.update).mockResolvedValue({} as never);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      await service.startGeocoding('leader', '1002');
      await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 ubicado(s)')));

      const logged = warn.mock.calls.map((c) => c.map(String).join(' ')).join('\n');
      expect(logged).not.toMatch(/72345678|1002|45B|LAS PALMAS|BARRANQUILLA|10\.98/);
      expect(peopleRepository.update).toHaveBeenCalledWith({ cedula: '72345678' }, expect.objectContaining({ lat: 10.98, lng: -74.8 }));
      warn.mockRestore();
    });
  });

  it('si la clave de Google falla, no marca nada como "no encontrada" y la pantalla dice por qué', async () => {
    const { service, affiliatesRepository, peopleRepository } = buildService();
    const qb = fluentQueryBuilder();
    qb.getMany.mockResolvedValue(
      ['1', '2', '3'].map((c) => ({ personCedula: c, person: { address: `CALLE ${c}`, geocodedAddress: null, geocodedAt: null } })),
    );
    qb.getCount.mockResolvedValue(3);
    vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(qb as never);
    vi.mocked(geocodeAddress).mockResolvedValue({ kind: 'error', reason: 'key' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await service.startGeocoding('leader', '1002');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('Transporte: terminó.'));

    expect(peopleRepository.update).not.toHaveBeenCalled();
    expect((await service.getGeocodeStatus('leader', '1002')).problem).toBe(GEOCODE_STOP.key);
    warn.mockRestore();
    vi.mocked(geocodeAddress).mockResolvedValue({ kind: 'found', lat: 10.98, lng: -74.8 });
  });
});

