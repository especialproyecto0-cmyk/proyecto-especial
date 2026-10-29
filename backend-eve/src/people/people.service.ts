import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Person } from './person.entity.js';
import { municipalityValue } from '../shared/municipalities.js';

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
}