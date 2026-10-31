import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Between } from 'typeorm';
import { CallLog, CallResult, CALL_RESULTS, CALL_RESULT_LABELS } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { normalizeUpper } from '../shared/normalize.util.js';
import { findInParts, inParts, ROWS_PER_INSERT } from '../shared/in-parts.js';
import { callingWhere, callerScopeSql, CALLING_COUNT_FROM, CALLING_FROM, toCallingAffiliate, type CallingPageQuery, type CallingRow } from './calling-page.js';
import { personNameOrder } from '../people/person-search.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LEGACY_SECURITY_CODE } from '../tenancy/campaign.entity.js';

// Tope de un borrado en bloque — más que todas las llamadas de una campaña grande.
const BULK_DELETE_MAX = 200_000;
const DELETE_CHUNK = 5000;

function fullName(person: { firstName: string; lastName: string } | null | undefined): string {
  return person ? `${person.firstName} ${person.lastName}` : 'Sin asignar';
}

interface LastCallRow {
  personCedula: string;
  result: CallResult;
  calledAt: Date;
  callerFirstName: string;
  callerLastName: string;
}

export interface CallFilters {
  result?: CallResult;
  callerCedula?: string;
  coordinatorCedula?: string;
  leaderCedula?: string;
  dateFrom?: string;
  dateTo?: string;
}

// Label (como viene en un Excel) -> código interno — para la carga masiva,
// donde la columna RESULTADO trae texto en español, no el código.
const CALL_RESULT_BY_LABEL: Record<string, CallResult> = Object.fromEntries(
  CALL_RESULTS.map((code) => [normalizeUpper(CALL_RESULT_LABELS[code]), code]),
);

@Injectable()
export class CallsService {
  constructor(
    @InjectRepository(CallLog)
    private readonly callsRepository: Repository<CallLog>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @Optional() private readonly tenancy?: TenancyService,
  ) {}

  // Lista completa de Afiliados para el panel del Llamador, con su última
  // llamada (si tiene) para pintar el estado, y la cadena Líder/Coordinador
  // para los filtros — se trae todo de una vez (igual que ExportPanel/
  // AffiliatesPanel, hasta 40 mil filas) y el filtrado es del lado del navegador.
  // Panel del Llamador por páginas (ver calling-page.ts). callerCedula: el
  // Llamador (solo ve lo que le asignaron); null para el Admin (ve todo).
  async listAffiliatesPage(q: CallingPageQuery, callerCedula: string | null = null) {
    const where = callingWhere(q, callerCedula);
    const n = where.params.length;
    const [rows, [{ total }]] = await Promise.all([
      this.callsRepository.query(
        `SELECT a."personCedula", p."firstName", p."lastName", p.phone, p.address, p.neighborhood,
                a."leaderCedula", lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName",
                l."coordinatorCedula", cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName",
                lc.result, lc."calledAt", lc."callerFirstName", lc."callerLastName"
           ${CALLING_FROM}
           ${where.sql}
          ORDER BY ${personNameOrder('p')}, a."personCedula"
          LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...where.params, q.limit, q.offset],
      ) as Promise<CallingRow[]>,
      // El total no necesita la última llamada de cada uno, salvo si se filtra por ella
      this.callsRepository.query(`SELECT count(*)::int AS total ${q.status ? CALLING_FROM : CALLING_COUNT_FROM} ${where.sql}`, where.params) as Promise<
        { total: number }[]
      >,
    ]);
    return { rows: rows.map(toCallingAffiliate), total };
  }

  // Opciones de los filtros del Llamador: coordinadores y líderes que tienen
  // afiliados (lo que antes se sacaba de recorrer la lista completa).
  async callingFilterOptions(callerCedula: string | null = null) {
    const rows: { leaderCedula: string; leaderName: string; coordinatorCedula: string | null; coordinatorName: string | null }[] =
      await this.callsRepository.query(
        `
        SELECT DISTINCT a."leaderCedula", lp."firstName" || ' ' || lp."lastName" AS "leaderName",
               l."coordinatorCedula", cp."firstName" || ' ' || cp."lastName" AS "coordinatorName"
          FROM affiliates a
          LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
          LEFT JOIN persons lp ON lp.cedula = l."personCedula"
          LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
          ${callerCedula ? `WHERE ${callerScopeSql('$1')}` : ''}`,
        callerCedula ? [callerCedula] : [],
      );
    return rows.map((r) => ({
      leaderCedula: r.leaderCedula,
      leaderName: r.leaderName ?? 'Sin asignar',
      coordinatorCedula: r.coordinatorCedula,
      coordinatorName: r.coordinatorName ?? 'Sin asignar',
    }));
  }

  async listAffiliatesForCalling() {
    const affiliates = await this.affiliatesRepository.find({
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
    });

    const lastCallRows: LastCallRow[] = await this.callsRepository.query(`
      SELECT DISTINCT ON (cl."personCedula") cl."personCedula", cl.result, cl."calledAt",
             p."firstName" AS "callerFirstName", p."lastName" AS "callerLastName"
        FROM call_logs cl
        JOIN persons p ON p.cedula = cl."callerCedula"
       ORDER BY cl."personCedula", cl."calledAt" DESC
    `);
    const lastCallByCedula = new Map(lastCallRows.map((r) => [r.personCedula, r]));

    return affiliates.map((a) => {
      const lastCall = lastCallByCedula.get(a.personCedula);
      return {
        personCedula: a.personCedula,
        person: a.person,
        leaderCedula: a.leaderCedula,
        leaderName: fullName(a.leader?.person),
        coordinatorCedula: a.leader?.coordinatorCedula ?? null,
        coordinatorName: fullName(a.leader?.coordinator?.person),
        lastCall: lastCall
          ? { result: lastCall.result, calledAt: lastCall.calledAt, callerName: `${lastCall.callerFirstName} ${lastCall.callerLastName}` }
          : null,
      };
    });
  }

  // Un Llamador solo puede ver el historial y registrar llamadas de los
  // afiliados que le asignaron (el Admin, de todos).
  async assertCallerCanCall(callerCedula: string, personCedula: string): Promise<void> {
    const rows: unknown[] = await this.callsRepository.query(
      `SELECT 1 FROM affiliates a WHERE a."personCedula" = $1 AND ${callerScopeSql('$2')} LIMIT 1`,
      [personCedula, callerCedula],
    );
    if (rows.length === 0) {
      throw new ForbiddenException('Ese afiliado no está entre tus asignados');
    }
  }

  getHistory(personCedula: string) {
    return this.callsRepository.find({
      where: { personCedula },
      relations: ['caller'],
      order: { calledAt: 'DESC' },
    });
  }

  async registerCall(
    personCedula: string,
    callerCedula: string,
    result: CallResult,
    note: string | null,
    callbackAt: string | null,
  ): Promise<CallLog> {
    if (!CALL_RESULTS.includes(result)) {
      throw new BadRequestException('Resultado de llamada inválido');
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new NotFoundException('Ese afiliado no existe');
    }

    const call = this.callsRepository.create({
      personCedula,
      callerCedula,
      result,
      note: note?.trim() || null,
      callbackAt: callbackAt ? new Date(callbackAt) : null,
    });
    return this.callsRepository.save(call);
  }

  // Para Admin: historial completo con filtros — trae también la cadena
  // Líder/Coordinador ACTUAL de cada cédula (puede venir vacía si el Afiliado
  // ya no existe) para poder filtrar y mostrarla en la tabla.
  async findAll(filters: CallFilters) {
    const where: Record<string, unknown> = {};
    if (filters.result) where.result = filters.result;
    if (filters.callerCedula) where.callerCedula = filters.callerCedula;
    if (filters.dateFrom && filters.dateTo) {
      where.calledAt = Between(new Date(filters.dateFrom), new Date(`${filters.dateTo}T23:59:59`));
    }

    const calls = await this.callsRepository.find({
      where,
      relations: ['person', 'caller'],
      order: { calledAt: 'DESC' },
    });

    // Por partes: puede haber más personas llamadas de las que caben en una consulta (ver in-parts.ts)
    const cedulas = [...new Set(calls.map((c) => c.personCedula))];
    const affiliates = await findInParts(cedulas, (part) =>
      this.affiliatesRepository.find({
        where: { personCedula: In(part) },
        relations: ['leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      }),
    );
    const affiliateByCedula = new Map(affiliates.map((a) => [a.personCedula, a]));

    let rows = calls.map((c) => {
      const affiliate = affiliateByCedula.get(c.personCedula);
      return {
        id: c.id,
        personCedula: c.personCedula,
        affiliateName: fullName(c.person),
        affiliatePhone: c.person?.phone ?? null,
        result: c.result,
        note: c.note,
        callbackAt: c.callbackAt,
        calledAt: c.calledAt,
        callerName: fullName(c.caller),
        callerCedula: c.callerCedula,
        leaderCedula: affiliate?.leaderCedula ?? null,
        leaderName: affiliate ? fullName(affiliate.leader?.person) : null,
        coordinatorCedula: affiliate?.leader?.coordinatorCedula ?? null,
        coordinatorName: affiliate ? fullName(affiliate.leader?.coordinator?.person) : null,
      };
    });

    if (filters.coordinatorCedula) rows = rows.filter((r) => r.coordinatorCedula === filters.coordinatorCedula);
    if (filters.leaderCedula) rows = rows.filter((r) => r.leaderCedula === filters.leaderCedula);

    return rows;
  }

  async remove(id: number): Promise<void> {
    const result = await this.callsRepository.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException('Ese registro de llamada no existe');
    }
  }

  // Borra varias llamadas de una vez: las que el Admin marcó, o todas las que
  // tenía filtradas en el Historial (el navegador manda la lista exacta de lo
  // que ve, así no se borra nada distinto). Pide el código de seguridad de la
  // campaña, como los demás borrados (ver system.service.ts).
  async removeMany(ids: unknown, specialCode: string): Promise<{ deleted: number }> {
    if (specialCode !== (this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE)) {
      throw new BadRequestException('Código de seguridad incorrecto');
    }
    const clean = Array.isArray(ids) ? [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))] : [];
    if (clean.length === 0) {
      throw new BadRequestException('No hay llamadas para borrar');
    }
    if (clean.length > BULK_DELETE_MAX) {
      throw new BadRequestException(`Son demasiadas de una vez (máximo ${BULK_DELETE_MAX})`);
    }
    let deleted = 0;
    for (let i = 0; i < clean.length; i += DELETE_CHUNK) {
      const result = await this.callsRepository.delete({ id: In(clean.slice(i, i + DELETE_CHUNK)) });
      deleted += result.affected ?? 0;
    }
    return { deleted };
  }

  // Carga masiva desde Excel — para resultados de llamadas hechas por fuera
  // del sistema. Igual dinámica que una llamada registrada a mano: nunca
  // actualiza, cada fila es una llamada nueva en el historial.
  async bulkImport(
    rows: Array<{ personCedula: string; resultRaw: string; note?: string }>,
    callerCedula: string,
  ): Promise<Array<{ cedula: string; firstName?: string; lastName?: string; success: boolean; isNew?: boolean; message?: string }>> {
    const results: Array<{ cedula: string; firstName?: string; lastName?: string; success: boolean; isNew?: boolean; message?: string }> = [];

    const cedulas = [...new Set(rows.map((r) => r.personCedula))];
    const affiliates = await findInParts(cedulas, (part) => this.affiliatesRepository.find({ where: { personCedula: In(part) }, relations: ['person'] }));
    const affiliateByCedula = new Map(affiliates.map((a) => [a.personCedula, a]));
    const toInsert: CallLog[] = [];

    for (const row of rows) {
      const affiliate = affiliateByCedula.get(row.personCedula);
      if (!affiliate) {
        results.push({ cedula: row.personCedula, success: false, message: 'No existe un afiliado con esa cédula' });
        continue;
      }

      const normalized = normalizeUpper(row.resultRaw) ?? '';
      const resultCode = CALL_RESULTS.includes(normalized.toLowerCase() as CallResult)
        ? (normalized.toLowerCase() as CallResult)
        : CALL_RESULT_BY_LABEL[normalized];

      if (!resultCode) {
        results.push({
          cedula: row.personCedula,
          firstName: affiliate.person.firstName,
          lastName: affiliate.person.lastName,
          success: false,
          message: `Resultado "${row.resultRaw}" no se reconoce`,
        });
        continue;
      }

      toInsert.push(
        this.callsRepository.create({
          personCedula: row.personCedula,
          callerCedula,
          result: resultCode,
          note: row.note?.trim() || null,
        }),
      );
      results.push({ cedula: row.personCedula, firstName: affiliate.person.firstName, lastName: affiliate.person.lastName, success: true, isNew: true });
    }
    // De a ROWS_PER_INSERT por consulta (antes una por fila: 70 mil tardaban minutos)
    for (const part of inParts(toInsert, ROWS_PER_INSERT)) await this.callsRepository.insert(part);

    return results;
  }
}
