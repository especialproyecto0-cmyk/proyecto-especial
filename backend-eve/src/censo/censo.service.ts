import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CensoRecord } from './censo-record.entity.js';
import { VotingPlace } from './voting-place.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';

// SQLite admite ~999 parámetros por consulta; 500 deja margen
const LOOKUP_BATCH = 500;
const SAVE_BATCH = 500;

export interface CensoMatch {
  votingPlaceKey: string;
  mesa: number;
}

export function formatVotingPlace(place: Pick<VotingPlace, 'name' | 'address' | 'municipality'>): string {
  return `${place.name} — ${place.address}, ${place.municipality}`;
}

@Injectable()
export class CensoService {
  constructor(
    @InjectRepository(CensoRecord)
    private readonly censoRepository: Repository<CensoRecord>,
    @InjectRepository(VotingPlace)
    private readonly placesRepository: Repository<VotingPlace>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
  ) {}

  // Busca varias cédulas en el censo de una vez. Las que no estén, simplemente no aparecen en el mapa.
  async lookup(cedulas: string[]): Promise<Map<string, CensoMatch>> {
    const result = new Map<string, CensoMatch>();
    for (let i = 0; i < cedulas.length; i += LOOKUP_BATCH) {
      const batch = cedulas.slice(i, i + LOOKUP_BATCH);
      const records = await this.censoRepository.find({ where: { cedula: In(batch) } });
      for (const r of records) result.set(r.cedula, { votingPlaceKey: r.votingPlaceKey, mesa: r.mesa });
    }
    return result;
  }

  // Rellena los campos de votación de cada afiliado (mismos que llena CensusService). Muta y devuelve; NO guarda.
  async crossAffiliates(affiliates: Affiliate[]): Promise<Affiliate[]> {
    const matches = await this.lookup(affiliates.map((a) => a.personCedula));

    const keys = [...new Set([...matches.values()].map((m) => m.votingPlaceKey))];
    const places = keys.length ? await this.placesRepository.find({ where: { key: In(keys) } }) : [];
    const placeByKey = new Map(places.map((p) => [p.key, p]));

    const now = new Date();
    for (const affiliate of affiliates) {
      const match = matches.get(affiliate.personCedula);
      affiliate.crossedAt = now;
      if (!match) {
        affiliate.votingPlaceKey = null;
        affiliate.votingDepartment = null;
        affiliate.votingMunicipality = null;
        affiliate.votingPlace = null;
        affiliate.votingAddress = null;
        affiliate.votingTable = null;
        affiliate.crossStatus = 'not_found';
        continue;
      }
      const place = placeByKey.get(match.votingPlaceKey);
      affiliate.votingPlaceKey = match.votingPlaceKey;
      affiliate.votingTable = String(match.mesa);
      affiliate.crossStatus = 'found';
      if (place) {
        affiliate.votingDepartment = place.department ?? null;
        affiliate.votingMunicipality = place.municipality ?? null;
        affiliate.votingPlace = place.name;
        affiliate.votingAddress = place.address ?? null;
      } else {
        // divipol no trae el puesto (archivo desactualizado): al menos dejamos la llave visible
        affiliate.votingDepartment = null;
        affiliate.votingMunicipality = null;
        affiliate.votingPlace = `Puesto ${match.votingPlaceKey}`;
        affiliate.votingAddress = null;
      }
    }
    return affiliates;
  }

  // Recruza todos los afiliados ya registrados (p. ej. después de importar un censo nuevo)
  async recrossAll(): Promise<{ total: number; matched: number }> {
    const affiliates = await this.affiliatesRepository.find();
    await this.crossAffiliates(affiliates);
    for (let i = 0; i < affiliates.length; i += SAVE_BATCH) {
      await this.affiliatesRepository.save(affiliates.slice(i, i + SAVE_BATCH));
    }
    return { total: affiliates.length, matched: affiliates.filter((a) => a.votingPlaceKey).length };
  }

  async findOne(cedula: string): Promise<{ cedula: string; votingPlaceKey: string; mesa: number; votingPlace: string } | null> {
    const match = (await this.lookup([cedula])).get(cedula);
    if (!match) return null;
    const [place] = await this.placesRepository.find({ where: { key: match.votingPlaceKey } });
    return {
      cedula,
      ...match,
      votingPlace: place ? formatVotingPlace(place) : `Puesto ${match.votingPlaceKey}`,
    };
  }
}
