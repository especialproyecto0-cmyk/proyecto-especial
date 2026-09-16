import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';

interface CreateLeaderInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  coordinatorCedula: string;
}

@Injectable()
export class LeadersService {
  constructor(
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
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

  async create(data: CreateLeaderInput): Promise<{ leader: Leader; isNew: boolean }> {
    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });

    if (!person) {
      person = this.peopleRepository.create({
        cedula: data.cedula,
        firstName: normalizeUpperRequired(data.firstName),
        lastName: normalizeUpperRequired(data.lastName),
        phone: data.phone,
        email: data.email,
        address: normalizeUpper(data.address),
        neighborhood: normalizeUpper(data.neighborhood),
        municipality: normalizeUpper(data.municipality),
      });
      await this.peopleRepository.save(person);
    } else {
      person.firstName = normalizeUpperRequired(data.firstName);
      person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone) person.phone = data.phone;
      if (data.email) person.email = data.email;
      person.address = normalizeUpper(data.address) ?? person.address;
      person.neighborhood = normalizeUpper(data.neighborhood) ?? person.neighborhood;
      person.municipality = normalizeUpper(data.municipality) ?? person.municipality;
      await this.peopleRepository.save(person);
    }

    let leader = await this.leadersRepository.findOneBy({ personCedula: person.cedula });
    const isNew = !leader;

    if (leader) {
      leader.coordinatorCedula = data.coordinatorCedula;
    } else {
      leader = this.leadersRepository.create({
        personCedula: person.cedula,
        coordinatorCedula: data.coordinatorCedula,
      });
    }

    const saved = await this.leadersRepository.save(leader);
    return { leader: saved, isNew };
  }

  async bulkCreate(rows: CreateLeaderInput[]): Promise<any[]> {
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

  async updateReviewStatus(personCedula: string, reviewStatus: 'pending' | 'approved' | 'rejected') {
    await this.leadersRepository.update({ personCedula }, { reviewStatus });
    return this.leadersRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
  }
}