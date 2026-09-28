import { describe, it, expect, vi } from 'vitest';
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

function buildService() {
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
  );

  return { service, personsQb };
}

describe('SystemService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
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
  });
});
