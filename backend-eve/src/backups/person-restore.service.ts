import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { SUPPORT_NAME } from '../shared/support-name.js';
import { DataSource, QueryRunner } from 'typeorm';
import { BackupsService, bogotaLabel } from './backups.service.js';
import { readBackup } from './backup-format.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { MovementsService } from '../movements/movements.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { inParts, ROWS_PER_INSERT } from '../shared/in-parts.js';
import { clearCrossIfCensusOff } from '../census/census-switch.js';
import { campaignPhotoPrefix, existingPhotoKeys, isS3Key } from '../storage/photo-storage.js';
import {
  str,
  buildOps,
  cleanCedulas,
  cleanChoice,
  emptySnapshot,
  opsTotals,
  Parents,
  personPlan,
  PERSON_PHOTO_COLUMNS,
  RestoreOps,
  Row,
  Snapshot,
  withBelow,
} from './person-restore.js';

// Restaurar personas de un respaldo (Super Admin › Respaldos): una cédula o
// una lista, con lo que tenían debajo si se pide. Lee el respaldo dos veces
// (primero quién es de quién, después solo las filas que hacen falta: así no
// se carga entera en memoria una campaña de 300 mil), compara con hoy y, al
// guardar, agrega o actualiza solo esas personas, con un respaldo «antes de»
// de la campaña. Ver person-restore.ts.

const MAX_CEDULAS = 50_000;
const TABLES = ['persons', 'coordinators', 'leaders', 'affiliates', 'users', 'groups'] as const;
type TableName = (typeof TABLES)[number];
const KEY: Record<TableName, string> = {
  persons: 'cedula',
  coordinators: 'personCedula',
  leaders: 'personCedula',
  affiliates: 'personCedula',
  users: 'personCedula',
  groups: 'code',
};
const MAP: Record<TableName, keyof Snapshot> = {
  persons: 'persons',
  coordinators: 'coordinators',
  leaders: 'leaders',
  affiliates: 'affiliates',
  users: 'users',
  groups: 'groups',
};
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

interface Loaded {
  backup: Snapshot;
  now: Snapshot;
  parents: Parents;
  requested: string[];
  restoreSet: Set<string>;
  label: string;
}

@Injectable()
export class PersonRestoreService {
  constructor(
    private readonly backups: BackupsService,
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  // ¿Está esa cédula en ese respaldo? (para buscar en cuál, del más nuevo al
  // más viejo). Una sola vuelta, y solo se leen las filas que la nombran.
  async find(id: string, campaignInput: unknown, cedulaInput: unknown) {
    const campaignId = Number(campaignInput);
    const cedula = str(cedulaInput).replace(/[\s.,]/g, '');
    if (!cedula) throw new BadRequestException('Escribe la cédula');
    const { meta, data } = await this.backups.read(id);
    if (!meta.campaigns.some((c) => c.id === campaignId)) return { found: false, inCampaign: false };
    const quoted = `"${cedula}"`;
    let person: Row | null = null;
    const roles: string[] = [];
    let current: TableName | null = null;
    for await (const line of readBackup(data)) {
      if (line.kind === 'table') {
        const t = line.table;
        current = t.section === campaignId && (TABLES as readonly string[]).includes(t.name) ? (t.name as TableName) : null;
      } else if (line.kind === 'row' && current && line.json.includes(quoted)) {
        const row = JSON.parse(line.json) as Row;
        if (str(row[KEY[current]]) !== cedula) continue;
        if (current === 'persons') person = row;
        else if (current !== 'groups') roles.push(current);
      }
    }
    return { found: !!person, inCampaign: true, name: person ? `${str(person.firstName)} ${str(person.lastName)}`.trim() : null, roles };
  }

  // Ver antes de guardar: con una sola cédula, la comparación campo por campo
  async preview(id: string, campaignInput: unknown, cedulasInput: unknown, choiceInput: unknown) {
    const choice = cleanChoice(choiceInput);
    const l = await this.load(id, campaignInput, cedulasInput, choice.below);
    const ops = buildOps(l.restoreSet, new Set(l.requested), l.backup, l.now, choice, await this.tenancy.usernamesTakenElsewhere());
    const people = l.requested.length <= 1 ? l.requested.map((c) => personPlan(c, l.backup, l.now, l.parents)) : [];
    return {
      backup: l.label,
      found: l.requested.filter((c) => l.backup.persons.has(c)).length,
      requested: l.requested.length,
      people,
      totals: opsTotals(ops),
      skipped: ops.skipped,
      kept: ops.kept,
    };
  }

  async restore(id: string, campaignInput: unknown, cedulasInput: unknown, choiceInput: unknown, by: string) {
    const choice = cleanChoice(choiceInput);
    const campaignId = Number(campaignInput);
    const l = await this.load(id, campaignId, cedulasInput, choice.below);
    const ops = buildOps(l.restoreSet, new Set(l.requested), l.backup, l.now, choice, await this.tenancy.usernamesTakenElsewhere());
    if (ops.touched.length === 0) return { backup: l.label, totals: opsTotals(ops), skipped: ops.skipped, kept: ops.kept, photosMissing: 0 };

    // La foto que ya no está en Amazon, o que no es de esta campaña, no se devuelve (queda «sin foto»)
    const photosMissing = await this.dropMissingPhotos(ops, campaignId);

    // Copia de cómo está hoy la campaña, por si se restauró lo que no era
    await this.backups.beforeAction(campaignId, `Restaurar personas del respaldo del ${l.label}`, by);

    const schema = schemaFor(campaignId);
    const qr = this.main.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      await this.insertRows(qr, schema, 'persons', ops.insertPersons);
      for (const u of ops.updatePersons) {
        const cols = Object.keys(u.patch);
        await qr.query(
          `UPDATE ${ident(schema)}.persons SET ${cols.map((c, i) => `${ident(c)} = $${i + 2}`).join(', ')} WHERE cedula = $1`,
          [u.cedula, ...cols.map((c) => u.patch[c])],
        );
      }
      await this.insertRows(qr, schema, 'groups', ops.insertGroups);
      await this.insertRows(qr, schema, 'coordinators', ops.insertCoordinators);
      for (const m of ops.moveCoordinators)
        await qr.query(`UPDATE ${ident(schema)}.coordinators SET "groupCode" = $2 WHERE "personCedula" = $1`, [m.cedula, m.groupCode]);
      await this.insertRows(qr, schema, 'leaders', ops.insertLeaders);
      for (const m of ops.moveLeaders)
        await qr.query(`UPDATE ${ident(schema)}.leaders SET "coordinatorCedula" = $2 WHERE "personCedula" = $1`, [m.cedula, m.coordinatorCedula]);
      await this.insertRows(qr, schema, 'affiliates', ops.insertAffiliates);
      for (const m of ops.moveAffiliates)
        await qr.query(`UPDATE ${ident(schema)}.affiliates SET "leaderCedula" = $2 WHERE "personCedula" = $1`, [m.cedula, m.leaderCedula]);
      // Si hoy está sin censo (punto 67), los que vuelven quedan sin puesto ni mesa
      if (ops.insertAffiliates.length > 0) await clearCrossIfCensusOff(qr, ident(schema), campaignId);
      // La cuenta, sin su número de antes (ese número ya puede ser de otra)
      await this.insertRows(qr, schema, 'users', ops.insertUsers, ['id']);
      // La cuenta vuelve suspendida y con sus sesiones cerradas: si debe seguir, el Admin la reactiva en Credenciales.
      // Igual que al restaurar toda la campaña (por validar n.º 4 de la fase 4; ver restore-access.ts). Hoy casi nunca
      // vuelve una: su usuario sigue apartado para la campaña (hallazgo n.º 8) y se salta con «ya lo tiene otra cuenta».
      // Un Admin que vuelve también queda suspendido si la campaña tiene otro Admin activo: un respaldo alterado no mete
      // un Admin nuevo que entre (hallazgo n.º 72)
      const back = ops.insertUsers.map((u) => u.username).filter((name): name is string => typeof name === 'string' && name !== '');
      for (const part of inParts(back))
        await qr.query(
          `UPDATE ${ident(schema)}.users SET "suspendedAt" = COALESCE("suspendedAt", now()), "sessionVersion" = COALESCE("sessionVersion", 0) + 1
            WHERE username = ANY($1)
              AND (role <> 'admin' OR EXISTS (
                SELECT 1 FROM ${ident(schema)}.users a WHERE a.role = 'admin' AND a."suspendedAt" IS NULL AND NOT (a.username = ANY($2))))`,
          [part, back],
        );
      // En la ficha queda anotado de dónde volvió. Quién: «Soporte de EVE», sin el usuario del Super Admin (la campaña
      // lo ve en la ficha; hallazgo n.º 37). El Super Admin lo ve con su usuario en Movimientos.
      for (const part of inParts(ops.touched))
        await qr.query(
          `UPDATE ${ident(schema)}.persons SET "restoredAt" = now(), "restoredFrom" = $2, "restoredBy" = $3 WHERE cedula = ANY($1)`,
          [part, l.label, SUPPORT_NAME],
        );
      await qr.commitTransaction();
    } catch (err) {
      await qr.rollbackTransaction().catch(() => undefined);
      throw err;
    } finally {
      await qr.release();
    }
    const totals = opsTotals(ops);
    await this.movements?.record(campaignId, {
      kind: 'restauracion',
      title: `Restauró personas del respaldo del ${l.label}`,
      actor: { name: by || 'Super Admin', role: 'superadmin' },
      counts: {
        affiliatesIn: totals.affiliatesAdded,
        leadersIn: totals.leadersAdded,
        coordinatorsIn: totals.coordinatorsAdded,
        moved: totals.affiliatesMoved + totals.leadersMoved + totals.coordinatorsMoved,
        credentials: totals.accountsAdded,
      },
    });
    return { backup: l.label, totals, skipped: ops.skipped, kept: ops.kept, photosMissing };
  }

  // ---------------- Leer el respaldo y la base ----------------

  private async load(id: string, campaignInput: unknown, cedulasInput: unknown, below: boolean): Promise<Loaded> {
    const campaignId = Number(campaignInput);
    const cedulas = cleanCedulas(cedulasInput, MAX_CEDULAS);
    if ('error' in cedulas) throw new BadRequestException(cedulas.error);
    await this.tenancy.refreshCampaigns();
    if (!Number.isInteger(campaignId) || !this.tenancy.findCampaign(campaignId)) throw new BadRequestException('Escoge una campaña que exista hoy');
    const { meta, data } = await this.backups.read(id);
    if (!meta.campaigns.some((c) => c.id === campaignId)) throw new NotFoundException('Esa campaña no está en ese respaldo');

    // 1.ª vuelta: quién es de quién (solo cédulas: liviano)
    const parents: Parents = { coordinatorOf: new Map(), leaderOf: new Map() };
    await this.eachRow(data, campaignId, ['leaders', 'affiliates'], (table, row) => {
      if (table === 'leaders') parents.coordinatorOf.set(str(row.personCedula), str(row.coordinatorCedula));
      else parents.leaderOf.set(str(row.personCedula), str(row.leaderCedula));
    });
    const restoreSet = withBelow(cedulas, parents, below);

    // Para los nombres en pantalla: el líder o el coordinador de cada uno
    const named = new Set(restoreSet);
    for (const c of restoreSet) {
      const leader = parents.leaderOf.get(c);
      if (leader) named.add(leader);
      const coordinator = parents.coordinatorOf.get(c);
      if (coordinator) named.add(coordinator);
    }

    // 2.ª vuelta: las filas que hacen falta
    const backup = emptySnapshot();
    await this.eachRow(data, campaignId, TABLES, (table, row) => {
      const key = str(row[KEY[table]]);
      const keep = table === 'groups' || (table === 'persons' ? named.has(key) : restoreSet.has(key));
      if (keep) backup[MAP[table]].set(key, row);
    });

    const now = await this.current(campaignId, named, new Set([...backup.coordinators.values()].map((r) => str(r.groupCode))));
    return { backup, now, parents, requested: cedulas, restoreSet, label: bogotaLabel(meta.createdAt) };
  }

  private async eachRow(data: Buffer, campaignId: number, tables: readonly TableName[], fn: (table: TableName, row: Row) => void) {
    let current: TableName | null = null;
    for await (const line of readBackup(data)) {
      if (line.kind === 'table') {
        const t = line.table;
        current = t.section === campaignId && (tables as readonly string[]).includes(t.name) ? (t.name as TableName) : null;
      } else if (line.kind === 'row' && current) fn(current, JSON.parse(line.json) as Row);
    }
  }

  // Lo de hoy de esas cédulas (tal cual lo entrega Postgres, como en el respaldo)
  private async current(campaignId: number, cedulas: Set<string>, groupCodes: Set<string>): Promise<Snapshot> {
    const schema = ident(schemaFor(campaignId));
    const now = emptySnapshot();
    const list = [...cedulas];
    for (const part of inParts(list)) {
      for (const table of ['persons', 'coordinators', 'leaders', 'affiliates', 'users'] as const) {
        const rows: Array<{ j: Row }> = await this.main.query(`SELECT row_to_json(t) AS j FROM ${schema}.${ident(table)} t WHERE t.${ident(KEY[table])} = ANY($1)`, [part]);
        for (const r of rows) now[MAP[table]].set(str(r.j[KEY[table]]), r.j);
      }
    }
    const groups: Array<{ j: Row }> = await this.main.query(`SELECT row_to_json(t) AS j FROM ${schema}.groups t WHERE t.code = ANY($1)`, [[...groupCodes]]);
    for (const r of groups) now.groups.set(str(r.j.code), r.j);
    // Los líderes y coordinadores de hoy de esos (para el nombre de con quién está hoy)
    const parentsNow = new Set<string>();
    for (const r of now.affiliates.values()) if (r.leaderCedula) parentsNow.add(str(r.leaderCedula));
    for (const r of now.leaders.values()) if (r.coordinatorCedula) parentsNow.add(str(r.coordinatorCedula));
    const missing = [...parentsNow].filter((c) => !now.persons.has(c));
    for (const part of inParts(missing)) {
      const rows: Array<{ j: Row }> = await this.main.query(`SELECT row_to_json(t) AS j FROM ${schema}.persons t WHERE t.cedula = ANY($1)`, [part]);
      for (const r of rows) now.persons.set(str(r.j.cedula), r.j);
    }
    return now;
  }

  // ---------------- Guardar ----------------

  // Columnas de hoy de una tabla: un respaldo viejo puede tener menos o más
  private async columnsOf(qr: QueryRunner, schema: string, table: string): Promise<Set<string>> {
    const rows: Array<{ c: string }> = await qr.query(
      `SELECT column_name AS c FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND is_generated = 'NEVER'`,
      [schema, table],
    );
    return new Set(rows.map((r) => r.c));
  }

  private async insertRows(qr: QueryRunner, schema: string, table: string, rows: Row[], without: string[] = []) {
    if (rows.length === 0) return;
    const now = await this.columnsOf(qr, schema, table);
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => now.has(c) && !without.includes(c));
    const list = cols.map(ident).join(', ');
    const target = `${ident(schema)}.${ident(table)}`;
    for (const part of inParts(rows, ROWS_PER_INSERT)) {
      await qr.query(`INSERT INTO ${target} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${target}, $1::json)`, [
        JSON.stringify(part.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])))),
      ]);
    }
  }

  // Si la foto ya no está en Amazon, la persona o el afiliado vuelve sin ella. Tampoco vuelve la que no es de esta
  // campaña (c<otra>/…): un respaldo alterado podría traerla (hallazgo n.º 4, ver foreign-photos.ts).
  private async dropMissingPhotos(ops: RestoreOps, campaignId: number): Promise<number> {
    const own = (key: unknown): key is string => isS3Key(key as string) && (key as string).startsWith(campaignPhotoPrefix(campaignId));
    const keys = new Set<string>();
    for (const r of ops.insertPersons) if (own(r.photoPath)) keys.add(r.photoPath);
    for (const u of ops.updatePersons) if (own(u.patch.photoPath)) keys.add(u.patch.photoPath);
    for (const r of ops.insertAffiliates) if (own(r.photoPath)) keys.add(r.photoPath);
    let found: Set<string> | null = new Set();
    if (keys.size > 0) {
      try {
        found = await existingPhotoKeys([...keys]);
      } catch {
        found = null; // Si Amazon no responde, las de esta campaña se dejan como estaban (si está, se sigue viendo)
      }
    }
    const gone = (key: unknown) => !!key && (found ? !found.has(key as string) : !own(key));
    let missing = 0;
    const clearPerson = (r: Row) => {
      for (const col of PERSON_PHOTO_COLUMNS) if (col in r) r[col] = null;
    };
    for (const r of [...ops.insertPersons, ...ops.updatePersons.map((u) => u.patch)]) {
      if (gone(r.photoPath)) {
        clearPerson(r);
        missing++;
      }
    }
    for (const r of ops.insertAffiliates) {
      if (gone(r.photoPath)) {
        Object.assign(r, { photoPath: null, photoStatus: 'pending', uploadedAt: null, reviewedAt: null, reviewedByCedula: null });
        missing++;
      }
    }
    return missing;
  }
}
