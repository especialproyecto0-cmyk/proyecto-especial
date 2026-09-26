import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync } from 'fs';
import { DBFFile } from 'dbffile';
import { CensusService } from './census.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { CensusExtraRecord } from './census-extra-record.entity.js';

// census.service.ts nunca toca archivos de verdad en las pruebas — se
// mockean 'fs' (existsSync) y 'dbffile' (DBFFile.open) completos.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>();
  return { ...actual, existsSync: vi.fn(), statSync: vi.fn() };
});
vi.mock('dbffile', () => ({ DBFFile: { open: vi.fn() } }));

function fluentSelectBuilder(rows: any[]) {
  return { select: vi.fn().mockReturnThis(), getRawMany: vi.fn().mockResolvedValue(rows) };
}

function buildService(options: { affiliateRows: any[]; catalog?: any[]; extraRecords?: any[] }) {
  const affiliatesRepository = mockRepository<Affiliate>();
  const votingPlacesRepository = mockRepository<VotingPlace>();
  const extraRecordsRepository = mockRepository<CensusExtraRecord>();

  vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(options.affiliateRows) as any);
  vi.mocked(votingPlacesRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(options.catalog ?? []) as any);
  vi.mocked(extraRecordsRepository.find).mockResolvedValue(options.extraRecords ?? []);

  const affiliatesManagerQuery = vi.fn().mockResolvedValue(undefined);
  (affiliatesRepository as any).manager = { query: affiliatesManagerQuery };
  const votingPlacesManagerQuery = vi.fn().mockResolvedValue(undefined);
  (votingPlacesRepository as any).manager = { query: votingPlacesManagerQuery };

  const service = new CensusService(affiliatesRepository, votingPlacesRepository, extraRecordsRepository);
  return { service, affiliatesManagerQuery, votingPlacesManagerQuery, extraRecordsRepository };
}

describe('CensusService', () => {
  beforeEach(() => {
    vi.mocked(existsSync).mockReturnValue(true);
  });

  it('should be defined', () => {
    const { service } = buildService({ affiliateRows: [] });
    expect(service).toBeDefined();
  });

  describe('crossAffiliates() — registros extra (Excel) por encima del cruce oficial', () => {
    // Divipol conoce dos puestos: el "oficial" (pue=1) y uno que solo un
    // registro extra va a nombrar (pue=2, "PUESTO NUEVO") — así se puede
    // comprobar que la localidad de un registro extra SÍ se resuelve cuando
    // el nombre coincide con divipol.dbf.
    const divipolRecords = [
      {
        DIVDEP: 1, DIVMUN: 1, DIVZON: 1, DIVPUE: 1,
        DIVNOMDEP: 'ATLANTICO', DIVNOMMUN: 'BARRANQUILLA', DIVNOMPUE: 'PUESTO OFICIAL', DIVDIRPUE: 'CALLE OFICIAL', DIVNOMLOC: 'NORTE',
      },
      {
        DIVDEP: 1, DIVMUN: 1, DIVZON: 1, DIVPUE: 2,
        DIVNOMDEP: 'ATLANTICO', DIVNOMMUN: 'BARRANQUILLA', DIVNOMPUE: 'PUESTO NUEVO', DIVDIRPUE: 'CALLE NUEVA', DIVNOMLOC: 'SUR',
      },
    ];
    // Solo A100 está en el censo oficial (puesto=1, mesa 5). A999 y A555 NO
    // aparecen — normalmente saldrían "no encontrados".
    const censoRecords = [{ CENCED: 'A100', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 5 }];

    function mockDbfFiles() {
      vi.mocked(DBFFile.open).mockImplementation(async (path: any) => {
        const records = String(path).endsWith('divipol.dbf') ? divipolRecords : censoRecords;
        return { readRecords: vi.fn().mockResolvedValue(records) } as any;
      });
    }

    it('reemplaza el puesto oficial y agrega cédulas que el censo no traía, según los registros extra', async () => {
      mockDbfFiles();
      const extraRecords = [
        // A100 SÍ estaba en el censo oficial (PUESTO OFICIAL) — este registro
        // extra debe reemplazarlo por PUESTO NUEVO (y resolverle localidad SUR).
        { cedula: 'A100', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO NUEVO', address: 'CALLE NUEVA', mesa: '9' },
        // A999 NO estaba en el censo oficial — con el registro extra debe
        // pasar a "encontrado", pero sin localidad (su puesto no está en divipol).
        { cedula: 'A999', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO A MANO', address: 'CALLE A MANO', mesa: '1' },
      ];
      const { service, affiliatesManagerQuery } = buildService({
        affiliateRows: [{ personCedula: 'A100' }, { personCedula: 'A999' }, { personCedula: 'A555' }],
        extraRecords,
      });

      const summary = await service.crossAffiliates();

      // A555 (sin censo y sin registro extra) sigue "no encontrado" — los
      // otros dos cuentan como encontrados gracias a los registros extra.
      expect(summary).toEqual({ total: 3, found: 2, notFound: 1, extraApplied: 2 });

      expect(affiliatesManagerQuery).toHaveBeenCalledTimes(1);
      const [, values] = affiliatesManagerQuery.mock.calls[0];
      expect(values).toEqual([
        // A100: reemplazado por el registro extra — dept/muni/place/addr/mesa
        // del Excel, localidad SUR resuelta por nombre, zona SIN TOCAR (sigue
        // siendo la del cruce oficial).
        'A100', 'ATLANTICO', 'BARRANQUILLA', '01', 'SUR', 'PUESTO NUEVO', 'CALLE NUEVA', '9', 'found', 'X|BARRANQUILLA|PUESTO NUEVO',
        // A999: no estaba en el censo oficial (zona null) — el registro extra
        // lo vuelve "encontrado", pero su puesto no está en divipol => sin localidad.
        'A999', 'ATLANTICO', 'BARRANQUILLA', null, null, 'PUESTO A MANO', 'CALLE A MANO', '1', 'found', 'X|BARRANQUILLA|PUESTO A MANO',
        // A555: sin censo oficial y sin registro extra — sigue "no encontrado" tal cual.
        'A555', null, null, null, null, null, null, null, 'not_found', null,
      ]);
    });

    it('sin registros extra, el cruce oficial funciona igual que siempre (no rompe nada)', async () => {
      mockDbfFiles();
      const { service, affiliatesManagerQuery } = buildService({
        affiliateRows: [{ personCedula: 'A100' }, { personCedula: 'A555' }],
        extraRecords: [],
      });

      const summary = await service.crossAffiliates();
      expect(summary).toEqual({ total: 2, found: 1, notFound: 1, extraApplied: 0 });

      const [, values] = affiliatesManagerQuery.mock.calls[0];
      expect(values).toEqual([
        'A100', 'ATLANTICO', 'BARRANQUILLA', '01', 'NORTE', 'PUESTO OFICIAL', 'CALLE OFICIAL', '5', 'found', 'X|BARRANQUILLA|PUESTO OFICIAL',
        'A555', null, null, null, null, null, null, null, 'not_found', null,
      ]);
    });
  });

  describe('uploadExtraRecords()', () => {
    it('rechaza filas sin cédula/departamento/municipio/puesto sin guardar nada de ellas', async () => {
      vi.mocked(existsSync).mockReturnValue(false); // sin divipol.dbf cargado todavía
      const { service, extraRecordsRepository } = buildService({ affiliateRows: [] });

      const result = await service.uploadExtraRecords([
        { cedula: '', departmentName: 'X', municipalityName: 'Y', placeName: 'Z' },
        { cedula: '123', departmentName: '', municipalityName: 'Y', placeName: 'Z' },
      ]);

      expect(result.saved).toBe(0);
      expect(result.results.every((r) => !r.success)).toBe(true);
      expect(extraRecordsRepository.upsert).not.toHaveBeenCalled();
    });

    it('sin divipol.dbf cargado, guarda las filas válidas pero sin resolver ninguna localidad', async () => {
      vi.mocked(existsSync).mockReturnValue(false);
      const { service, extraRecordsRepository } = buildService({ affiliateRows: [] });

      const result = await service.uploadExtraRecords([
        { cedula: '123', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO X', address: 'CL 1', mesa: '2' },
      ]);

      expect(result.saved).toBe(1);
      expect(result.resolvedLocalities).toBe(0);
      expect(extraRecordsRepository.upsert).toHaveBeenCalledWith(
        [{ cedula: '123', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO X', address: 'CL 1', mesa: '2' }],
        ['cedula'],
      );
    });
  });
});
