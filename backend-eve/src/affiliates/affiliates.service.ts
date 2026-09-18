import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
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

const BATCH_SIZE = 2000;

@Injectable()
export class AffiliatesService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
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
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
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

  findManyByCedulas(cedulas: string[]): Promise<Affiliate[]> {
    if (cedulas.length === 0) return Promise.resolve([]);
    return this.affiliatesRepository.find({ where: { personCedula: In(cedulas) } });
  }

  // Alta manual de UNO solo — sin cambios
  async create(data: CreateAffiliateInput): Promise<{ affiliate: Affiliate; isNew: boolean }> {
    if (!data.leaderCedula) {
      throw new BadRequestException('Falta el Líder — todo Afiliado debe pertenecer a un Líder');
    }
    const leader = await this.leadersRepository.findOneBy({ personCedula: data.leaderCedula });
    if (!leader) {
      throw new BadRequestException(`El Líder con cédula "${data.leaderCedula}" no existe`);
    }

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

    // Cruce con el censo importado (tabla censo): de dónde vota (puesto + mesa).
    // Si la cédula no está, los campos quedan en null y crossStatus = 'not_found'.
    // En la carga masiva NO se cruza aquí: eso va por lotes aparte (ver bulkCreate).
    await this.censoService.crossAffiliates([affiliate]);

    const saved = await this.affiliatesRepository.save(affiliate);
    return { affiliate: saved, isNew };
  }

  // ---- CARGA MASIVA: por LOTES, con SQL directo — ver explicación completa en
  // coordinators.service.ts. Este es el más importante de los 3: los Afiliados
  // son la mayoría de las filas en una carga real (40 mil de 40 mil).
  async bulkCreate(rows: CreateAffiliateInput[]): Promise<any[]> {
    const results: any[] = [];

    const leaderCedulasInRows = [...new Set(rows.map((r) => r.leaderCedula).filter(Boolean))];
    const existingLeaders = leaderCedulasInRows.length
      ? await this.leadersRepository.find({ where: { personCedula: In(leaderCedulasInRows) } })
      : [];
    const validLeaderCedulas = new Set(existingLeaders.map((l) => l.personCedula));

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      await this.processBatch(batch, validLeaderCedulas, results);
    }

    return results;
  }

  private async processBatch(
    batch: CreateAffiliateInput[],
    validLeaderCedulas: Set<string>,
    results: any[],
  ): Promise<void> {
    const validRows: CreateAffiliateInput[] = [];

    for (const row of batch) {
      if (!row.leaderCedula) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: 'Falta el Líder — todo Afiliado debe pertenecer a un Líder',
        });
      } else if (!validLeaderCedulas.has(row.leaderCedula)) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: `El Líder con cédula "${row.leaderCedula}" no existe`,
        });
      } else {
        validRows.push(row);
      }
    }

    if (validRows.length === 0) return;

    // Si la misma cédula aparece más de una vez en este lote (error de digitación
    // o duplicado real en el Excel), Postgres no deja tocarla dos veces en el
    // mismo INSERT — nos quedamos con la ÚLTIMA aparición, igual que habría
    // pasado procesando fila por fila (la segunda simplemente sobrescribe a la primera)
    const dedupedRows = Array.from(
      validRows.reduce((map, row) => map.set(row.cedula, row), new Map<string, CreateAffiliateInput>()).values(),
    );

    const cedulas = dedupedRows.map((r) => r.cedula);

    const existing = await this.affiliatesRepository
      .createQueryBuilder('a')
      .select('a.personCedula', 'personCedula')
      .where('a.personCedula IN (:...cedulas)', { cedulas })
      .getRawMany();
    const existingSet = new Set(existing.map((e) => e.personCedula));

    const personValues: any[] = [];
    const personPlaceholders = dedupedRows.map((row, i) => {
      const b = i * 8;
      personValues.push(
        row.cedula,
        normalizeUpperRequired(row.firstName),
        normalizeUpperRequired(row.lastName),
        row.phone ?? null,
        row.email ?? null,
        normalizeUpper(row.address) ?? null,
        normalizeUpper(row.neighborhood) ?? null,
        normalizeUpper(row.municipality) ?? null,
      );
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8})`;
    });

    await this.peopleRepository.manager.query(
      `INSERT INTO persons (cedula, "firstName", "lastName", phone, email, address, neighborhood, municipality)
       VALUES ${personPlaceholders.join(', ')}
       ON CONFLICT (cedula) DO UPDATE SET
         "firstName" = EXCLUDED."firstName",
         "lastName" = EXCLUDED."lastName",
         phone = COALESCE(EXCLUDED.phone, persons.phone),
         email = COALESCE(EXCLUDED.email, persons.email),
         address = COALESCE(EXCLUDED.address, persons.address),
         neighborhood = COALESCE(EXCLUDED.neighborhood, persons.neighborhood),
         municipality = COALESCE(EXCLUDED.municipality, persons.municipality)`,
      personValues,
    );

    const affiliateValues: any[] = [];
    const affiliatePlaceholders = dedupedRows.map((row, i) => {
      affiliateValues.push(row.cedula, row.leaderCedula);
      return `($${i * 2 + 1}, $${i * 2 + 2})`;
    });

    // Ojo: solo tocamos personCedula y leaderCedula — así NUNCA se pisan los
    // campos del cruce de censo ni el estado de la foto (photoStatus, crossStatus,
    // votingPlace, etc.) de un afiliado que ya existía, aunque se vuelva a subir
    // el mismo Excel de nuevo.
    await this.affiliatesRepository.manager.query(
      `INSERT INTO affiliates ("personCedula", "leaderCedula")
       VALUES ${affiliatePlaceholders.join(', ')}
       ON CONFLICT ("personCedula") DO UPDATE SET
         "leaderCedula" = EXCLUDED."leaderCedula"`,
      affiliateValues,
    );

    validRows.forEach((row) => {
      results.push({
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        success: true,
        isNew: !existingSet.has(row.cedula),
      });
    });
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