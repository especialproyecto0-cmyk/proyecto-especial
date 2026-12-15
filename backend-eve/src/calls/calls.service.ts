import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { clip } from '../shared/text-limits.js';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { CallLog, CallResult, CALL_RESULTS, CALL_RESULT_LABELS } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { normalizeUpper } from '../shared/normalize.util.js';
import { findInParts, inParts, readInParts, ROWS_PER_INSERT } from '../shared/in-parts.js';
import type { XlsxSheet } from '../shared/xlsx-stream.js';
import { callingWhere, callerScopeSql, CALLING_COUNT_FROM, CALLING_FROM, toCallingAffiliate, type CallingPageQuery, type CallingRow } from './calling-page.js';
import {
  callsHistoryWhere,
  HISTORY_EXCEL_COLUMNS,
  HISTORY_ORDER,
  HISTORY_SELECT,
  toHistoryCall,
  toHistoryExcelRow,
  type CallsHistoryQuery,
  type HistoryRow,
} from './calls-history.js';
import { canUseSearchIndex, personNameOrder } from '../people/person-search.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LEGACY_SECURITY_CODE } from '../tenancy/campaign.entity.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';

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

export interface NamedPerson {
  cedula: string;
  name: string;
}

type NameRow = { cedula: string; firstName: string | null; lastName: string | null };

// Label (como viene en un Excel) -> código interno — para la carga masiva,
// donde la columna RESULTADO trae texto en español, no el código.
const CALL_RESULT_BY_LABEL: Record<string, CallResult> = Object.fromEntries(
  CALL_RESULTS.map((code) => [normalizeUpper(CALL_RESULT_LABELS[code]), code]),
);

// La nota de una llamada y cuántas llamadas trae el historial de un afiliado (tanda A2, hallazgo n.º 164): sin tope,
// el Llamador podía guardar notas de varios MB y pedir después el historial con todas enteras
export const CALL_NOTE_MAX = 500;
export const CALL_HISTORY_MAX = 100;

@Injectable()
export class CallsService {
  constructor(
    @InjectRepository(CallLog)
    private readonly callsRepository: Repository<CallLog>,
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @Optional() private readonly tenancy?: TenancyService,
    // Un solo contador de intentos del código para todos los borrados (hallazgo n.º 15)
    @Optional() private readonly securityCodes?: SecurityCodeService,
  ) {}

  // El código de seguridad, con el contador de intentos (5 malos: 15 minutos de espera)
  private async assertCode(specialCode: unknown): Promise<void> {
    if (this.securityCodes) return this.securityCodes.assert(specialCode);
    if (specialCode !== (this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE)) {
      throw new BadRequestException('Código de seguridad incorrecto');
    }
  }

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

  // Las más nuevas, hasta CALL_HISTORY_MAX (antes todas, enteras; n.º 164)
  getHistory(personCedula: string) {
    return this.callsRepository.find({
      where: { personCedula },
      relations: ['caller'],
      order: { calledAt: 'DESC' },
      take: CALL_HISTORY_MAX,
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
    const cleanNote = note?.trim() || null;
    if (cleanNote && cleanNote.length > CALL_NOTE_MAX) {
      throw new BadRequestException(`La nota puede tener hasta ${CALL_NOTE_MAX} letras (tiene ${cleanNote.length}).`);
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new NotFoundException('Ese afiliado no existe');
    }

    const call = this.callsRepository.create({
      personCedula,
      callerCedula,
      result,
      note: cleanNote,
      callbackAt: callbackAt ? new Date(callbackAt) : null,
    });
    return this.callsRepository.save(call);
  }

  // Historial del Admin y del Supervisor, por páginas (punto 58, ver calls-history.ts): la
  // página pedida y cuántas hay con esos filtros. Cada llamada trae el líder y el coordinador
  // de HOY de esa persona (vacíos si ya no es afiliado).
  async historyPage(q: CallsHistoryQuery): Promise<{ rows: ReturnType<typeof toHistoryCall>[]; total: number }> {
    const where = callsHistoryWhere(q, canUseSearchIndex(q.search));
    const [rows, counted] = await Promise.all([
      this.callsRepository.query(`${HISTORY_SELECT} ${where.sql} ${HISTORY_ORDER} LIMIT ${q.limit} OFFSET ${q.offset}`, where.params) as Promise<HistoryRow[]>,
      this.callsRepository.query(`SELECT count(*)::int AS total FROM call_logs c ${where.sql}`, where.params) as Promise<Array<{ total: number }>>,
    ]);
    return { rows: rows.map(toHistoryCall), total: Number(counted[0]?.total ?? 0) };
  }

  // Para los filtros del historial: quiénes han llamado y todos los coordinadores
  async historyOptions(): Promise<{ callers: NamedPerson[]; coordinators: NamedPerson[] }> {
    // Quiénes han llamado, saltando por el índice de callerCedula (no recorre todas las llamadas)
    const callers: NameRow[] = await this.callsRepository.query(`
      WITH RECURSIVE who AS (
        (SELECT "callerCedula" AS cedula FROM call_logs ORDER BY "callerCedula" LIMIT 1)
        UNION ALL
        SELECT (SELECT "callerCedula" FROM call_logs WHERE "callerCedula" > who.cedula ORDER BY "callerCedula" LIMIT 1)
          FROM who WHERE who.cedula IS NOT NULL
      )
      SELECT who.cedula, p."firstName", p."lastName" FROM who LEFT JOIN persons p ON p.cedula = who.cedula WHERE who.cedula IS NOT NULL`);
    const coordinators: NameRow[] = await this.callsRepository.query(
      `SELECT co."personCedula" AS cedula, p."firstName", p."lastName" FROM coordinators co LEFT JOIN persons p ON p.cedula = co."personCedula"`,
    );
    const named = (list: NameRow[]) =>
      list
        .map((r) => ({ cedula: r.cedula, name: r.firstName !== null ? `${r.firstName} ${r.lastName ?? ''}`.trim() : r.cedula }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { callers: named(callers), coordinators: named(coordinators) };
  }

  // El Excel del historial con los filtros de la pantalla: se cuenta antes, y las filas se
  // leen de a partes mientras sale el archivo (ver shared/xlsx-stream.ts)
  async historyExport(q: CallsHistoryQuery): Promise<{ total: number; sheet: XlsxSheet }> {
    const where = callsHistoryWhere(q, canUseSearchIndex(q.search));
    const [counted]: Array<{ total: number }> = await this.callsRepository.query(`SELECT count(*)::int AS total FROM call_logs c ${where.sql}`, where.params);
    // La base de la campaña de quien descarga (se toma ya: el archivo sale después)
    const dataSource = this.callsRepository.manager.connection;
    const sql = `${HISTORY_SELECT} ${where.sql} ${HISTORY_ORDER}`;
    async function* rows() {
      for await (const part of readInParts<HistoryRow>(dataSource, sql, where.params)) yield part.map(toHistoryExcelRow);
    }
    return {
      total: Number(counted?.total ?? 0),
      sheet: { name: 'Llamadas', columns: HISTORY_EXCEL_COLUMNS, rows: rows(), empty: 'No hay llamadas con esos filtros' },
    };
  }

  // «Borrar todas las filtradas»: las del filtro de la pantalla. expected es cuántas veía la
  // persona; si ya no son esas (alguien registró o borró llamadas mientras tanto) no se borra
  // nada y se le pide volver a mirar. Las que se registren mientras se borra no se tocan.
  async removeByFilter(q: CallsHistoryQuery, expected: number, specialCode: string): Promise<{ deleted: number }> {
    await this.assertCode(specialCode);
    const where = callsHistoryWhere(q, canUseSearchIndex(q.search));
    const [found]: Array<{ total: number; last: number | null }> = await this.callsRepository.query(
      `SELECT count(*)::int AS total, max(c.id) AS last FROM call_logs c ${where.sql}`,
      where.params,
    );
    const total = Number(found?.total ?? 0);
    if (total === 0) throw new BadRequestException('No hay llamadas para borrar');
    if (total !== expected) {
      throw new BadRequestException(
        `Ahora son ${total.toLocaleString('es-CO')} llamadas con esos filtros, no ${Number(expected || 0).toLocaleString('es-CO')}. Actualiza la lista y revisa antes de borrar.`,
      );
    }
    if (total > BULK_DELETE_MAX) {
      throw new BadRequestException(`Son demasiadas de una vez: hasta ${BULK_DELETE_MAX.toLocaleString('es-CO')}. Filtra por fechas y bórralas por partes.`);
    }
    // Solo hasta la última que se veía: las nuevas no entran
    const scoped = `${where.sql ? `${where.sql} AND` : 'WHERE'} c.id <= $${where.params.length + 1}`;
    let deleted = 0;
    while (deleted < total) {
      const ids: Array<{ id: number }> = await this.callsRepository.query(
        `SELECT c.id FROM call_logs c ${scoped} LIMIT ${Math.min(DELETE_CHUNK, total - deleted)}`,
        [...where.params, Number(found.last)],
      );
      if (ids.length === 0) break;
      const result = await this.callsRepository.delete({ id: In(ids.map((r) => r.id)) });
      deleted += result.affected ?? 0;
    }
    return { deleted };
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
    await this.assertCode(specialCode);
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
          note: row.note?.trim() ? clip(row.note.trim(), CALL_NOTE_MAX) : null,
        }),
      );
      results.push({ cedula: row.personCedula, firstName: affiliate.person.firstName, lastName: affiliate.person.lastName, success: true, isNew: true });
    }
    // De a ROWS_PER_INSERT por consulta (antes una por fila: 70 mil tardaban minutos)
    for (const part of inParts(toInsert, ROWS_PER_INSERT)) await this.callsRepository.insert(part);

    return results;
  }
}
