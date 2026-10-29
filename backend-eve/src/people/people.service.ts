import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Person } from './person.entity.js';
import { isOfficialMunicipality, municipalityValue, officialMunicipality, suggestMunicipality } from '../shared/municipalities.js';

// Una ciudad escrita que no es la de la lista oficial, con cuántas personas la
// tienen y la que se le sugiere (la oficial si es una variante, o la más parecida)
export interface CityToReview {
  value: string;
  people: number;
  suggestion: string | null;
  // La sugerencia es segura (es la misma ciudad escrita distinto: «BOGOTA» → «BOGOTÁ»)
  known: boolean;
}

@Injectable()
export class PeopleService {
  constructor(
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
  ) {}

  // Devuelve todas las personas
  findAll(): Promise<Person[]> {
    return this.peopleRepository.find();
  }

  // Busca una persona por su cédula
  findOne(cedula: string): Promise<Person | null> {
    return this.peopleRepository.findOneBy({ cedula });
  }

  // Crea una nueva persona
  create(data: Partial<Person>): Promise<Person> {
    const person = this.peopleRepository.create({ ...data, municipality: municipalityValue(data.municipality) }); // arma el objeto (todavía no lo guarda)
    return this.peopleRepository.save(person); // lo guarda en la base de datos
  }

  // «Ciudades por revisar» (Admin › Configuración): las ciudades escritas que no
  // son de la lista oficial (ver shared/municipalities.ts). Una sola consulta
  // agrupada: rápida aunque la campaña tenga cientos de miles de personas.
  async cityReview(): Promise<CityToReview[]> {
    const rows: Array<{ value: string; people: number }> = await this.peopleRepository.manager.query(
      `SELECT municipality AS value, count(*)::int AS people FROM persons
       WHERE municipality IS NOT NULL AND btrim(municipality) <> '' GROUP BY municipality`,
    );
    return rows
      .filter((r) => !isOfficialMunicipality(r.value))
      .map((r) => {
        const known = officialMunicipality(r.value);
        return { value: r.value, people: r.people, suggestion: known ?? suggestMunicipality(r.value) ?? null, known: !!known };
      })
      .sort((a, b) => b.people - a.people || a.value.localeCompare(b.value, 'es'));
  }

  // «Corregir a…»: todas las personas con esa ciudad escrita pasan a la oficial
  // (o quedan sin ciudad, con to = null)
  async fixCity(from: unknown, to: unknown): Promise<{ updated: number }> {
    const value = typeof from === 'string' ? from : '';
    if (!value.trim()) throw new BadRequestException('Falta la ciudad a corregir');
    if (to !== null && !(typeof to === 'string' && isOfficialMunicipality(to))) {
      throw new BadRequestException('Escoge una ciudad de la lista');
    }
    const result = await this.peopleRepository.update({ municipality: value }, { municipality: (to ?? null) as string });
    return { updated: result.affected ?? 0 };
  }

  // Las que son la misma ciudad escrita distinto («BOGOTA», «Cartagena»), todas de una vez
  async fixKnownCities(): Promise<{ updated: number; cities: number }> {
    let updated = 0;
    let cities = 0;
    for (const item of await this.cityReview()) {
      if (!item.known || !item.suggestion) continue;
      updated += (await this.fixCity(item.value, item.suggestion)).updated;
      cities += 1;
    }
    return { updated, cities };
  }
}