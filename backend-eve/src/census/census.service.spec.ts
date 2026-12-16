import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, statSync } from 'fs';
import { DBFFile } from 'dbffile';
import { CensusService } from './census.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { CensusExtraRecord } from './census-extra-record.entity.js';
import { CensusRecord } from './census-record.entity.js';
import { checkDbfFile, readDbfRecords } from '../scripts/dbf.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { CENSUS_OFF_MESSAGE } from './census-switch.js';

// census.service.ts nunca toca archivos de verdad en las pruebas — se
// mockean 'fs' (existsSync), 'dbffile' (DBFFile.open, solo para divipol.dbf
// ahora) y el generador de lectura de censo.dbf por lotes.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>();
  return { ...actual, existsSync: vi.fn(), statSync: vi.fn() };
});
vi.mock('dbffile', () => ({ DBFFile: { open: vi.fn() } }));
vi.mock('../scripts/dbf.js', () => ({ readDbfRecords: vi.fn(), checkDbfFile: vi.fn(), DbfDamagedError: class DbfDamagedError extends Error {} }));

function fluentSelectBuilder(rows: any[]) {
  return { select: vi.fn().mockReturnThis(), getRawMany: vi.fn().mockResolvedValue(rows) };
}

function buildService(options: {
  affiliateRows: any[];
  catalog?: any[];
  extraRecords?: any[];
  censusRecords?: any[];
  voterCounts?: any[];
}) {
  const affiliatesRepository = mockRepository<Affiliate>();
  const votingPlacesRepository = mockRepository<VotingPlace>();
  const extraRecordsRepository = mockRepository<CensusExtraRecord>();
  const censusRecordsRepository = mockRepository<CensusRecord>();

  vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(options.affiliateRows) as any);
  vi.mocked(votingPlacesRepository.createQueryBuilder).mockReturnValue(fluentSelectBuilder(options.catalog ?? []) as any);
  vi.mocked(extraRecordsRepository.find).mockResolvedValue(options.extraRecords ?? []);
  // count() > 0 por defecto: la mayoría de las pruebas asumen que el censo
  // YA está importado — el caso "sin censo importado" se prueba aparte.
  vi.mocked(censusRecordsRepository.count).mockResolvedValue(options.censusRecords?.length ?? 1);
  vi.mocked(censusRecordsRepository.findBy).mockResolvedValue(options.censusRecords ?? []);

  const affiliatesManagerQuery = vi.fn().mockResolvedValue(undefined);
  (affiliatesRepository as any).manager = { query: affiliatesManagerQuery };
  const votingPlacesManagerQuery = vi.fn().mockResolvedValue(undefined);
  (votingPlacesRepository as any).manager = { query: votingPlacesManagerQuery };
  const censusRecordsManagerQuery = vi.fn().mockResolvedValue(options.voterCounts ?? []);
  (censusRecordsRepository as any).manager = { query: censusRecordsManagerQuery };

  const service = new CensusService(affiliatesRepository, votingPlacesRepository, extraRecordsRepository, censusRecordsRepository);
  return {
    service,
    affiliatesRepository,
    affiliatesManagerQuery,
    votingPlacesManagerQuery,
    extraRecordsRepository,
    censusRecordsRepository,
    censusRecordsManagerQuery,
  };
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
        DIVDEP: 1, DIVMUN: 1, DIVZON: 3, DIVPUE: 2,
        DIVNOMDEP: 'ATLANTICO', DIVNOMMUN: 'BARRANQUILLA', DIVNOMPUE: 'PUESTO NUEVO', DIVDIRPUE: 'CALLE NUEVA', DIVNOMLOC: 'SUR',
      },
    ];
    // Solo A100 está en el censo oficial (puesto=1, mesa 5), YA IMPORTADO en
    // census_records (ya no se lee censo.dbf en crossAffiliates). A999 y A555
    // NO aparecen — normalmente saldrían "no encontrados".
    const censusRecords = [{ cedula: 'A100', depCode: '01', munCode: '001', zonCode: '01', pueCode: '01', mesa: '5' }];

    function mockDivipolFile() {
      vi.mocked(DBFFile.open).mockResolvedValue({ readRecords: vi.fn().mockResolvedValue(divipolRecords) } as any);
    }

    it('reemplaza el puesto oficial y agrega cédulas que el censo no traía, según los registros extra', async () => {
      mockDivipolFile();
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
        censusRecords,
      });

      const summary = await service.crossAffiliates();

      // A555 (sin censo y sin registro extra) sigue "no encontrado" — los
      // otros dos cuentan como encontrados gracias a los registros extra.
      expect(summary).toEqual({ total: 3, found: 2, notFound: 1, extraApplied: 2 });

      expect(affiliatesManagerQuery).toHaveBeenCalledTimes(1);
      const [, values] = affiliatesManagerQuery.mock.calls[0];
      expect(values).toEqual([
        // A100: reemplazado por el registro extra — dept/muni/place/addr/mesa
        // del Excel, localidad SUR y zona 03 resueltas por nombre contra
        // divipol (NO la zona 01 del puesto oficial viejo).
        'A100', 'ATLANTICO', 'BARRANQUILLA', '03', 'SUR', 'PUESTO NUEVO', 'CALLE NUEVA', '9', 'found', 'X|BARRANQUILLA|PUESTO NUEVO',
        // A999: no estaba en el censo oficial (zona null) — el registro extra
        // lo vuelve "encontrado", pero su puesto no está en divipol => sin localidad.
        'A999', 'ATLANTICO', 'BARRANQUILLA', null, null, 'PUESTO A MANO', 'CALLE A MANO', '1', 'found', 'X|BARRANQUILLA|PUESTO A MANO',
        // A555: sin censo oficial y sin registro extra — sigue "no encontrado" tal cual.
        'A555', null, null, null, null, null, null, null, 'not_found', null,
      ]);
    });

    it('un registro extra a un puesto que divipol no conoce no arrastra la zona del puesto oficial viejo', async () => {
      mockDivipolFile();
      const { service, affiliatesManagerQuery } = buildService({
        affiliateRows: [{ personCedula: 'A100' }],
        extraRecords: [
          { cedula: 'A100', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO A MANO', address: null, mesa: null },
        ],
        censusRecords,
      });

      await service.crossAffiliates();

      const [, values] = affiliatesManagerQuery.mock.calls[0];
      expect(values).toEqual(['A100', 'ATLANTICO', 'BARRANQUILLA', null, null, 'PUESTO A MANO', null, null, 'found', 'X|BARRANQUILLA|PUESTO A MANO']);
    });

    it('extraApplied cuenta solo los registros que cayeron sobre un afiliado, no todos los guardados', async () => {
      mockDivipolFile();
      const { service } = buildService({
        affiliateRows: [{ personCedula: 'A100' }],
        extraRecords: [
          { cedula: 'A100', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO NUEVO', address: null, mesa: '1' },
          // No es afiliado (todavía) — queda guardado, pero no se aplica a nadie.
          { cedula: 'NO-AFILIADO', departmentName: 'ATLANTICO', municipalityName: 'BARRANQUILLA', placeName: 'PUESTO NUEVO', address: null, mesa: '2' },
        ],
        censusRecords,
      });

      const summary = await service.crossAffiliates();
      expect(summary).toEqual({ total: 1, found: 1, notFound: 0, extraApplied: 1 });
    });

    it('sin registros extra, el cruce oficial funciona igual que siempre (no rompe nada)', async () => {
      mockDivipolFile();
      const { service, affiliatesManagerQuery } = buildService({
        affiliateRows: [{ personCedula: 'A100' }, { personCedula: 'A555' }],
        extraRecords: [],
        censusRecords,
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

  describe('crossAffiliates() — sin censo importado en la base de datos', () => {
    it('rechaza con un mensaje claro en vez de intentar cruzar contra una tabla vacía', async () => {
      const { service } = buildService({ affiliateRows: [], censusRecords: [] });
      await expect(service.crossAffiliates()).rejects.toThrow('No hay censo importado en la base de datos');
    });
  });

  describe('getStatus()', () => {
    it('incluye cuántos registros de censo hay ya importados en la base de datos', async () => {
      vi.mocked(statSync).mockReturnValue({ size: 0, mtime: new Date() } as never);
      const { service, censusRecordsRepository } = buildService({ affiliateRows: [], censusRecords: [{}, {}, {}] });
      vi.mocked(censusRecordsRepository.count).mockResolvedValue(3);

      const status = await service.getStatus();

      expect(status.censoRecordsInDb).toBe(3);
    });
  });

  describe('importación de censo.dbf a la base de datos', () => {
    it('startCensoImport() no deja arrancar una segunda corrida mientras la primera sigue en curso', async () => {
      // La primera se queda leyendo los afiliados hasta que la prueba la suelte
      let release!: (rows: unknown[]) => void;
      vi.mocked(checkDbfFile).mockReturnValue({ recordCount: 0 } as never);
      vi.mocked(readDbfRecords).mockReturnValue([] as never);

      const { service, censusRecordsRepository, affiliatesRepository } = buildService({ affiliateRows: [] });
      vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        getRawMany: () => new Promise((resolve) => (release = resolve)),
      } as never);
      vi.mocked(censusRecordsRepository.upsert).mockResolvedValue({} as never);
      vi.mocked(censusRecordsRepository.createQueryBuilder).mockReturnValue({
        delete: vi.fn().mockReturnValue({ where: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue({ affected: 0 }) }),
      } as never);

      vi.mocked(existsSync).mockReturnValue(true);
      const first = await service.startCensoImport();
      expect(first).toEqual({ started: true });

      const second = await service.startCensoImport();
      expect(second).toEqual({ started: false });

      release([]);
    });

    it('no arranca si censo.dbf no se ha subido (ni en disco ni en Amazon)', async () => {
      vi.mocked(existsSync).mockReturnValue(false);
      const { service } = buildService({ affiliateRows: [] });

      expect(await service.startCensoImport()).toEqual({ started: false });
      // y no queda "ocupado": un segundo intento vuelve a revisar
      expect(await service.startCensoImport()).toEqual({ started: false });
    });

    it('importa las filas con cédula, descarta las que no traen cédula, y borra lo que quedó de una corrida anterior', async () => {
      vi.mocked(checkDbfFile).mockReturnValue({ recordCount: 3 } as never);
      vi.mocked(readDbfRecords).mockReturnValue([
        { CENCED: 'A100', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 5 },
        { CENCED: 'A200', CENDEP: 3, CENMUN: 1, CENZON: 2, CENPUE: 10, CENMESA: '' },
        { CENCED: '', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 2, CENMESA: 3 }, // sin cédula: se descarta
      ] as never);

      // Por defecto (sin CENSO_FULL=true) solo entran cédulas que ya son
      // afiliados — A100 y A200 lo son, así que ambas pasan el filtro.
      const { service, censusRecordsRepository } = buildService({
        affiliateRows: [{ personCedula: 'A100' }, { personCedula: 'A200' }],
      });
      vi.mocked(censusRecordsRepository.upsert).mockResolvedValue({} as never);
      const deleteExecute = vi.fn().mockResolvedValue({ affected: 12 });
      const deleteWhere = vi.fn().mockReturnValue({ execute: deleteExecute });
      vi.mocked(censusRecordsRepository.createQueryBuilder).mockReturnValue({ delete: vi.fn().mockReturnValue({ where: deleteWhere }) } as never);

      // importCensoToDb es privado y se llama solo (fire-and-forget) desde
      // startCensoImport — se invoca directo para poder esperar a que termine
      // y revisar el resultado de forma determinística.
      await (service as unknown as { importCensoToDb(): Promise<void> }).importCensoToDb();

      expect(censusRecordsRepository.upsert).toHaveBeenCalledTimes(1);
      const [rows, conflictCols] = vi.mocked(censusRecordsRepository.upsert).mock.calls[0];
      expect(conflictCols).toEqual(['cedula']);
      expect(rows).toHaveLength(2); // la fila sin cédula no entra
      expect(rows).toEqual([
        expect.objectContaining({ cedula: 'A100', depCode: '01', munCode: '001', zonCode: '01', pueCode: '01', mesa: '5' }),
        expect.objectContaining({ cedula: 'A200', depCode: '03', munCode: '001', zonCode: '02', pueCode: '10', mesa: '' }),
      ]);
      // Ambas filas de esta corrida comparten el mismo importRunId.
      expect((rows[0] as CensusRecord).importRunId).toBe((rows[1] as CensusRecord).importRunId);

      expect(deleteWhere).toHaveBeenCalledWith('"importRunId" != :runId', { runId: (rows[0] as CensusRecord).importRunId });

      const status = await service.getCensoImportStatus();
      expect(status.running).toBe(false);
      expect(status.imported).toBe(2);
      expect(status.total).toBe(3);
    });

    it('una cédula repetida en el archivo: se queda la última y la importación sigue, y dice cuántas', async () => {
      vi.mocked(checkDbfFile).mockReturnValue({ recordCount: 4 } as never);
      vi.mocked(readDbfRecords).mockReturnValue([
        { CENCED: 'A100', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 5 },
        { CENCED: 'A200', CENDEP: 3, CENMUN: 1, CENZON: 2, CENPUE: 10, CENMESA: 2 },
        { CENCED: 'A100', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 7, CENMESA: 9 }, // otra vez, con otro puesto
        { CENCED: 'A300', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 1 },
      ] as never);
      const { service, censusRecordsRepository } = buildService({ affiliateRows: [{ personCedula: 'A100' }, { personCedula: 'A200' }, { personCedula: 'A300' }] });
      vi.mocked(censusRecordsRepository.upsert).mockResolvedValue({} as never);
      vi.mocked(censusRecordsRepository.count).mockResolvedValue(3);
      vi.mocked(censusRecordsRepository.createQueryBuilder).mockReturnValue({
        delete: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue({ affected: 0 }),
      } as never);

      await (service as unknown as { importCensoToDb(): Promise<void> }).importCensoToDb();

      const [rows] = vi.mocked(censusRecordsRepository.upsert).mock.calls[0];
      expect(rows.map((r) => (r as CensusRecord).cedula).sort()).toEqual(['A100', 'A200', 'A300']);
      expect(rows.find((r) => (r as CensusRecord).cedula === 'A100')).toMatchObject({ pueCode: '07', mesa: '9' });
      const status = await service.getCensoImportStatus();
      expect(status).toMatchObject({ running: false, imported: 4, total: 4, duplicates: 1 });
    });

    it('sin CENSO_FULL, descarta cédulas del censo que no son afiliados (para no llenar el disco de un plan gratis)', async () => {
      vi.mocked(checkDbfFile).mockReturnValue({ recordCount: 2 } as never);
      vi.mocked(readDbfRecords).mockReturnValue([
        { CENCED: 'A100', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 5 }, // afiliado
        { CENCED: 'X999', CENDEP: 1, CENMUN: 1, CENZON: 1, CENPUE: 1, CENMESA: 5 }, // NO es afiliado
      ] as never);

      const { service, censusRecordsRepository } = buildService({ affiliateRows: [{ personCedula: 'A100' }] });
      vi.mocked(censusRecordsRepository.upsert).mockResolvedValue({} as never);
      vi.mocked(censusRecordsRepository.createQueryBuilder).mockReturnValue({
        delete: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ execute: vi.fn().mockResolvedValue({ affected: 0 }) }) }),
      } as never);

      await (service as unknown as { importCensoToDb(): Promise<void> }).importCensoToDb();

      const [rows] = vi.mocked(censusRecordsRepository.upsert).mock.calls[0];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ cedula: 'A100' });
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

    it('un archivo grande se guarda por partes, y una cédula repetida queda con la última fila', async () => {
      vi.mocked(existsSync).mockReturnValue(false);
      const { service, extraRecordsRepository } = buildService({ affiliateRows: [] });
      const rows = Array.from({ length: 4_500 }, (_, i) => ({ cedula: String(i), departmentName: 'D', municipalityName: 'M', placeName: 'P' }));
      rows.push({ cedula: '7', departmentName: 'D', municipalityName: 'M', placeName: 'OTRO' });

      const result = await service.uploadExtraRecords(rows);

      expect(result.saved).toBe(4_500);
      const parts = vi.mocked(extraRecordsRepository.upsert).mock.calls.map(([part]) => part as Array<{ cedula: string; placeName: string }>);
      expect(parts.map((p) => p.length)).toEqual([2_000, 2_000, 500]);
      expect(parts.flat().find((r) => r.cedula === '7')?.placeName).toBe('OTRO');
    });
  });

  // Punto 67 (ADR 0018): una campaña a la que el Super Admin le quitó el censo no cruza, ni
  // desde su pantalla ni desde la del Super Admin, y un cruce que ya iba deja de guardar.
  describe('campaña sin censo (punto 67)', () => {
    const inCampaign = <T>(campaignId: number, fn: () => Promise<T>) => tenantStorage.run({ campaignId, dataSource: {} as never }, fn);
    const oneDivipol = () =>
      vi.mocked(DBFFile.open).mockResolvedValue({
        readRecords: vi.fn().mockResolvedValue([
          { DIVDEP: 1, DIVMUN: 1, DIVZON: 1, DIVPUE: 1, DIVNOMDEP: 'ATLANTICO', DIVNOMMUN: 'BARRANQUILLA', DIVNOMPUE: 'PUESTO', DIVDIRPUE: 'CALLE', DIVNOMLOC: 'NORTE' },
        ]),
      } as any);
    const records = [{ cedula: 'A100', depCode: '01', munCode: '001', zonCode: '01', pueCode: '01', mesa: '5' }];

    it('sin censo: no cruza, con el mensaje para el Admin, y no toca a nadie', async () => {
      oneDivipol();
      const { service, censusRecordsManagerQuery, affiliatesManagerQuery } = buildService({ affiliateRows: [{ personCedula: 'A100' }], censusRecords: records });
      censusRecordsManagerQuery.mockResolvedValueOnce([{ enabled: false }]);
      await expect(inCampaign(4, () => service.crossAffiliates())).rejects.toThrow(ForbiddenException);
      expect(censusRecordsManagerQuery.mock.calls[0][0]).toContain('"censusEnabled"');
      expect(censusRecordsManagerQuery.mock.calls[0][1]).toEqual([4]);
      expect(affiliatesManagerQuery).not.toHaveBeenCalled();
      censusRecordsManagerQuery.mockResolvedValueOnce([{ enabled: false }]);
      await expect(inCampaign(4, () => service.assertCensusOn())).rejects.toThrow(CENSUS_OFF_MESSAGE);
    });

    it('con censo: cruza, y cada lote revisa en la base que la campaña lo siga teniendo', async () => {
      oneDivipol();
      const { service, censusRecordsManagerQuery, affiliatesManagerQuery } = buildService({ affiliateRows: [{ personCedula: 'A100' }], censusRecords: records });
      censusRecordsManagerQuery.mockResolvedValueOnce([{ enabled: true }]);
      const summary = await inCampaign(4, () => service.crossAffiliates());
      expect(summary).toMatchObject({ total: 1, found: 1 });
      const [sql, values] = affiliatesManagerQuery.mock.calls[0];
      expect(sql).toContain(`AND COALESCE((SELECT c."censusEnabled" FROM public.campaigns c WHERE c.id = $11), true)`);
      expect(values).toHaveLength(11);
      expect(values[10]).toBe(4);
    });

    // n.º 61: dos «Cruzar» a la vez en la misma campaña (dos clics, dos pestañas, el Admin y el cruce solo de la Edil)
    it('un cruce a la vez por campaña: el segundo dice que espere; otra campaña sí cruza; al terminar se puede otra vez', async () => {
      oneDivipol();
      const { service, affiliatesManagerQuery } = buildService({ affiliateRows: [{ personCedula: 'A100' }], censusRecords: records });
      let release!: () => void;
      affiliatesManagerQuery.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
      const first = inCampaign(4, () => service.crossAffiliates());
      await vi.waitFor(() => expect(affiliatesManagerQuery).toHaveBeenCalledTimes(1));
      await expect(inCampaign(4, () => service.crossAffiliates())).rejects.toThrow(ConflictException);
      await expect(inCampaign(4, () => service.crossAffiliates())).rejects.toThrow('Ya se está cruzando el censo de esta campaña');
      await expect(inCampaign(5, () => service.crossAffiliates())).resolves.toMatchObject({ total: 1, found: 1 });
      let done = false;
      void service.crossDone(4).then(() => (done = true));
      await new Promise((r) => setTimeout(r, 0));
      expect(done).toBe(false);
      release();
      await expect(first).resolves.toMatchObject({ total: 1, found: 1 });
      await vi.waitFor(() => expect(done).toBe(true));
      await expect(inCampaign(4, () => service.crossAffiliates())).resolves.toMatchObject({ total: 1 });
    });

    it('si el cruce falla, la campaña queda libre para volver a cruzar', async () => {
      oneDivipol();
      const { service, affiliatesManagerQuery } = buildService({ affiliateRows: [{ personCedula: 'A100' }], censusRecords: records });
      affiliatesManagerQuery.mockRejectedValueOnce(new Error('se cayó la base'));
      await expect(inCampaign(4, () => service.crossAffiliates())).rejects.toThrow('se cayó la base');
      await expect(inCampaign(4, () => service.crossAffiliates())).resolves.toMatchObject({ total: 1 });
    });

    it('el Super Admin (sin campaña en su pedido) no pasa por la revisión', async () => {
      const { service, censusRecordsManagerQuery } = buildService({ affiliateRows: [] });
      await service.assertCensusOn();
      expect(censusRecordsManagerQuery).not.toHaveBeenCalled();
    });
  });
});
