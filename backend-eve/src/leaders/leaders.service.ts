import { Injectable, BadRequestException, NotFoundException, Optional } from '@nestjs/common';
import { EntryOptions, enteredByColumns, entryHow, fillMissingPersonFields } from '../shared/entry-options.js';
import { MovementsService } from '../movements/movements.service.js';
import { AffiliateRemovalsService } from '../affiliates/affiliate-removals.service.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { cleanEmail, normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { findInParts } from '../shared/in-parts.js';
import { reconnectAffiliatePhotos } from '../affiliates/affiliate-photo-reconnect.js';
import { safeError } from '../shared/safe-error.js';
import { leaderDigitState } from '../digitizers/leader-digit.rules.js';
import { GONE_WHILE_EDITING, updatePersonFields } from '../people/person-edit.js';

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
  sex?: string;
  coordinatorCedula: string;
}

interface UpdateLeaderInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
  coordinatorCedula?: string; // presente = transferir a otro coordinador
}

const BATCH_SIZE = 2000;

@Injectable()
export class LeadersService {
  constructor(
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(PedagogyNote)
    private readonly pedagogyNotesRepository: Repository<PedagogyNote>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
    // El rastro de los afiliados eliminados (ver más abajo, n.º 83)
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  findAll(): Promise<Leader[]> {
    return this.leadersRepository.find({ relations: ['person', 'coordinator', 'coordinator.person'] });
  }

  async findByCoordinator(coordinatorCedula: string) {
    const [leaders, coordinator] = await Promise.all([
      this.leadersRepository.find({
        where: { coordinatorCedula },
        relations: ['person'],
      }),
      this.coordinatorsRepository.findOne({ where: { personCedula: coordinatorCedula }, select: ['personCedula', 'leadersDigit', 'leadersDigitUntil'] }),
    ]);
    // Si digita su propia gente (punto 91): «Puede digitar · hasta el 30 nov» en «Mis líderes»
    const now = new Date();
    return leaders.map((leader) => Object.assign(leader, { leaderDigit: leaderDigitState(leader, coordinator, now) }));
  }

  // Alta manual de UNO solo — sin cambios
  async create(data: CreateLeaderInput, opts: EntryOptions = {}): Promise<{ leader: Leader; isNew: boolean; personExisted: boolean }> {
    const cedulaError = cedulaValidationError(data.cedula);
    if (cedulaError) {
      throw new BadRequestException(cedulaError);
    }
    if (!data.coordinatorCedula) {
      throw new BadRequestException('Falta el Coordinador — todo Líder debe pertenecer a un Coordinador');
    }
    const coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: data.coordinatorCedula });
    if (!coordinator) {
      throw new BadRequestException(`El Coordinador con cédula "${data.coordinatorCedula}" no existe`);
    }

    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });
    const personExisted = !!person;

    if (!person) {
      person = this.peopleRepository.create({
        cedula: data.cedula,
        firstName: normalizeUpperRequired(data.firstName),
        lastName: normalizeUpperRequired(data.lastName),
        phone: cleanPhone(data.phone),
        phone2: cleanPhone(data.phone2),
        email: cleanEmail(data.email),
        address: cleanAddress(data.address),
        neighborhood: neighborhoodValue(data.neighborhood),
        municipality: municipalityValue(data.municipality),
        birthDate: data.birthDate,
        sex: normalizeUpper(data.sex),
      });
      await this.peopleRepository.save(person);
    } else if (opts.keepExistingPerson) {
      fillMissingPersonFields(person, data);
      await this.peopleRepository.save(person);
    } else {
      person.firstName = normalizeUpperRequired(data.firstName);
      person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone) person.phone = cleanPhone(data.phone) ?? data.phone;
      if (data.phone2) person.phone2 = cleanPhone(data.phone2) ?? data.phone2;
      if (data.email) person.email = cleanEmail(data.email) ?? person.email;
      person.address = cleanAddress(data.address) ?? person.address;
      person.neighborhood = neighborhoodValue(data.neighborhood) ?? person.neighborhood;
      person.municipality = municipalityValue(data.municipality) ?? person.municipality;
      if (data.birthDate) person.birthDate = data.birthDate;
      person.sex = normalizeUpper(data.sex) ?? person.sex;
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
        ...enteredByColumns(opts),
      });

      // Si esta cédula ya tenía notas de Pedagogía (ej. se borró y se vuelve a
      // crear el líder), reconecta el estado cacheado con la visita más
      // reciente — si no, el líder "nuevo" saldría sin badge aunque tenga
      // historial completo de antes.
      const latestNote = await this.pedagogyNotesRepository.findOne({
        where: { leaderCedula: person.cedula },
        order: { createdAt: 'DESC' },
      });
      if (latestNote) leader.pedagogyStatus = latestNote.status;
    }

    const saved = await this.leadersRepository.save(leader);

    // Mismo comportamiento que Elector (confirmado contra sus tablas reales):
    // TODO Líder es también su propio Afiliado, de forma automática e
    // incondicional (no depende de si cruza o no contra el censo). No pisa
    // nada si la cédula ya es afiliado de otro líder (gana quien la tenía
    // primero, igual que en cualquier otro alta de afiliado) ni si ya tenía
    // su propio registro.
    const selfAdded = await this.ensureSelfAffiliate(person.cedula);
    // Su propio afiliado recién creado: si ya tenía foto del volante (se borró y se vuelve a subir), se reconecta
    if (selfAdded) await this.reconnectSelfPhotos([person.cedula]);

    const how = entryHow(opts);
    const who = opts.enteredBy?.name ?? opts.adminName ?? null;
    // Si se había eliminado como afiliado, con esto volvió: queda quién y cómo, y lo de un digitador (o un
    // coordinador) le sale al Admin en «Por revisar», como cualquier afiliado que vuelve (hallazgo n.º 83)
    if (selfAdded)
      await this.removals?.markReturned([person.cedula], opts.enteredBy ? 'digitado' : 'admin', who ?? 'Admin', new Date(), !opts.enteredBy || !!opts.seenByAdmin, 'lider');
    if (how && isNew) await this.movements?.countEntry('leader', how, { added: 1 }, who);
    if (how && selfAdded) await this.movements?.countEntry('affiliate', how, { added: 1 }, who);

    return { leader: saved, isNew, personExisted };
  }

  // La foto del volante del líder como su propio afiliado (ver affiliate-photo-reconnect.ts):
  // sin esto, después de «Borrar TODO» y volver a subir, era la única que no volvía
  private reconnectSelfPhotos(cedulas: string[]): Promise<number> {
    return reconnectAffiliatePhotos((sql, params) => this.affiliatesRepository.manager.query(sql, params), cedulas);
  }

  // true: se creó su propio afiliado (no lo tenía)
  private async ensureSelfAffiliate(personCedula: string): Promise<boolean> {
    const rows: unknown[] = await this.affiliatesRepository.manager.query(
      `INSERT INTO affiliates ("personCedula", "leaderCedula")
       VALUES ($1, $1)
       ON CONFLICT ("personCedula") DO NOTHING
       RETURNING 1`,
      [personCedula],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  // ---- CARGA MASIVA: por LOTES, con SQL directo — ver explicación completa en
  // coordinators.service.ts (mismo patrón, solo cambia la tabla de "padre" a
  // validar: aquí es coordinators, no groups).
  // adminName: quien sube el Excel (queda como quien volvió a meter a un afiliado eliminado)
  async bulkCreate(rows: CreateLeaderInput[], adminName = 'Admin'): Promise<any[]> {
    const results: any[] = [];

    const coordCedulasInRows = [...new Set(rows.map((r) => r.coordinatorCedula).filter(Boolean))];
    // Por partes, por si la columna COORDINA trae de todo (ver in-parts.ts)
    const existingCoordinators = await findInParts(coordCedulasInRows, (part) => this.coordinatorsRepository.find({ where: { personCedula: In(part) } }));
    const validCoordCedulas = new Set(existingCoordinators.map((c) => c.personCedula));

    const validRows: CreateLeaderInput[] = [];
    for (const row of rows) {
      const cedulaError = cedulaValidationError(row.cedula);
      if (cedulaError) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: cedulaError,
        });
      } else if (!row.coordinatorCedula) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: 'Falta el Coordinador — todo Líder debe pertenecer a un Coordinador',
        });
      } else if (!validCoordCedulas.has(row.coordinatorCedula)) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: `El Coordinador con cédula "${row.coordinatorCedula}" no existe`,
        });
      } else {
        validRows.push(row);
      }
    }

    // Si la misma cédula aparece más de una vez, nos quedamos con la ÚLTIMA
    // aparición — SOBRE TODO EL ARCHIVO, no lote por lote (ver el mismo comentario
    // en coordinators.service.ts / affiliates.service.ts).
    const dedupedRows = Array.from(
      validRows.reduce((map, row) => map.set(row.cedula, row), new Map<string, CreateLeaderInput>()).values(),
    );

    for (let i = 0; i < dedupedRows.length; i += BATCH_SIZE) {
      const batch = dedupedRows.slice(i, i + BATCH_SIZE);
      await this.processBatch(batch, results, adminName);
    }

    return results;
  }

  // batch ya viene sin coordinador inválido y sin cédulas repetidas (bulkCreate
  // lo resuelve una sola vez sobre TODO el archivo).
  private async processBatch(batch: CreateLeaderInput[], results: any[], adminName = 'Admin'): Promise<void> {
    if (batch.length === 0) return;

    const cedulas = batch.map((r) => r.cedula);

    const existing = await this.leadersRepository
      .createQueryBuilder('l')
      .select('l.personCedula', 'personCedula')
      .where('l.personCedula IN (:...cedulas)', { cedulas })
      .getRawMany();
    const existingSet = new Set(existing.map((e) => e.personCedula));

    const personValues: any[] = [];
    const personPlaceholders = batch.map((row, i) => {
      const b = i * 10;
      personValues.push(
        row.cedula,
        normalizeUpperRequired(row.firstName),
        normalizeUpperRequired(row.lastName),
        cleanPhone(row.phone) ?? null,
        cleanPhone(row.phone2) ?? null,
        cleanEmail(row.email) ?? null,
        cleanAddress(row.address) ?? null,
        neighborhoodValue(row.neighborhood, 'excel') ?? null,
        municipalityValue(row.municipality) ?? null,
        normalizeUpper(row.sex) ?? null,
      );
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10})`;
    });

    await this.peopleRepository.manager.query(
      `INSERT INTO persons (cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, sex)
       VALUES ${personPlaceholders.join(', ')}
       ON CONFLICT (cedula) DO UPDATE SET
         "firstName" = EXCLUDED."firstName",
         "lastName" = EXCLUDED."lastName",
         phone = COALESCE(EXCLUDED.phone, persons.phone),
         phone2 = COALESCE(EXCLUDED.phone2, persons.phone2),
         email = COALESCE(EXCLUDED.email, persons.email),
         address = COALESCE(EXCLUDED.address, persons.address),
         neighborhood = COALESCE(EXCLUDED.neighborhood, persons.neighborhood),
         municipality = COALESCE(EXCLUDED.municipality, persons.municipality),
         sex = COALESCE(EXCLUDED.sex, persons.sex)`,
      personValues,
    );

    const rowsWithBirthDate = batch.filter((r) => r.birthDate);
    if (rowsWithBirthDate.length > 0) {
      const bdValues: any[] = [];
      const bdPlaceholders = rowsWithBirthDate.map((row, i) => {
        bdValues.push(row.cedula, row.birthDate);
        return `($${i * 2 + 1}, $${i * 2 + 2}::date)`;
      });
      await this.peopleRepository.manager.query(
        `UPDATE persons SET "birthDate" = v.bd
         FROM (VALUES ${bdPlaceholders.join(', ')}) AS v(cedula, bd)
         WHERE persons.cedula = v.cedula`,
        bdValues,
      );
    }

    const leaderValues: any[] = [];
    const leaderPlaceholders = batch.map((row, i) => {
      leaderValues.push(row.cedula, row.coordinatorCedula);
      return `($${i * 2 + 1}, $${i * 2 + 2})`;
    });

    await this.leadersRepository.manager.query(
      `INSERT INTO leaders ("personCedula", "coordinatorCedula")
       VALUES ${leaderPlaceholders.join(', ')}
       ON CONFLICT ("personCedula") DO UPDATE SET
         "coordinatorCedula" = EXCLUDED."coordinatorCedula"`,
      leaderValues,
    );

    // Reconecta el estado cacheado de Pedagogía en los líderes RECIÉN creados
    // (no en los que ya existían, para no pisar su estado actual) que
    // resultan tener notas de una vida anterior — ej. se borró la base y se
    // volvió a subir el mismo Excel. Se toma la nota más reciente de cada
    // cédula, igual que hace createNote() con una visita nueva.
    const newCedulas = batch.map((r) => r.cedula).filter((cedula) => !existingSet.has(cedula));
    if (newCedulas.length > 0) {
      await this.leadersRepository.manager.query(
        `UPDATE leaders l
         SET "pedagogyStatus" = latest.status
         FROM (
           SELECT DISTINCT ON (n."leaderCedula") n."leaderCedula", n.status
           FROM pedagogy_notes n
           WHERE n."leaderCedula" = ANY($1)
           ORDER BY n."leaderCedula", n."createdAt" DESC
         ) latest
         WHERE l."personCedula" = latest."leaderCedula"`,
        [newCedulas],
      );
    }

    // Mismo comportamiento que Elector (ver ensureSelfAffiliate/create()) — acá
    // por lote, para TODOS los líderes del batch (nuevos y ya existentes: es
    // ON CONFLICT DO NOTHING, así que a los que ya tenían su propio afiliado
    // no les pasa nada).
    // RETURNING: los que de verdad se crearon (para «Movimientos»: el líder nuevo también es afiliado)
    const selfRows: Array<{ personCedula: string }> = await this.leadersRepository.manager.query(
      `INSERT INTO affiliates ("personCedula", "leaderCedula")
       SELECT unnest($1::text[]), unnest($1::text[])
       ON CONFLICT ("personCedula") DO NOTHING
       RETURNING "personCedula"`,
      [cedulas],
    );
    const selfAdded = new Set((Array.isArray(selfRows) ? selfRows : []).map((r) => r.personCedula));
    // Sus fotos del volante, en segundo plano (como en la carga de afiliados): con miles de líderes
    // nuevos de verdad no hay nada que reconectar y no vale la pena hacer esperar la carga
    if (selfAdded.size > 0) {
      this.reconnectSelfPhotos([...selfAdded]).catch((err) => console.warn('Reconectar fotos de los líderes tras la carga falló:', safeError(err)));
      // Los que se habían eliminado como afiliados: volvieron por el Excel del Admin (n.º 83)
      await this.removals?.markReturned([...selfAdded], 'admin', adminName, new Date(), true, 'lider');
    }

    batch.forEach((row) => {
      results.push({
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        success: true,
        isNew: !existingSet.has(row.cedula),
        ...(selfAdded.has(row.cedula) ? { selfAffiliate: true } : {}),
      });
    });
  }

  async updateReviewStatus(personCedula: string, reviewStatus: 'pending' | 'approved' | 'rejected') {
    await this.leadersRepository.update({ personCedula }, { reviewStatus });
    return this.leadersRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
  }

  // Editar datos y/o TRANSFERIR a otro coordinador
  async update(personCedula: string, data: UpdateLeaderInput): Promise<Leader> {
    const leader = await this.leadersRepository.findOneBy({ personCedula });
    if (!leader) {
      throw new BadRequestException(`No existe un líder con cédula "${personCedula}"`);
    }

    if (data.coordinatorCedula && data.coordinatorCedula !== leader.coordinatorCedula) {
      const coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: data.coordinatorCedula });
      if (!coordinator) {
        throw new BadRequestException(`El Coordinador con cédula "${data.coordinatorCedula}" no existe`);
      }
      // Solo el coordinador (con save se reescribía la fila, y si alguien lo quitaba mientras tanto, volvía; hallazgo n.º 158)
      const moved = await this.leadersRepository.update({ personCedula }, { coordinatorCedula: data.coordinatorCedula });
      if (!moved.affected) throw new NotFoundException(GONE_WHILE_EDITING);
    }

    // Solo lo que viene: lo que otro cambió mientras tanto (la foto, la aprobación) se queda (hallazgo n.º 158)
    await updatePersonFields(this.peopleRepository, personCedula, data);

    const out = await this.leadersRepository.findOne({
      where: { personCedula },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
    if (!out) throw new NotFoundException(GONE_WHILE_EDITING);
    return out;
  }

  // No se deja borrar un líder con afiliados debajo — hay que reasignarlos o
  // borrarlos primero, para no dejar afiliados "colgando" de un líder inexistente.
  // Su propio afiliado (el auto-registro de ensureSelfAffiliate) NO cuenta para
  // este chequeo — si no, ningún líder se podría borrar nunca, porque siempre
  // tiene al menos ese uno.
  async remove(personCedula: string): Promise<void> {
    const leader = await this.leadersRepository.findOneBy({ personCedula });
    if (!leader) {
      throw new BadRequestException(`No existe un líder con cédula "${personCedula}"`);
    }

    const [{ count }] = await this.leadersRepository.manager.query(
      'SELECT count(*)::int AS count FROM affiliates WHERE "leaderCedula" = $1 AND "personCedula" != $1',
      [personCedula],
    );
    if (count > 0) {
      throw new BadRequestException(
        `No se puede eliminar: este líder todavía tiene ${count} afiliado(s). Reasígnalos a otro líder o bórralos primero.`,
      );
    }

    // Se borra junto con su propio afiliado (si lo tenía) — si no, quedaría un
    // afiliado huérfano apuntando a un líder que ya no existe. SOLO el suyo
    // propio (leaderCedula = su cédula): si su cédula era afiliado de OTRO
    // líder (ensureSelfAffiliate no pisa a quien la tenía primero), ese
    // afiliado es del otro líder y no se toca.
    const self = await this.affiliatesRepository.delete({ personCedula, leaderCedula: personCedula });
    await this.leadersRepository.delete({ personCedula });
    await this.movements?.countEntry('leader', 'ficha', { removed: 1 });
    if (self?.affected) await this.movements?.countEntry('affiliate', 'ficha', { removed: self.affected });
  }
}