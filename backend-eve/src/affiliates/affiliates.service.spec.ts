import { describe, it, expect, vi } from 'vitest';
import { AffiliatesService } from './affiliates.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliateClaimAttempt } from './affiliate-claim-attempt.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { AffiliatePhotoReview } from './affiliate-photo-review.entity.js';

function buildService() {
  const affiliatesRepository = mockRepository<Affiliate>();
  const peopleRepository = mockRepository<Person>();
  const leadersRepository = mockRepository<Leader>();
  const claimAttemptsRepository = mockRepository<AffiliateClaimAttempt>();
  const settingsRepository = mockRepository<SystemSetting>();
  const photoReviewsRepository = mockRepository<AffiliatePhotoReview>();

  const service = new AffiliatesService(
    affiliatesRepository,
    peopleRepository,
    leadersRepository,
    claimAttemptsRepository,
    settingsRepository,
    photoReviewsRepository,
  );

  return { service, affiliatesRepository, photoReviewsRepository };
}

// Query builder "de mentira" con los mismos métodos encadenados (fluent) que
// usan los métodos de borrado de historial de Revisión de Fotos.
function fluentQueryBuilder() {
  return {
    where: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    getCount: vi.fn(),
    execute: vi.fn(),
  };
}

describe('AffiliatesService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('reviewPhoto — decidir y cambiar la decisión', () => {
    const withPhoto = (photoStatus: string) => ({ personCedula: '123', photoPath: 'eve-afiliados/123', photoStatus }) as Affiliate;

    it('cambia una foto rechazada por error a aprobada, con quién y cuándo', async () => {
      const { service, affiliatesRepository, photoReviewsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(withPhoto('rejected'));
      await service.reviewPhoto('123', 'approved', 'rev-1');
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '123' },
        expect.objectContaining({ photoStatus: 'approved', reviewedByCedula: 'rev-1', reviewedAt: expect.any(Date) }),
      );
      expect(photoReviewsRepository.manager.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'), ['123', 'approved', 'rev-1']);
    });

    it('"volver a por validar" borra la decisión y su copia de respaldo', async () => {
      const { service, affiliatesRepository, photoReviewsRepository } = buildService();
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(withPhoto('approved'));
      await service.reviewPhoto('123', 'uploaded', 'rev-1');
      expect(affiliatesRepository.update).toHaveBeenCalledWith(
        { personCedula: '123' },
        { photoStatus: 'uploaded', reviewedAt: null, reviewedByCedula: null },
      );
      expect(photoReviewsRepository.delete).toHaveBeenCalledWith({ affiliateCedula: '123' });
      expect(photoReviewsRepository.manager.query).not.toHaveBeenCalled();
    });

    it('rechaza decisiones inválidas y afiliados sin foto', async () => {
      const { service, affiliatesRepository } = buildService();
      await expect(service.reviewPhoto('123', 'borrado' as any, 'rev-1')).rejects.toThrow('Decisión inválida');
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(null);
      await expect(service.reviewPhoto('123', 'approved', 'rev-1')).rejects.toThrow('Afiliado no encontrado');
      vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '123', photoPath: null, photoStatus: 'pending' } as any);
      await expect(service.reviewPhoto('123', 'approved', 'rev-1')).rejects.toThrow('no tiene foto');
      expect(affiliatesRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('historial de Revisión de Fotos — borrado definitivo', () => {
    it('previewDeleteAllPhotoReviews / deleteAllPhotoReviews cuentan y borran TODAS las decisiones', async () => {
      const { service, photoReviewsRepository } = buildService();
      vi.mocked(photoReviewsRepository.count).mockResolvedValue(15);

      const preview = await service.previewDeleteAllPhotoReviews();
      expect(preview).toEqual({ count: 15 });

      const qb = fluentQueryBuilder();
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);
      const result = await service.deleteAllPhotoReviews();
      expect(result).toEqual({ deleted: 15 });
      expect(qb.from).toHaveBeenCalledWith(AffiliatePhotoReview);
    });

    it('previewDeletePhotoReviewsForLeader filtra por el líder ACTUAL de cada afiliado', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getCount.mockResolvedValue(5);
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.previewDeletePhotoReviewsForLeader('lider-1');
      expect(result).toEqual({ count: 5 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"leaderCedula" = :leaderCedula'), { leaderCedula: 'lider-1' });
    });

    it('deletePhotoReviewsForLeader borra solo las de ese líder y devuelve cuántas', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.execute.mockResolvedValue({ affected: 5 });
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.deletePhotoReviewsForLeader('lider-1');
      expect(result).toEqual({ deleted: 5 });
      expect(qb.from).toHaveBeenCalledWith(AffiliatePhotoReview);
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"leaderCedula" = :leaderCedula'), { leaderCedula: 'lider-1' });
    });

    it('previewDeletePhotoReviewsForCoordinator filtra por TODOS los líderes de ese coordinador', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.getCount.mockResolvedValue(12);
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.previewDeletePhotoReviewsForCoordinator('coord-1');
      expect(result).toEqual({ count: 12 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"coordinatorCedula" = :coordinatorCedula'), {
        coordinatorCedula: 'coord-1',
      });
    });

    it('deletePhotoReviewsForCoordinator borra las de todos los líderes de ese coordinador', async () => {
      const { service, photoReviewsRepository } = buildService();
      const qb = fluentQueryBuilder();
      qb.execute.mockResolvedValue({ affected: 12 });
      vi.mocked(photoReviewsRepository.createQueryBuilder).mockReturnValue(qb as any);

      const result = await service.deletePhotoReviewsForCoordinator('coord-1');
      expect(result).toEqual({ deleted: 12 });
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('"coordinatorCedula" = :coordinatorCedula'), {
        coordinatorCedula: 'coord-1',
      });
    });
  });
});
