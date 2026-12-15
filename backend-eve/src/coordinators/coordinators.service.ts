import { Injectable, BadRequestException, Optional } from '@nestjs/common';
import { EntryOptions, enteredByColumns, entryHow, fillMissingPersonFields } from '../shared/entry-options.js';
import { MovementsService } from '../movements/movements.service.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';
import { cleanEmail, normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { findInParts } from '../shared/in-parts.js';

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
  sex?: string;
  groupCode?: string;
}

interface UpdateCoordinatorInput {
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
  groupCode?: string; // presente = transferir a otro grupo
}

const BATCH_SIZE = 2000; // filas por lote — bajo el límite de parámetros de Postgres, y un tamaño manejable

@Injectable()
export class CoordinatorsService {
  constructor(
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Group)
    private readonly groupsRepository: Repository<Group>,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  findAll(): Promise<Coordinator[]> {
    return this.coordinatorsRepository.find({ relations: ['person', 'group'] });
  }

  // Alta manual de UNO solo — sin cambios, aquí no hay problema de rendimiento
  async create(data: CreateCoordinatorInput, opts: EntryOptions = {}): Promise<{ coordinator: Coordinator; isNew: boolean; personExisted: boolean }> {
    const cedulaError = cedulaValidationError(data.cedula);
    if (cedulaError) {
      throw new BadRequestException(cedulaError);
    }
    if (!data.groupCode) {
      throw new BadRequestException('Falta el Grupo — todo Coordinador debe pertenecer a un Grupo');
    }
    const group = await this.groupsRepository.findOneBy({ code: data.groupCode });
    if (!group) {
      throw new BadRequestException(`El Grupo "${data.groupCode}" no existe`);
    }

    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });
    // Si esta cédula ya era una Persona (aunque nunca hubiera sido Coordinador),
    // el Admin la va a querer saber: puede ser un error de digitación de OTRA
    // persona ya existente, cuyo nombre está a punto de sobrescribirse.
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

    let coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: person.cedula });
    const isNew = !coordinator;

    if (coordinator) {
      coordinator.groupCode = data.groupCode;
    } else {
      coordinator = this.coordinatorsRepository.create({
        personCedula: person.cedula,
        groupCode: data.groupCode,
        ...enteredByColumns(opts),
      });
    }

    const saved = await this.coordinatorsRepository.save(coordinator);
    const how = entryHow(opts);
    if (how && isNew) await this.movements?.countEntry('coordinator', how, { added: 1 }, opts.enteredBy?.name ?? opts.adminName ?? null);
    return { coordinator: saved, isNew, personExisted };
  }

  // ---- CARGA MASIVA: por LOTES, con SQL directo, en vez de fila por fila ----
  // Cada lote hace solo 3 consultas (sin importar cuántas filas tenga el lote):
  // 1) revisar cuáles ya existían (para saber isNew), 2) guardar/actualizar las
  // Personas de TODO el lote de un golpe, 3) guardar/actualizar los Coordinadores
  // de TODO el lote de un golpe. Con la base en la nube (Railway), esto es lo que
  // de verdad cambia el tiempo: en vez de miles de viajes de ida y vuelta, son
  // unos pocos por lote.
  //
  // COALESCE: si esta fila del Excel no trae, por ejemplo, TELEFONO, el
  // COALESCE hace que se quede con el valor que ya tenía guardado, en vez de
  // borrarlo — igual que hacía la lógica anterior fila por fila.
  async bulkCreate(rows: CreateCoordinatorInput[]): Promise<any[]> {
    const results: any[] = [];

    const groupCodesInRows = [...new Set(rows.map((r) => r.groupCode).filter(Boolean))] as string[];
    // Por partes, por si la columna del grupo trae de todo (ver in-parts.ts)
    const existingGroups = await findInParts(groupCodesInRows, (part) => this.groupsRepository.find({ where: { code: In(part) } }));
    const validGroupCodes = new Set(existingGroups.map((g) => g.code));

    const validRows: CreateCoordinatorInput[] = [];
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
      } else if (!row.groupCode) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: 'Falta el Grupo — todo Coordinador debe pertenecer a un Grupo',
        });
      } else if (!validGroupCodes.has(row.groupCode)) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: `El Grupo "${row.groupCode}" no existe`,
        });
      } else {
        validRows.push(row);
      }
    }

    // Si la misma cédula aparece más de una vez, nos quedamos con la ÚLTIMA
    // aparición — SOBRE TODO EL ARCHIVO, no lote por lote (antes una repetida
    // que caía en dos lotes de 2000 distintos no se detectaba como repetida
    // entre sí, y se contaba como "actualizado" en vez de colapsarse en una sola).
    const dedupedRows = Array.from(
      validRows.reduce((map, row) => map.set(row.cedula, row), new Map<string, CreateCoordinatorInput>()).values(),
    );

    for (let i = 0; i < dedupedRows.length; i += BATCH_SIZE) {
      const batch = dedupedRows.slice(i, i + BATCH_SIZE);
      await this.processBatch(batch, results);
    }

    return results;
  }

  // batch ya viene sin grupo inválido y sin cédulas repetidas (bulkCreate lo
  // resuelve una sola vez sobre TODO el archivo).
  private async processBatch(batch: CreateCoordinatorInput[], results: any[]): Promise<void> {
    if (batch.length === 0) return;

    const cedulas = batch.map((r) => r.cedula);

    // 1) ¿Cuáles de estas cédulas YA eran coordinadores? (para saber isNew después)
    const existing = await this.coordinatorsRepository
      .createQueryBuilder('c')
      .select('c.personCedula', 'personCedula')
      .where('c.personCedula IN (:...cedulas)', { cedulas })
      .getRawMany();
    const existingSet = new Set(existing.map((e) => e.personCedula));

    // 2) Upsert de Personas — TODO el lote en una sola consulta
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

    // birthDate aparte: como es tipo 'date', un valor vacío ('' o undefined) puede
    // romper el INSERT si se manda como texto vacío — lo actualizamos solo para
    // las filas que sí traen fecha, en una segunda consulta liviana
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

    // 3) Upsert de Coordinadores — TODO el lote en una sola consulta
    const coordValues: any[] = [];
    const coordPlaceholders = batch.map((row, i) => {
      coordValues.push(row.cedula, row.groupCode);
      return `($${i * 2 + 1}, $${i * 2 + 2})`;
    });

    await this.coordinatorsRepository.manager.query(
      `INSERT INTO coordinators ("personCedula", "groupCode")
       VALUES ${coordPlaceholders.join(', ')}
       ON CONFLICT ("personCedula") DO UPDATE SET
         "groupCode" = EXCLUDED."groupCode"`,
      coordValues,
    );

    batch.forEach((row) => {
      results.push({
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        success: true,
        isNew: !existingSet.has(row.cedula),
      });
    });
  }

  // Editar datos y/o TRANSFERIR a otro grupo
  async update(personCedula: string, data: UpdateCoordinatorInput): Promise<Coordinator> {
    const coordinator = await this.coordinatorsRepository.findOneBy({ personCedula });
    if (!coordinator) {
      throw new BadRequestException(`No existe un coordinador con cédula "${personCedula}"`);
    }

    if (data.groupCode && data.groupCode !== coordinator.groupCode) {
      const group = await this.groupsRepository.findOneBy({ code: data.groupCode });
      if (!group) {
        throw new BadRequestException(`El Grupo "${data.groupCode}" no existe`);
      }
      coordinator.groupCode = data.groupCode;
      await this.coordinatorsRepository.save(coordinator);
    }

    const person = await this.peopleRepository.findOneBy({ cedula: personCedula });
    if (person) {
      if (data.firstName) person.firstName = normalizeUpperRequired(data.firstName);
      if (data.lastName) person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone !== undefined) person.phone = data.phone ? (cleanPhone(data.phone) ?? data.phone) : data.phone;
      if (data.phone2 !== undefined) person.phone2 = data.phone2 ? (cleanPhone(data.phone2) ?? data.phone2) : data.phone2;
      if (data.email !== undefined) person.email = data.email ? (cleanEmail(data.email) ?? data.email) : data.email;
      if (data.address !== undefined) person.address = cleanAddress(data.address) ?? person.address;
      if (data.neighborhood !== undefined) person.neighborhood = neighborhoodValue(data.neighborhood) ?? person.neighborhood;
      if (data.municipality !== undefined) person.municipality = municipalityValue(data.municipality) ?? person.municipality;
      if (data.birthDate !== undefined) person.birthDate = data.birthDate;
      if (data.sex !== undefined) person.sex = normalizeUpper(data.sex) ?? person.sex;
      await this.peopleRepository.save(person);
    }

    return this.coordinatorsRepository.findOne({
      where: { personCedula },
      relations: ['person', 'group'],
    }) as Promise<Coordinator>;
  }

  // No se deja borrar un coordinador con líderes debajo — hay que reasignarlos
  // o borrarlos primero.
  async remove(personCedula: string): Promise<void> {
    const coordinator = await this.coordinatorsRepository.findOneBy({ personCedula });
    if (!coordinator) {
      throw new BadRequestException(`No existe un coordinador con cédula "${personCedula}"`);
    }

    const [{ count }] = await this.coordinatorsRepository.manager.query(
      'SELECT count(*)::int AS count FROM leaders WHERE "coordinatorCedula" = $1',
      [personCedula],
    );
    if (count > 0) {
      throw new BadRequestException(
        `No se puede eliminar: este coordinador todavía tiene ${count} líder(es). Reasígnalos a otro coordinador o bórralos primero.`,
      );
    }

    await this.coordinatorsRepository.delete({ personCedula });
    await this.movements?.countEntry('coordinator', 'ficha', { removed: 1 });
  }
}