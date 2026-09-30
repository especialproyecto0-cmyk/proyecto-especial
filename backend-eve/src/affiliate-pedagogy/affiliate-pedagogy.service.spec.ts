import { describe, it, expect, vi } from 'vitest';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';
import { AffiliatePedagogyPhoto } from './affiliate-pedagogy-photo.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User } from '../users/user.entity.js';

function buildService() {
  const roundsRepository = mockRepository<AffiliatePedagogyRound>();
  const assignmentsRepository = mockRepository<AffiliatePedagogyAssignment>();
  const photosRepository = mockRepository<AffiliatePedagogyPhoto>();
  const affiliatesRepository = mockRepository<Affiliate>();
  const leadersRepository = mockRepository<Leader>();
  const usersRepository = mockRepository<User>();
  const claimAttemptsRepository = mockRepository<AffiliateClaimAttempt>();

  const service = new AffiliatePedagogyService(
    roundsRepository,
    assignmentsRepository,
    photosRepository,
    affiliatesRepository,
    leadersRepository,
    usersRepository,
    claimAttemptsRepository,
  );

  return { service, affiliatesRepository, claimAttemptsRepository };
}

describe('AffiliatePedagogyService.confirmDeletions()', () => {
  // La seguridad de todo el flujo de "eliminar por Excel" (sin botón de
  // eliminar en la app) depende de que esto NUNCA borre una cédula que no
  // esté marcada por un Pedagogo — así un Excel mal armado (una cédula
  // escrita a mano, repetida, o de alguien que nunca se marcó) no puede
  // borrar a nadie por accidente.
  it('solo borra cédulas que existen Y están marcadas — el resto se reporta sin tocar nada', async () => {
    const { service, affiliatesRepository, claimAttemptsRepository } = buildService();

    vi.mocked(affiliatesRepository.find).mockResolvedValue([
      { personCedula: 'A1', pedagogyFlagReason: 'fallecio' } as Affiliate,
      { personCedula: 'A2', pedagogyFlagReason: null } as Affiliate, // existe, pero NO está marcado
      // A3 no existe en absoluto
    ]);

    const result = await service.confirmDeletions(['A1', 'A2', 'A3']);

    expect(result.deleted).toBe(1);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { cedula: 'A2', reason: 'No está marcado para eliminar por ningún Pedagogo' },
        { cedula: 'A3', reason: 'No existe un afiliado con esa cédula' },
      ]),
    );
    expect(affiliatesRepository.delete).toHaveBeenCalledTimes(1);
    const [deletedWhere] = vi.mocked(affiliatesRepository.delete).mock.calls[0];
    expect(deletedWhere).toEqual({ personCedula: expect.anything() });
    expect(claimAttemptsRepository.delete).toHaveBeenCalledTimes(1);
  });

  it('cédulas repetidas en el archivo se borran una sola vez', async () => {
    const { service, affiliatesRepository } = buildService();
    vi.mocked(affiliatesRepository.find).mockResolvedValue([{ personCedula: 'A1', pedagogyFlagReason: 'otro' } as Affiliate]);

    const result = await service.confirmDeletions(['A1', 'A1', ' A1 ']);

    expect(result.deleted).toBe(1);
    expect(result.skipped).toEqual([]);
  });

  it('un archivo vacío (o solo filas en blanco) no toca la base de datos', async () => {
    const { service, affiliatesRepository } = buildService();

    const result = await service.confirmDeletions(['', '   ']);

    expect(result).toEqual({ deleted: 0, skipped: [] });
    expect(affiliatesRepository.find).not.toHaveBeenCalled();
    expect(affiliatesRepository.delete).not.toHaveBeenCalled();
  });
});
