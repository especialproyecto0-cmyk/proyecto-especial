import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { findInParts } from '../shared/in-parts.js';

export interface ExternalCrossMatch {
  cedula: string;
  nombre: string;
  leaderCedula: string;
  leaderNombre: string;
  coordinatorCedula: string;
  coordinatorNombre: string;
}

export interface ExternalCrossLeaderRanking {
  leaderCedula: string;
  leaderNombre: string;
  coordinatorCedula: string;
  coordinatorNombre: string;
  coincidencias: number;
  totalAfiliados: number;
  porcentaje: number;
}

// Una cédula de la lista que no es afiliado pero sí está en la campaña con otro
// rol (o como persona, sin rol): la pantalla la marca y abre su ficha.
export interface ExternalCrossInCampaign {
  cedula: string;
  nombre: string;
  rol: 'coordinator' | 'leader' | 'person';
}

export interface ExternalCrossResult {
  totalExterno: number;
  totalCoincidencias: number;
  totalNoCoincidencias: number;
  coincidencias: ExternalCrossMatch[];
  noCoincidencias: string[];
  enCampana: ExternalCrossInCampaign[];
  ranking: ExternalCrossLeaderRanking[];
}

function fullName(person: Person | null | undefined): string {
  if (!person) return '';
  return `${person.firstName} ${person.lastName}`.trim();
}

@Injectable()
export class ExternalCrossService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
  ) {}

  // Cruza una lista de cédulas de un tercero (otra base, otra lista) contra
  // TUS propios afiliados — para cada líder, cuántos de sus afiliados
  // aparecen también en esa lista externa. No compara contra el censo
  // nacional (eso ya lo hace CensusService) ni se guarda nada: es un cálculo
  // de un solo uso sobre lo que ya hay en la base.
  async cross(externalCedulas: string[]): Promise<ExternalCrossResult> {
    if (externalCedulas.length === 0) {
      throw new BadRequestException('No se encontraron cédulas en el archivo');
    }

    // Por partes: la lista puede pasar del tope de datos por consulta (ver in-parts.ts)
    const matches = await findInParts(externalCedulas, (part) =>
      this.affiliatesRepository.find({
        where: { personCedula: In(part) },
        relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      }),
    );

    const matchedCedulas = new Set(matches.map((a) => a.personCedula));
    const noCoincidencias = externalCedulas.filter((c) => !matchedCedulas.has(c));
    const enCampana = await this.inCampaign(noCoincidencias);

    // Cuántos afiliados tiene cada líder en total, para sacar el % de
    // coincidencia (un líder con 3 de 5 coincide mucho más que uno con 3 de 300).
    const leaderTotalsRaw: Array<{ leaderCedula: string; total: string }> = await this.affiliatesRepository
      .createQueryBuilder('a')
      .select('a.leaderCedula', 'leaderCedula')
      .addSelect('COUNT(*)', 'total')
      .groupBy('a.leaderCedula')
      .getRawMany();
    const totalsByLeader = new Map(leaderTotalsRaw.map((r) => [r.leaderCedula, Number(r.total)]));

    const rankingMap = new Map<string, ExternalCrossLeaderRanking>();
    for (const a of matches) {
      if (!rankingMap.has(a.leaderCedula)) {
        rankingMap.set(a.leaderCedula, {
          leaderCedula: a.leaderCedula,
          leaderNombre: fullName(a.leader?.person),
          coordinatorCedula: a.leader?.coordinatorCedula ?? '',
          coordinatorNombre: fullName(a.leader?.coordinator?.person),
          coincidencias: 0,
          totalAfiliados: totalsByLeader.get(a.leaderCedula) ?? 0,
          porcentaje: 0,
        });
      }
      rankingMap.get(a.leaderCedula)!.coincidencias++;
    }

    const ranking = [...rankingMap.values()]
      .map((r) => ({
        ...r,
        porcentaje: r.totalAfiliados > 0 ? Math.round((r.coincidencias / r.totalAfiliados) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.coincidencias - a.coincidencias);

    const coincidencias: ExternalCrossMatch[] = matches.map((a) => ({
      cedula: a.personCedula,
      nombre: fullName(a.person),
      leaderCedula: a.leaderCedula,
      leaderNombre: fullName(a.leader?.person),
      coordinatorCedula: a.leader?.coordinatorCedula ?? '',
      coordinatorNombre: fullName(a.leader?.coordinator?.person),
    }));

    return {
      totalExterno: externalCedulas.length,
      totalCoincidencias: matches.length,
      totalNoCoincidencias: noCoincidencias.length,
      coincidencias,
      noCoincidencias,
      enCampana,
      ranking,
    };
  }

  // De las que no son afiliados, las que sí están en la campaña: como coordinador,
  // como líder, o como persona sin rol. Por partes (la lista puede ser de cientos
  // de miles). Si tiene dos roles, cuenta el de más arriba.
  private async inCampaign(cedulas: string[]): Promise<ExternalCrossInCampaign[]> {
    if (cedulas.length === 0) return [];
    const rows = await findInParts(cedulas, (part) =>
      this.affiliatesRepository.manager.query(
        `SELECT p.cedula, p."firstName", p."lastName",
                (c."personCedula" IS NOT NULL) AS "isCoordinator",
                (l."personCedula" IS NOT NULL) AS "isLeader"
           FROM persons p
           LEFT JOIN coordinators c ON c."personCedula" = p.cedula
           LEFT JOIN leaders l ON l."personCedula" = p.cedula
          WHERE p.cedula = ANY($1::text[])`,
        [part],
      ) as Promise<Array<{ cedula: string; firstName: string; lastName: string; isCoordinator: boolean; isLeader: boolean }>>,
    );
    const byCedula = new Map(rows.map((r) => [r.cedula, r]));
    // En el orden de la lista, como el resto del resultado
    return cedulas.flatMap((cedula) => {
      const r = byCedula.get(cedula);
      if (!r) return [];
      const rol: ExternalCrossInCampaign['rol'] = r.isCoordinator ? 'coordinator' : r.isLeader ? 'leader' : 'person';
      return [{ cedula, nombre: `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim(), rol }];
    });
  }
}
