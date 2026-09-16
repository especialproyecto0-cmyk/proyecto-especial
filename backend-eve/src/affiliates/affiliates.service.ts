import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';

interface CreateAffiliateInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  leaderCedula: string;
}

@Injectable()
export class AffiliatesService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
  ) {}

  findAll(): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
    });
  }

  findByLeader(leaderCedula: string): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      where: { leaderCedula },
      relations: ['person'],
    });
  }

  findPendingReview(): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      where: { photoStatus: 'uploaded' },
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
    });
  }

  findOne(personCedula: string): Promise<Affiliate | null> {
    return this.affiliatesRepository.findOneBy({ personCedula });
  }

  async create(data: CreateAffiliateInput): Promise<{ affiliate: Affiliate; isNew: boolean }> {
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

    let affiliate = await this.affiliatesRepository.findOneBy({ personCedula: person.cedula });
    const isNew = !affiliate;

    if (affiliate) {
      affiliate.leaderCedula = data.leaderCedula;
    } else {
      affiliate = this.affiliatesRepository.create({
        personCedula: person.cedula,
        leaderCedula: data.leaderCedula,
      });
    }

    const saved = await this.affiliatesRepository.save(affiliate);
    return { affiliate: saved, isNew };
  }

  async bulkCreate(rows: CreateAffiliateInput[]): Promise<any[]> {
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

  async uploadPhoto(personCedula: string, photoPath: string): Promise<Affiliate | null> {
    await this.affiliatesRepository.update(
      { personCedula },
      { photoPath, photoStatus: 'uploaded', uploadedAt: new Date() },
    );

    return this.affiliatesRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
  }

  async reviewPhoto(personCedula: string, decision: 'approved' | 'rejected'): Promise<Affiliate | null> {
    await this.affiliatesRepository.update(
      { personCedula },
      { photoStatus: decision, reviewedAt: new Date() },
    );

    return this.affiliatesRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
  }
}