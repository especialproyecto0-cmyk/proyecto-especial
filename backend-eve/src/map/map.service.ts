import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, FindOptionsWhere } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { CensoRecord } from '../censo/censo-record.entity.js';
import { VotingPlace } from '../censo/voting-place.entity.js';
import { groupAffiliatesByPlace, MapResponse } from './map-grouping.js';
import { resolveMapScope, MapUser, MapQuery } from './map-scope.js';

const LOOKUP_BATCH = 500;

export interface ExportRow {
  Puesto: string;
  Direccion: string;
  Municipio: string;
  Mesa: number | string;
  Cedula: string;
  Nombres: string;
  Apellidos: string;
  Telefono: string;
  Lider: string;
  Coordinador: string;
  'Estado foto': string;
  Cubierto: string;
}

@Injectable()
export class MapService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(CensoRecord)
    private readonly censoRepository: Repository<CensoRecord>,
    @InjectRepository(VotingPlace)
    private readonly placesRepository: Repository<VotingPlace>,
  ) {}

  async getMap(user: MapUser, query: MapQuery): Promise<MapResponse> {
    const scope = resolveMapScope(user, query);

    // Un coordinador solo puede filtrar por un líder que sea suyo
    if (user.role === 'coordinator' && scope.leaderCedula) {
      const own = await this.leadersRepository.findOneBy({ personCedula: scope.leaderCedula, coordinatorCedula: scope.coordinatorCedula });
      if (!own) throw new ForbiddenException('Ese líder no pertenece a tu equipo');
    }

    const where: FindOptionsWhere<Affiliate> = {};
    if (scope.leaderCedula) where.leaderCedula = scope.leaderCedula;
    else if (scope.coordinatorCedula) where.leader = { coordinatorCedula: scope.coordinatorCedula };

    const affiliates = await this.affiliatesRepository.find({
      where,
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'votingPlaceRef'],
    });

    return groupAffiliatesByPlace(affiliates, await this.mesasFor(affiliates.map((a) => a.personCedula)));
  }

  private async mesasFor(cedulas: string[]): Promise<Map<string, number>> {
    const mesas = new Map<string, number>();
    for (let i = 0; i < cedulas.length; i += LOOKUP_BATCH) {
      const records = await this.censoRepository.find({ where: { cedula: In(cedulas.slice(i, i + LOOKUP_BATCH)) } });
      for (const r of records) mesas.set(r.cedula, r.mesa);
    }
    return mesas;
  }

  async setCovered(key: string, covered: boolean): Promise<VotingPlace> {
    const place = await this.placesRepository.findOneBy({ key });
    if (!place) throw new NotFoundException('Puesto no encontrado');
    place.covered = covered;
    return this.placesRepository.save(place);
  }

  // Una fila por afiliado, ordenada por puesto y mesa; los sin cruce al final
  buildExportRows(map: MapResponse): ExportRow[] {
    const rows: ExportRow[] = [];
    const sortedPlaces = [...map.places].sort((a, b) => a.name.localeCompare(b.name));

    for (const place of sortedPlaces) {
      const sorted = [...place.affiliates].sort((a, b) => (a.mesa ?? 0) - (b.mesa ?? 0));
      for (const a of sorted) rows.push(this.row(a, place, place.covered));
    }
    for (const a of map.unlocated.noCoordinates) rows.push(this.row(a, a.place, false));
    for (const a of map.unlocated.noCensus) rows.push(this.row(a, { name: 'SIN CRUCE EN CENSO', address: '', municipality: '' }, false));
    return rows;
  }

  private row(
    a: MapResponse['places'][number]['affiliates'][number],
    place: { name: string; address: string; municipality: string },
    covered: boolean,
  ): ExportRow {
    return {
      Puesto: place.name,
      Direccion: place.address,
      Municipio: place.municipality,
      Mesa: a.mesa ?? '',
      Cedula: a.cedula,
      Nombres: a.firstName,
      Apellidos: a.lastName,
      Telefono: a.phone ?? '',
      Lider: a.leader?.name ?? '',
      Coordinador: a.coordinator?.name ?? '',
      'Estado foto': a.photoStatus,
      Cubierto: covered ? 'Sí' : 'No',
    };
  }
}
