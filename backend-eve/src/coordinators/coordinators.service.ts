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

  async create(data: CreateCoordinatorInput): Promise<Coordinator> {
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
      // Si ya existía la persona (porque era Líder o Afiliado en otro rol),
      // actualizamos sus datos por si cambiaron en este nuevo Excel
      person.firstName = data.firstName;
      person.lastName = data.lastName;
      if (data.phone) person.phone = data.phone;
      if (data.email) person.email = data.email;
      if (data.address) person.address = data.address;
      await this.peopleRepository.save(person);
    }

    // Revisamos si YA existe un registro de Coordinador para esta persona
    let coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: person.cedula });

    if (coordinator) {
      // Ya era Coordinador: solo actualizamos su grupo por si cambió
      coordinator.groupCode = data.groupCode;
    } else {
      coordinator = this.coordinatorsRepository.create({
        personCedula: person.cedula,
        groupCode: data.groupCode,
      });
    }

    return this.coordinatorsRepository.save(coordinator);
  }

  // Procesa un array de filas (ya extraídas del Excel) y las crea/actualiza una por una
  async bulkCreate(rows: CreateCoordinatorInput[]): Promise<{ total: number; errors: any[] }> {
    const errors: any[] = [];
    let total = 0;

    for (const row of rows) {
      try {
        await this.create(row);
        total++;
      } catch (err: any) {
        errors.push({ row, message: err.message });
      }
    }

    return { total, errors };
  }
}