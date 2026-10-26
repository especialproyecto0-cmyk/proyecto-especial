import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { canUseSearchIndex, likePattern, personSearchCondition } from '../people/person-search.js';

function fullName(person: { firstName: string; lastName: string } | null | undefined): string {
  return person ? `${person.firstName} ${person.lastName}` : 'Sin asignar';
}

// Resultado de buscar "por cualquier campo" (cédula, nombre, teléfono, email,
// dirección, barrio...) — puede caer en un Afiliado, un Líder, un Coordinador,
// o en una Persona que no tiene ningún rol todavía. Siempre trae la cadena
// completa hacia arriba, para no tener que ir a buscarla aparte.
export type LookupResult =
  | { type: 'coordinator'; person: Person; groupName: string | null; leaderCount: number; affiliateCount: number }
  | { type: 'leader'; person: Person; coordinatorName: string; groupName: string | null; affiliateCount: number }
  | { type: 'affiliate'; person: Person; leaderName: string; coordinatorName: string; groupName: string | null }
  | { type: 'person'; person: Person };

@Injectable()
export class LookupService {
  constructor(
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
  ) {}

  async search(rawQuery: string | undefined): Promise<LookupResult[]> {
    const query = rawQuery?.trim();
    if (!query) return [];

    const like = likePattern(query);
    const qb = this.peopleRepository.createQueryBuilder('person');
    // Con 3 letras o más, el índice (ver person-search.ts): rápido, sin
    // tildes, y nombre y apellido juntos. Con menos, como siempre.
    if (canUseSearchIndex(query)) qb.where(personSearchCondition('person', ':like'), { like });
    else
      qb.where('person.cedula ILIKE :like', { like })
        .orWhere('person.firstName ILIKE :like', { like })
        .orWhere('person.lastName ILIKE :like', { like })
        .orWhere('person.phone ILIKE :like', { like })
        .orWhere('person.phone2 ILIKE :like', { like })
        .orWhere('person.email ILIKE :like', { like })
        .orWhere('person.address ILIKE :like', { like })
        .orWhere('person.neighborhood ILIKE :like', { like });
    const people = await qb.take(25).getMany();

    if (people.length === 0) return [];
    const cedulas = people.map((p) => p.cedula);

    const [coordinators, leaders, affiliates] = await Promise.all([
      this.coordinatorsRepository.find({ where: { personCedula: In(cedulas) }, relations: ['person', 'group'] }),
      this.leadersRepository.find({
        where: { personCedula: In(cedulas) },
        relations: ['person', 'coordinator', 'coordinator.person', 'coordinator.group'],
      }),
      this.affiliatesRepository.find({
        where: { personCedula: In(cedulas) },
        relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'leader.coordinator.group'],
      }),
    ]);

    const coordinatorCedulas = coordinators.map((c) => c.personCedula);

    // Para contar líderes y afiliados de un Coordinador encontrado hace falta
    // TODOS sus líderes (no solo los que también coincidieron con la búsqueda).
    const leadersUnderFoundCoordinators = coordinatorCedulas.length
      ? await this.leadersRepository.find({ where: { coordinatorCedula: In(coordinatorCedulas) } })
      : [];

    const leaderCountByCoordinator = new Map<string, number>();
    for (const l of leadersUnderFoundCoordinators) {
      leaderCountByCoordinator.set(l.coordinatorCedula, (leaderCountByCoordinator.get(l.coordinatorCedula) ?? 0) + 1);
    }

    const directLeaderCedulas = leaders.map((l) => l.personCedula);
    const relevantLeaderCedulas = [...new Set([...directLeaderCedulas, ...leadersUnderFoundCoordinators.map((l) => l.personCedula)])];

    const affiliateCountsRaw: Array<{ leaderCedula: string; count: string }> = relevantLeaderCedulas.length
      ? await this.affiliatesRepository
          .createQueryBuilder('affiliate')
          .select('affiliate.leaderCedula', 'leaderCedula')
          .addSelect('COUNT(*)', 'count')
          .where('affiliate.leaderCedula IN (:...cedulas)', { cedulas: relevantLeaderCedulas })
          .groupBy('affiliate.leaderCedula')
          .getRawMany()
      : [];

    const affiliateCountByLeader = new Map<string, number>();
    for (const row of affiliateCountsRaw) affiliateCountByLeader.set(row.leaderCedula, Number(row.count));

    const affiliateCountByCoordinator = new Map<string, number>();
    for (const l of leadersUnderFoundCoordinators) {
      const current = affiliateCountByCoordinator.get(l.coordinatorCedula) ?? 0;
      affiliateCountByCoordinator.set(l.coordinatorCedula, current + (affiliateCountByLeader.get(l.personCedula) ?? 0));
    }

    const coordinatorByCedula = new Map(coordinators.map((c) => [c.personCedula, c]));
    const leaderByCedula = new Map(leaders.map((l) => [l.personCedula, l]));
    const affiliateByCedula = new Map(affiliates.map((a) => [a.personCedula, a]));

    return people.map((person): LookupResult => {
      const coordinator = coordinatorByCedula.get(person.cedula);
      if (coordinator) {
        return {
          type: 'coordinator',
          person,
          groupName: coordinator.group?.name ?? null,
          leaderCount: leaderCountByCoordinator.get(person.cedula) ?? 0,
          affiliateCount: affiliateCountByCoordinator.get(person.cedula) ?? 0,
        };
      }

      const leader = leaderByCedula.get(person.cedula);
      if (leader) {
        return {
          type: 'leader',
          person,
          coordinatorName: fullName(leader.coordinator?.person),
          groupName: leader.coordinator?.group?.name ?? null,
          affiliateCount: affiliateCountByLeader.get(person.cedula) ?? 0,
        };
      }

      const affiliate = affiliateByCedula.get(person.cedula);
      if (affiliate) {
        return {
          type: 'affiliate',
          person,
          leaderName: fullName(affiliate.leader?.person),
          coordinatorName: fullName(affiliate.leader?.coordinator?.person),
          groupName: affiliate.leader?.coordinator?.group?.name ?? null,
        };
      }

      return { type: 'person', person };
    });
  }
}
