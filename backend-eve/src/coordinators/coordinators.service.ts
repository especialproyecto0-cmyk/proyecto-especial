import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';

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
    return this.coordinatorsRepository.find({ relations: ['person', 'group'] });
  }

  // Ahora devuelve también si era nuevo o ya existía, para poder informarlo en la carga masiva
  async create(data: CreateCoordinatorInput): Promise<{ coordinator: Coordinator; isNew: boolean }> {
    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });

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
    } else {
      person.firstName = data.firstName;
      person.lastName = data.lastName;
      if (data.phone) person.phone = data.phone;
      if (data.email) person.email = data.email;
      if (data.address) person.address = data.address;
      await this.peopleRepository.save(person);
    }

    let coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: person.cedula });
    const isNew = !coordinator;

    if (coordinator) {
      coordinator.groupCode = data.groupCode;
    } else {
      coordinator = this.coordinatorsRepository.create({
        personCedula: person.cedula,
        groupCode: data.groupCode,
      });
    }

    const saved = await this.coordinatorsRepository.save(coordinator);
    return { coordinator: saved, isNew };
  }

  async bulkCreate(rows: CreateCoordinatorInput[]): Promise<any[]> {
    const results: any[] = [];

    for (const row of rows) {
      try {
        const { isNew } = await this.create(row);
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: true,
          isNew,
        });
      } catch (err: any) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: err.message,
        });
      }
    }

    return results;
  }
}