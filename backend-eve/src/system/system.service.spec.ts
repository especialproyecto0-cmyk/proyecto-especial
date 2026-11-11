import { afterEach, describe, it, expect, vi } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';
import { setPhotoStorageForTests } from '../storage/photo-storage.js';
import { In } from 'typeorm';
import { SystemService } from './system.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';
import { Person } from '../people/person.entity.js';
import { SystemSetting } from './system-setting.entity.js';

// Query builder "de mentira" que soporta el mismo encadenado (delete/from/
// where/andWhere/execute) que usan wipeAll() y las demás acciones de borrado.
function fluentDeleteBuilder() {
  return {
    delete: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({}),
  };
}

// Para orphanedGeocodedPersonsQuery() (where/andWhere/select/getCount/getRawMany)
// — forma distinta a fluentDeleteBuilder, así que se sobreescribe el mock de
// peopleRepository.createQueryBuilder puntualmente en cada prueba que lo necesite.
function fluentSelectBuilder() {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {
    where: vi.fn(),
    andWhere: vi.fn(),
    select: vi.fn(),
    addSelect: vi.fn(),
    getCount: vi.fn(),
    getRawMany: vi.fn(),
  };
  for (const key of ['where', 'andWhere', 'select', 'addSelect']) qb[key].mockReturnValue(qb);
  return qb;
}

function buildService(tenancy?: { currentSecurityCode: () => string }) {
  const affiliatesRepository = mockRepository<Affiliate>();
  const claimAttemptsRepository = mockRepository<AffiliateClaimAttempt>();
  const leadersRepository = mockRepository<Leader>();
  const coordinatorsRepository = mockRepository<Coordinator>();
  const groupsRepository = mockRepository<Group>();
  const peopleRepository = mockRepository<Person>();
  const settingsRepository = mockRepository<SystemSetting>();

  vi.mocked(affiliatesRepository.createQueryBuilder).mockReturnValue(fluentDeleteBuilder() as any);
  vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue(fluentDeleteBuilder() as any);
  vi.mocked(coordinatorsRepository.createQueryBuilder).mockReturnValue(fluentDeleteBuilder() as any);
  vi.mocked(groupsRepository.createQueryBuilder).mockReturnValue(fluentDeleteBuilder() as any);
  vi.mocked(claimAttemptsRepository.createQueryBuilder).mockReturnValue(fluentDeleteBuilder() as any);
  const personsQb = fluentDeleteBuilder();
  vi.mocked(peopleRepository.createQueryBuilder).mockReturnValue(personsQb as any);
  vi.mocked(peopleRepository.count).mockResolvedValue(0);

  const service = new SystemService(
    affiliatesRepository,
    claimAttemptsRepository,
    leadersRepository,
    coordinatorsRepository,
    groupsRepository,
    peopleRepository,
    settingsRepository,
    tenancy as never,
  );

  return { service, personsQb, peopleRepository, affiliatesRepository, leadersRepository, coordinatorsRepository, settingsRepository };
}

describe('SystemService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('código de seguridad de cada campaña', () => {
    it('sin campañas (o sin cambiarlo), es el de siempre', async () => {
      const { service } = buildService();
      await expect(service.wipeAll('000000')).rejects.toThrow('Código de seguridad incorrecto');
      await expect(service.wipeAll('189220')).resolves.toBeDefined();
    });

    it('con el código propio de la campaña, el de siempre ya no sirve', async () => {
      const { service } = buildService({ currentSecurityCode: () => '482913' });
      await expect(service.wipeAll('189220')).rejects.toThrow('Código de seguridad incorrecto');
      await expect(service.wipeLeader('123', '189220')).rejects.toThrow('Código de seguridad incorrecto');
      await expect(service.wipeAffiliatesByCedulas(['1'], '189220')).rejects.toThrow('Código de seguridad incorrecto');
      await expect(service.wipeAll('482913')).resolves.toBeDefined();
    });
  });

  describe('wipeAll()', () => {
    it('rechaza un código de seguridad incorrecto sin borrar nada', async () => {
      const { service, personsQb } = buildService();
      await expect(service.wipeAll('000000')).rejects.toThrow('Código de seguridad incorrecto');
      expect(personsQb.execute).not.toHaveBeenCalled();
    });

    // Regresión: un Pedagogo (o Reviewer) sin credencial de acceso pero con
    // notas/asignaciones/revisiones de fotos guardadas (que sobreviven a
    // propósito a "Borrar TODO") tiene una llave foránea REAL desde esas
    // tablas hacia persons — si el borrado de Personas no las excluye
    // también, Postgres revienta con una violación de llave foránea (bug
    // real reportado por Jorge). Esta prueba fija que las 5 tablas quedan
    // excluidas, no solo "users".
    it('al borrar Personas huérfanas, excluye a quien siga referenciado por historial que sobrevive', async () => {
      const { service, personsQb } = buildService();
      await service.wipeAll('189220');

      expect(personsQb.where).toHaveBeenCalledWith(expect.stringContaining('FROM users'));
      const excludedTables = ['pedagogy_notes', 'pedagogy_assignments', 'affiliate_photo_reviews', 'affiliate_pedagogy_assignments', 'affiliate_pedagogy_photos'];
      for (const table of excludedTables) {
        expect(personsQb.andWhere).toHaveBeenCalledWith(expect.stringContaining(`FROM ${table}`));
      }
      expect(personsQb.execute).toHaveBeenCalledTimes(1);
    });

    // Pedido explícito de Jorge: cada geocodificación cuesta plata real (API
    // de Google Maps), así que quien ya se geocodificó sobrevive a "Borrar
    // TODO" — si se vuelve a subir la misma cédula, la carga masiva se
    // reconecta sola con esas coordenadas en vez de volver a pagar por ellas.
    it('al borrar Personas huérfanas, excluye a quien ya se geocodificó', async () => {
      const { service, personsQb } = buildService();
      await service.wipeAll('189220');

      expect(personsQb.andWhere).toHaveBeenCalledWith(expect.stringContaining('"geocodedAt" IS NULL'));
    });

    // Igual quien tiene foto de la persona: si se vuelve a subir la misma cédula, la foto sigue ahí
    it('al borrar Personas huérfanas, excluye a quien tiene foto de la persona', async () => {
      const { service, personsQb } = buildService();
      await service.wipeAll('189220');

      expect(personsQb.andWhere).toHaveBeenCalledWith(expect.stringContaining('"photoPath" IS NULL'));
    });
  });

  describe('municipio que ven los Líderes', () => {
    function withSetting() {
      const built = buildService();
      const row = { id: 1, hideNotFoundFromLeaders: false, requireLocation: true, leadersMunicipality: null } as SystemSetting;
      vi.mocked(built.settingsRepository.findOneBy).mockResolvedValue(row);
      vi.mocked(built.settingsRepository.save).mockImplementation(async (s) => s as SystemSetting);
      return { ...built, row };
    }

    it('se guarda sin espacios, y vacío vuelve a "todos"', async () => {
      const { service } = withSetting();
      expect((await service.updateSettings({ leadersMunicipality: '  BARRANQUILLA ' })).leadersMunicipality).toBe('BARRANQUILLA');
      expect((await service.updateSettings({ leadersMunicipality: '' })).leadersMunicipality).toBeNull();
      expect((await service.updateSettings({ leadersMunicipality: null })).leadersMunicipality).toBeNull();
    });

    it('cambiar un interruptor no toca el municipio, y no se cuela nada más', async () => {
      const { service, row } = withSetting();
      row.leadersMunicipality = 'SOLEDAD';
      const result = await service.updateSettings({ hideNotFoundFromLeaders: true, id: 7 } as never);
      expect(result).toMatchObject({ hideNotFoundFromLeaders: true, leadersMunicipality: 'SOLEDAD', requireLocation: true });
      expect(row.id).toBe(1);
    });

    it('«Los líderes solo ven nombre y cédula» se prende y se apaga, y empieza apagado', async () => {
      const { service } = withSetting();
      expect((await service.getSettings()).leadersOnlyNameAndCedula).toBe(false);
      expect((await service.updateSettings({ leadersOnlyNameAndCedula: true })).leadersOnlyNameAndCedula).toBe(true);
      expect((await service.updateSettings({ leadersOnlyNameAndCedula: 'sí' })).leadersOnlyNameAndCedula).toBe(true);
      expect((await service.updateSettings({ leadersOnlyNameAndCedula: false })).leadersOnlyNameAndCedula).toBe(false);
    });

    it('rechaza un municipio absurdo', async () => {
      const { service } = withSetting();
      await expect(service.updateSettings({ leadersMunicipality: 'X'.repeat(121) })).rejects.toThrow('Ese municipio no es válido');
    });
  });

  describe('borrar un coordinador', () => {
    // Antes se borraban los afiliados de a un líder por vez (y se contaban
    // igual): con muchos líderes eran muchas idas y vueltas a la base.
    it('borra los afiliados de todos sus líderes en una sola vez', async () => {
      const { service, affiliatesRepository, leadersRepository, coordinatorsRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([{ personCedula: '1' }, { personCedula: '2' }] as Leader[]);
      vi.mocked(affiliatesRepository.delete).mockResolvedValue({ affected: 7, raw: [] });
      vi.mocked(leadersRepository.delete).mockResolvedValue({ affected: 2, raw: [] });
      vi.mocked(coordinatorsRepository.delete).mockResolvedValue({ affected: 1, raw: [] });

      const result = await service.wipeCoordinator('99', '189220');

      expect(affiliatesRepository.delete).toHaveBeenCalledTimes(1);
      expect(affiliatesRepository.delete).toHaveBeenCalledWith({ leaderCedula: In(['1', '2']) });
      expect(result).toEqual({ deleted: { affiliates: 7, leaders: 2, coordinators: 1 } });
    });

    it('sin líderes no intenta borrar afiliados, y la vista previa cuenta de una vez', async () => {
      const { service, affiliatesRepository, leadersRepository, coordinatorsRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([]);
      vi.mocked(leadersRepository.delete).mockResolvedValue({ affected: 0, raw: [] });
      vi.mocked(coordinatorsRepository.delete).mockResolvedValue({ affected: 1, raw: [] });

      expect(await service.wipeCoordinator('99', '189220')).toEqual({ deleted: { affiliates: 0, leaders: 0, coordinators: 1 } });
      expect(affiliatesRepository.delete).not.toHaveBeenCalled();

      vi.mocked(leadersRepository.find).mockResolvedValue([{ personCedula: '1' }, { personCedula: '2' }] as Leader[]);
      vi.mocked(affiliatesRepository.count).mockResolvedValue(7);
      expect(await service.previewCoordinatorWipe('99')).toEqual({ leaders: 2, affiliates: 7 });
      expect(affiliatesRepository.count).toHaveBeenCalledTimes(1);
    });
  });

  describe('purga de Personas geocodificadas huérfanas', () => {
    it('previewPurgeOrphanedGeocodedPersons cuenta cuántas hay', async () => {
      const { service, peopleRepository } = buildService();
      const qb = fluentSelectBuilder();
      qb.getCount.mockResolvedValue(5);
      vi.mocked(peopleRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.previewPurgeOrphanedGeocodedPersons();
      expect(result).toEqual({ persons: 5 });
    });

    it('purgeOrphanedGeocodedPersons sin huérfanas no borra nada', async () => {
      const { service, peopleRepository } = buildService();
      const qb = fluentSelectBuilder();
      qb.getRawMany.mockResolvedValue([]);
      vi.mocked(peopleRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.purgeOrphanedGeocodedPersons();
      expect(result).toEqual({ deleted: 0 });
      expect(peopleRepository.delete).not.toHaveBeenCalled();
    });

    it('purgeOrphanedGeocodedPersons borra las cédulas huérfanas encontradas', async () => {
      const { service, peopleRepository } = buildService();
      const qb = fluentSelectBuilder();
      qb.getRawMany.mockResolvedValue([{ cedula: 'a' }, { cedula: 'b' }]);
      vi.mocked(peopleRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.purgeOrphanedGeocodedPersons();
      expect(result).toEqual({ deleted: 2 });
      expect(peopleRepository.delete).toHaveBeenCalledWith({ cedula: In(['a', 'b']) });
    });

    it('purgeOrphanedGeocodedPersons incluye a las que solo tienen foto, y les borra la foto y su miniatura', async () => {
      const deleted: string[] = [];
      const send = vi.fn(async (cmd: { input: { Delete: { Objects: Array<{ Key: string }> } } }) => {
        deleted.push(...cmd.input.Delete.Objects.map((o) => o.Key));
        return {};
      });
      setPhotoStorageForTests({ client: { send } as unknown as S3Client, bucket: 'eve-imagenes' });
      const { service, peopleRepository } = buildService();
      const qb = fluentSelectBuilder();
      qb.getRawMany.mockResolvedValue([
        { cedula: 'a', photoPath: 'c1/personas/a/k1.jpg' },
        { cedula: 'b', photoPath: null },
      ]);
      vi.mocked(peopleRepository.createQueryBuilder).mockReturnValue(qb as any);

      expect(await service.purgeOrphanedGeocodedPersons()).toEqual({ deleted: 2 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"photoPath" IS NOT NULL'));
      expect(deleted.sort()).toEqual(['c1/miniaturas/personas/a/k1.jpg', 'c1/personas/a/k1.jpg']);
    });
  });
});

afterEach(() => setPhotoStorageForTests(null));
