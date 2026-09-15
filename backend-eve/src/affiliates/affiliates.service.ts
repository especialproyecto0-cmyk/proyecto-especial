import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';

interface CreateAffiliateInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  address?: string;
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

  // Trae solo los que están esperando revisión del Admin, con toda la cadena
  // (Persona, Líder, y Coordinador de ese líder) para poder agrupar en el frontend
  findPendingReview(): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      where: { photoStatus: 'uploaded' },
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
    });
  }

  findOne(personCedula: string): Promise<Affiliate | null> {
    return this.affiliatesRepository.findOneBy({ personCedula });
  }

  async create(data: CreateAffiliateInput): Promise<Affiliate> {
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

    let affiliate = await this.affiliatesRepository.findOneBy({ personCedula: person.cedula });

    if (affiliate) {
      affiliate.leaderCedula = data.leaderCedula;
    } else {
      affiliate = this.affiliatesRepository.create({
        personCedula: person.cedula,
        leaderCedula: data.leaderCedula,
      });
    }

    return this.affiliatesRepository.save(affiliate);
  }

  async bulkCreate(rows: CreateAffiliateInput[]): Promise<any[]> {
    const results: any[] = [];

    for (const row of rows) {
      try {
        await this.create(row);
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: true,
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

  // El Líder sube la foto: queda en "uploaded", esperando revisión del Admin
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

  // El Admin aprueba o rechaza la foto ya subida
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