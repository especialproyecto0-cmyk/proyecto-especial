import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';

interface CreateLeaderInput {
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
  coordinatorCedula: string;
}

@Injectable()
export class LeadersService {
  constructor(
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  findAll(): Promise<Leader[]> {
    return this.leadersRepository.find({ relations: ['person', 'coordinator', 'coordinator.person'] });
  }

  findByCoordinator(coordinatorCedula: string): Promise<Leader[]> {
    return this.leadersRepository.find({
      where: { coordinatorCedula },
      relations: ['person'],
    });
  }

  // manager: viene con el manager de la transacción cuando se llama desde bulkCreate.
  async create(
    data: CreateLeaderInput,
    manager?: EntityManager,
  ): Promise<{ leader: Leader; isNew: boolean }> {
    const peopleRepo = manager ? manager.getRepository(Person) : this.peopleRepository;
    const leadersRepo = manager ? manager.getRepository(Leader) : this.leadersRepository;
    const coordinatorsRepo = manager ? manager.getRepository(Coordinator) : this.coordinatorsRepository;

    // REGLA DE JERARQUÍA: no se puede crear un Líder sin un Coordinador válido.
    if (!data.coordinatorCedula) {
      throw new BadRequestException('Falta el Coordinador — todo Líder debe pertenecer a un Coordinador');
    }
    const coordinator = await coordinatorsRepo.findOneBy({ personCedula: data.coordinatorCedula });
    if (!coordinator) {
      throw new BadRequestException(`El Coordinador con cédula "${data.coordinatorCedula}" no existe`);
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

    let leader = await leadersRepo.findOneBy({ personCedula: person.cedula });
    const isNew = !leader;

    if (leader) {
      leader.coordinatorCedula = data.coordinatorCedula;
    } else {
      leader = leadersRepo.create({
        personCedula: person.cedula,
        coordinatorCedula: data.coordinatorCedula,
      });
    }

    const saved = await leadersRepo.save(leader);
    return { leader: saved, isNew };
  }

  async bulkCreate(rows: CreateLeaderInput[]): Promise<any[]> {
    const results: any[] = [];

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

  async updateReviewStatus(personCedula: string, reviewStatus: 'pending' | 'approved' | 'rejected') {
    await this.leadersRepository.update({ personCedula }, { reviewStatus });
    return this.leadersRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
  }
}