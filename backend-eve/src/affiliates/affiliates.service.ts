import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { CensoService } from '../censo/censo.service.js';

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
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly censoService: CensoService,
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

  // manager: viene con el manager de la transacción cuando se llama desde bulkCreate.
  async create(
    data: CreateAffiliateInput,
    manager?: EntityManager,
  ): Promise<{ affiliate: Affiliate; isNew: boolean }> {
    const peopleRepo = manager ? manager.getRepository(Person) : this.peopleRepository;
    const affiliatesRepo = manager ? manager.getRepository(Affiliate) : this.affiliatesRepository;
    const leadersRepo = manager ? manager.getRepository(Leader) : this.leadersRepository;

    // REGLA DE JERARQUÍA: no se puede crear un Afiliado sin un Líder válido.
    if (!data.leaderCedula) {
      throw new BadRequestException('Falta el Líder — todo Afiliado debe pertenecer a un Líder');
    }
    const leader = await leadersRepo.findOneBy({ personCedula: data.leaderCedula });
    if (!leader) {
      throw new BadRequestException(`El Líder con cédula "${data.leaderCedula}" no existe`);
    }

    let person = await peopleRepo.findOneBy({ cedula: data.cedula });

    if (!person) {
      person = peopleRepo.create({
        cedula: data.cedula,
        firstName: normalizeUpperRequired(data.firstName),
        lastName: normalizeUpperRequired(data.lastName),
        phone: data.phone,
        email: data.email,
        address: normalizeUpper(data.address),
        neighborhood: normalizeUpper(data.neighborhood),
        municipality: normalizeUpper(data.municipality),
      });
      await peopleRepo.save(person);
    } else {
      person.firstName = normalizeUpperRequired(data.firstName);
      person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone) person.phone = data.phone;
      if (data.email) person.email = data.email;
      person.address = normalizeUpper(data.address) ?? person.address;
      person.neighborhood = normalizeUpper(data.neighborhood) ?? person.neighborhood;
      person.municipality = normalizeUpper(data.municipality) ?? person.municipality;
      await peopleRepo.save(person);
    }

    let affiliate = await affiliatesRepo.findOneBy({ personCedula: person.cedula });
    const isNew = !affiliate;

    if (affiliate) {
      affiliate.leaderCedula = data.leaderCedula;
    } else {
      affiliate = affiliatesRepo.create({
        personCedula: person.cedula,
        leaderCedula: data.leaderCedula,
      });
    }

    // Cruce con el censo importado (tabla censo): de dónde vota (puesto + mesa).
    // Si la cédula no está, los campos quedan en null y crossStatus = 'not_found'.
    await this.censoService.crossAffiliates([affiliate]);

    const saved = await affiliatesRepo.save(affiliate);
    return { affiliate: saved, isNew };
  }

  async bulkCreate(rows: CreateAffiliateInput[]): Promise<any[]> {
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