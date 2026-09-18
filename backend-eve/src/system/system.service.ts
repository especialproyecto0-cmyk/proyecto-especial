import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';

@Injectable()
export class SystemService {
  constructor(
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator) private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Group) private readonly groupsRepository: Repository<Group>,
  ) { }

  // Borra TODA la jerarquía (Grupos, Coordinadores, Líderes, Afiliados).
  // Las Personas y los Usuarios (credenciales) NO se tocan — la gente sigue
  // pudiendo iniciar sesión, aunque no vean datos hasta que se recargue todo de nuevo.
  async wipeAll(specialCode: string) {
    if (specialCode !== '189220') {
      throw new Error('Código de seguridad incorrecto');
    }

    // Orden importante: primero lo que depende de otras tablas, al final lo más "base"
    const affiliatesCount = await this.affiliatesRepository.count();
    const leadersCount = await this.leadersRepository.count();
    const coordinatorsCount = await this.coordinatorsRepository.count();
    const groupsCount = await this.groupsRepository.count();

    // Usamos DELETE (no TRUNCATE / .clear()) porque en Postgres, TRUNCATE exige
    // que TODAS las tablas relacionadas se vacíen juntas en la misma instrucción,
    // aunque ya estén vacías — DELETE sí respeta el orden fila por fila, tabla por tabla.
    await this.affiliatesRepository.createQueryBuilder().delete().from(Affiliate).execute();
    await this.leadersRepository.createQueryBuilder().delete().from(Leader).execute();
    await this.coordinatorsRepository.createQueryBuilder().delete().from(Coordinator).execute();
    await this.groupsRepository.createQueryBuilder().delete().from(Group).execute();

    return {
      deleted: {
        affiliates: affiliatesCount,
        leaders: leadersCount,
        coordinators: coordinatorsCount,
        groups: groupsCount,
      },
    };
  }

  // Borra un Coordinador puntual, en cascada: sus Líderes, y los Afiliados de esos Líderes.
  // Tampoco toca Personas ni Usuarios — si quieres quitarle también el acceso, usa el panel de Credenciales.
  async wipeCoordinator(coordinatorCedula: string) {
    const leaders = await this.leadersRepository.find({ where: { coordinatorCedula } });
    const leaderCedulas = leaders.map((l) => l.personCedula);

    let affiliatesDeleted = 0;
    for (const leaderCedula of leaderCedulas) {
      const result = await this.affiliatesRepository.delete({ leaderCedula });
      affiliatesDeleted += result.affected || 0;
    }

    const leadersResult = await this.leadersRepository.delete({ coordinatorCedula });
    const coordinatorResult = await this.coordinatorsRepository.delete({ personCedula: coordinatorCedula });

    return {
      deleted: {
        affiliates: affiliatesDeleted,
        leaders: leadersResult.affected || 0,
        coordinators: coordinatorResult.affected || 0,
      },
    };
  }

  // Cuánto se borraría de un coordinador, para mostrarlo ANTES de confirmar
  async previewCoordinatorWipe(coordinatorCedula: string) {
    const leaders = await this.leadersRepository.find({ where: { coordinatorCedula } });
    const leaderCedulas = leaders.map((l) => l.personCedula);

    let affiliatesCount = 0;
    for (const leaderCedula of leaderCedulas) {
      affiliatesCount += await this.affiliatesRepository.count({ where: { leaderCedula } });
    }

    return { leaders: leaders.length, affiliates: affiliatesCount };
  }
}