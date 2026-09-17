import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';

interface CreateCoordinatorInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  groupCode?: string;
}

@Injectable()
export class CoordinatorsService {
  constructor(
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Group)
    private readonly groupsRepository: Repository<Group>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  findAll(): Promise<Coordinator[]> {
    return this.coordinatorsRepository.find({ relations: ['person', 'group'] });
  }

  // manager: cuando create() se llama DESDE bulkCreate, viene con el manager de la
  // transacción activa. Cuando se llama normal (alta manual, un solo registro),
  // manager viene vacío y usamos los repositorios de siempre.
  async create(
    data: CreateCoordinatorInput,
    manager?: EntityManager,
  ): Promise<{ coordinator: Coordinator; isNew: boolean }> {
    const peopleRepo = manager ? manager.getRepository(Person) : this.peopleRepository;
    const coordinatorsRepo = manager ? manager.getRepository(Coordinator) : this.coordinatorsRepository;
    const groupsRepo = manager ? manager.getRepository(Group) : this.groupsRepository;

    // REGLA DE JERARQUÍA: no se puede crear (ni actualizar) un Coordinador sin un
    // Grupo válido. Se valida siempre, tanto en alta manual como en carga masiva
    // (bulkCreate llama a este mismo create() por cada fila).
    if (!data.groupCode) {
      throw new BadRequestException('Falta el Grupo — todo Coordinador debe pertenecer a un Grupo');
    }
    const group = await groupsRepo.findOneBy({ code: data.groupCode });
    if (!group) {
      throw new BadRequestException(`El Grupo "${data.groupCode}" no existe`);
    }

    let person = await peopleRepo.findOneBy({ cedula: data.cedula });

    if (!person) {
      person = peopleRepo.create({
        cedula: data.cedula,
        firstName: normalizeUpperRequired(data.firstName),
        lastName: normalizeUpperRequired(data.lastName),
        phone: data.phone,
        phone2: data.phone2,
        email: data.email,
        address: normalizeUpper(data.address),
        neighborhood: normalizeUpper(data.neighborhood),
        municipality: normalizeUpper(data.municipality),
        birthDate: data.birthDate,
      });
      await peopleRepo.save(person);
    } else {
      person.firstName = normalizeUpperRequired(data.firstName);
      person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone) person.phone = data.phone;
      if (data.phone2) person.phone2 = data.phone2;
      if (data.email) person.email = data.email;
      person.address = normalizeUpper(data.address) ?? person.address;
      person.neighborhood = normalizeUpper(data.neighborhood) ?? person.neighborhood;
      person.municipality = normalizeUpper(data.municipality) ?? person.municipality;
      if (data.birthDate) person.birthDate = data.birthDate;
      await peopleRepo.save(person);
    }

    let coordinator = await coordinatorsRepo.findOneBy({ personCedula: person.cedula });
    const isNew = !coordinator;

    if (coordinator) {
      coordinator.groupCode = data.groupCode;
    } else {
      coordinator = coordinatorsRepo.create({
        personCedula: person.cedula,
        groupCode: data.groupCode,
      });
    }

    const saved = await coordinatorsRepo.save(coordinator);
    return { coordinator: saved, isNew };
  }

  async bulkCreate(rows: CreateCoordinatorInput[]): Promise<any[]> {
    const results: any[] = [];

    // Toda la carga corre dentro de UNA sola transacción — ver explicación arriba.
    await this.dataSource.transaction(async (manager) => {
      for (const row of rows) {
        try {
          const { isNew } = await this.create(row, manager);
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
    });

    return results;
  }
}