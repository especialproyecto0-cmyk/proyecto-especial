import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';

// Los datos que esperamos recibir al crear un Coordinador:
// info de la persona + a qué grupo pertenece
interface CreateCoordinatorInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  address?: string;
  groupCode?: string;
}

@Injectable()
export class CoordinatorsService {
  constructor(
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
  ) {}

  findAll(): Promise<Coordinator[]> {
    // "relations" le dice a TypeORM que también traiga los datos de Person y Group conectados,
    // no solo el registro de Coordinator vacío
    return this.coordinatorsRepository.find({ relations: ['person', 'group'] });
  }

  async create(data: CreateCoordinatorInput): Promise<Coordinator> {
    // 1. Buscamos si esa persona ya existe (por su cédula)
    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });

    // 2. Si no existe, la creamos
    if (!person) {
      person = this.peopleRepository.create({
        cedula: data.cedula,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone,
        email: data.email,
        address: data.address,
      });
      await this.peopleRepository.save(person);
    }

    // 3. Creamos el registro de Coordinador, conectado a esa persona
    const coordinator = this.coordinatorsRepository.create({
      personCedula: person.cedula,
      groupCode: data.groupCode,
    });

    return this.coordinatorsRepository.save(coordinator);
  }
}