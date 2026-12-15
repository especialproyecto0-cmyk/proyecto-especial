import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { createGzip } from 'node:zlib';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { MovementsService } from '../movements/movements.service.js';
import { schemaFor } from '../tenancy/entities.js';
import {
  dropMovedPushSubscriptions,
  putBackAccessOfToday,
  saveAccessOfToday,
} from './restore-access.js';
import { keepCampaignNumbersAhead } from '../tenancy/campaign-numbers.js';
import { RANDOM_CODE_SQL } from '../tenancy/tenancy.bootstrap.js';
import { dropForeignPhotos } from './foreign-photos.js';
import { PLATFORM_OWNER } from '../tenancy/username-owners.js';
import { Campaign } from '../tenancy/campaign.entity.js';
import { deleteCampaignPhotos } from '../shared/campaign-photos.js';
import { createS3Client, s3Settings } from '../storage/s3-settings.js';
import { clearLegacyPhotoPaths } from '../storage/legacy-photo-paths.js';
import { clearCrossIfCensusOff } from '../census/census-switch.js';
import {
  BACKUP_FORMAT,
  BACKUP_ID_PATTERN,
  BACKUP_VERSION,
  BackupCampaignInfo,
  BackupFormatError,
  BackupHeader,
  BackupKind,
  BackupMeta,
  BackupSummary,
  GLOBAL_BACKUP_TABLES,
  backupExpiry,
  TableHeader,
  backupsToPrune,
  photosGoneWith,
  controlLine,
  errorText,
  inspectBackup,
  metaFromHeader,
  newBackupId,
  backupScopeSlug,
  isUploadedBackupId,
  backupIdTime,
  nightlyDue,
  orderByDependencies,
  readBackup,
  isCampaignNumber,
  WRONG_CAMPAIGN_NUMBER, rowPieces } from './backup-format.js';
import {
  BackupStore,
  S3BackupStore,
  LocalBackupStore,
} from './backup-store.js';
import { BackupDownload } from './backup-download.entity.js';
import { Turns, TurnsBusy } from '../shared/turns.js';

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const FETCH_SIZE = 10_000;
const INSERT_BATCH = 1000;
const HOUR = 3_600_000;
// Varios borrados seguidos de la misma campaña (ej. tres líderes en un
// minuto): basta el respaldo de antes del primero, que ya los tiene a todos.
const BEFORE_THROTTLE_MS = 2 * 60_000;
// Hallazgo n.º 71: el freno de arriba se anotaba al terminar el respaldo; varios borrados pedidos a la vez armaban
// cada uno su respaldo completo al mismo tiempo (conexiones y memoria para todas las campañas). Ahora los de una misma
// campaña esperan el que ya se está armando (sirve para todos: es de antes de cualquiera de ellos), y en todo el
// servidor se arman como mucho BEFORE_AT_ONCE a la vez (los demás esperan su turno, en orden por campaña).
const BEFORE_AT_ONCE = 2;
const BEFORE_TURNS = new Turns(BEFORE_AT_ONCE, { waiting: 50 });
// Los respaldos que sube el Super Admin desde su computador quedan unas horas
// (para revisarlos y restaurarlos), aparte de los demás (ver uploads()).
const UPLOAD_TTL_MS = 6 * HOUR;
const NIGHTLY_LOCK = 724_362;
const RESTORE_LOCK = 724_363;
// Lo más que espera una restauración (ver load) y qué responde si se pasa
const RESTORE_WAIT = '60s';
const LOCK_TIMEOUT_CODE = '55P03';
export const RESTORE_BUSY =
  'No se pudo restaurar ahora: hay otra restauración en curso o la campaña está en uso (por ejemplo, una descarga que no ha terminado). Intenta de nuevo en unos minutos.';

export interface CreateBackupOptions {
  kind: BackupKind;
  reason?: string | null;
  by?: string | null;
  campaignIds?: number[]; // sin esto: todas las campañas + lo compartido
  deletedCampaignId?: number;
}

export interface RestoreOptions {
  campaignIds: number[];
  includeShared: boolean;
  by: string | null;
}

type ListedBackup = BackupMeta & {
  uploaded?: boolean;
  // Hasta cuándo queda (null: no se borra solo, ver lastWithData)
  expiresAt: string | null;
  // El último de cada noche con afiliados: no se borra solo
  lastWithData: boolean;
  // El de antes de eliminar una campaña que sigue eliminada: la única forma
  // de traerla de vuelta
  onlyCopy: boolean;
  // La última vez que alguien lo bajó al computador
  downloadedAt: string | null;
};
// La copia más nueva de todas las campañas que se bajó al computador
type LastCopy = {
  backupId: string;
  backupCreatedAt: string;
  by: string | null;
  at: string;
};
type NightlyStatus = { lastAttemptAt: string | null; lastError: string | null };

// Respaldos de toda la base (menos el censo nacional, que se vuelve a
// importar del archivo oficial): hacerlos, guardarlos fuera de Railway,
// listarlos, y restaurar todo o una campaña. Ver backup-format.ts.
@Injectable()
export class BackupsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger('Respaldos');
  private storeInstance: BackupStore | null = null;
  private uploadsInstance: BackupStore | null = null;
  private readonly lastBefore = new Map<number, number>();
  private readonly beforeRunning = new Map<number, Promise<void>>();
  private timers: NodeJS.Timeout[] = [];
  private ticking = false;
  private pruning: Promise<void> | null = null;
  private nightly: NightlyStatus = { lastAttemptAt: null, lastError: null };

  constructor(
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    // «Movimientos»: cada campaña restaurada lo anota, con cuántos quedaron (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  // Amazon S3 en Railway (bucket de respaldos); una carpeta si
  // BACKUP_STORE=local (pruebas).
  async store(): Promise<BackupStore> {
    if (!this.storeInstance) {
      if (process.env.BACKUP_STORE === 'local') {
        this.storeInstance = new LocalBackupStore(
          process.env.BACKUP_DIR ?? join(tmpdir(), 'eve-respaldos'),
        );
      } else {
        const settings = s3Settings();
        if (settings.missing.length > 0)
          throw new Error(
            `Los respaldos van en Amazon y faltan variables en Railway: ${settings.missing.join(', ')}`,
          );
        this.storeInstance = new S3BackupStore(
          createS3Client(settings),
          settings.backupsBucket,
        );
      }
    }
    return this.storeInstance;
  }

  // Los que sube el Super Admin desde su computador: en el mismo almacén que
  // los demás (en Amazon, aparte en subidos/), no en el disco de un servidor
  // — con varios servidores, el que recibe el archivo puede no ser el que
  // después lo revisa o lo restaura.
  private async uploads(): Promise<BackupStore> {
    this.uploadsInstance ??= (await this.store()).child('subidos');
    return this.uploadsInstance;
  }

  // ---- Hacer un respaldo ----

  async create(opts: CreateBackupOptions): Promise<BackupMeta> {
    const { header, data } = await this.dump(opts);
    const store = await this.store();
    const meta = await store.save(metaFromHeader(header, data.length, 1), data);
    this.logger.log(
      `Respaldo guardado: ${meta.id} (${(meta.bytes / 1e6).toFixed(1)} MB, ${meta.campaigns.length} campaña(s))`,
    );
    void this.prune();
    return meta;
  }

  // El respaldo de una campaña justo antes de una acción que borra datos.
  // Si no se puede guardar, la acción no se hace (mejor no borrar sin copia).
  async beforeAction(
    campaignId: number,
    reason: string,
    by: string | null,
  ): Promise<void> {
    const last = this.lastBefore.get(campaignId) ?? 0;
    if (Date.now() - last < BEFORE_THROTTLE_MS) return;
    // Otro borrado de esta campaña ya está armando su respaldo: ese sirve para este también
    const running = this.beforeRunning.get(campaignId);
    if (running) return running;
    const work = this.saveBefore(campaignId, reason, by);
    this.beforeRunning.set(campaignId, work);
    try {
      await work;
    } finally {
      if (this.beforeRunning.get(campaignId) === work)
        this.beforeRunning.delete(campaignId);
    }
  }

  private async saveBefore(
    campaignId: number,
    reason: string,
    by: string | null,
  ): Promise<void> {
    try {
      await BEFORE_TURNS.run(
        () =>
          this.create({
            kind: 'before',
            reason,
            by,
            campaignIds: [campaignId],
          }),
        { owner: String(campaignId) },
      );
      this.lastBefore.set(campaignId, Date.now());
    } catch (err) {
      if (err instanceof TurnsBusy)
        throw new ServiceUnavailableException(
          'Hay muchos respaldos armándose en este momento, así que no se borró nada. Intenta de nuevo en unos minutos.',
        );
      this.logger.error(
        `No se pudo guardar el respaldo antes de "${reason}": ${errorText(err)}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo guardar el respaldo de seguridad antes de hacer esto, así que no se borró nada. Intenta de nuevo en unos minutos.',
      );
    }
  }

  // Foto de la base en un solo instante (REPEATABLE READ): aunque alguien
  // esté registrando afiliados mientras tanto, el respaldo queda coherente.
  private async dump(
    opts: CreateBackupOptions,
  ): Promise<{ header: BackupHeader; data: Buffer }> {
    await this.tenancy.refreshCampaigns();
    const all = opts.campaignIds === undefined;
    const campaigns = all
      ? this.tenancy.listCampaigns()
      : opts.campaignIds!.map((id) => this.campaignOrFail(id));

    const gzip = createGzip({ level: 6 });
    const chunks: Buffer[] = [];
    gzip.on('data', (c: Buffer) => chunks.push(c));
    const finished = once(gzip, 'end');
    const write = async (text: string) => {
      if (!gzip.write(text)) await once(gzip, 'drain');
    };

    const qr = this.main.createQueryRunner();
    await qr.connect();
    let header: BackupHeader;
    try {
      await qr.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      header = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        id: newBackupId(opts.kind, backupScopeSlug(all ? 'all' : campaigns.map((c) => c.name))),
        createdAt: new Date().toISOString(),
        kind: opts.kind,
        reason: opts.reason ?? null,
        by: opts.by ?? null,
        scope: all ? 'all' : 'campaigns',
        campaigns: await this.campaignInfos(qr, campaigns),
        ...(opts.deletedCampaignId
          ? { deletedCampaignId: opts.deletedCampaignId }
          : {}),
      };
      await write(controlLine({ header }));

      let tables = 0;
      let rows = 0;
      const sections: Array<{
        section: 'global' | number;
        schema: string;
        only?: string[];
      }> = [
        // Los puestos van siempre (los afiliados apuntan a ellos); los
        // registros a mano del censo, solo en el respaldo completo.
        {
          section: 'global',
          schema: 'public',
          only: all ? GLOBAL_BACKUP_TABLES : ['voting_places'],
        },
        ...campaigns.map((c) => ({ section: c.id, schema: schemaFor(c.id) })),
      ];
      // Pocas idas y vueltas a la base (cada una pesa con la red de por
      // medio): los conteos de todas las tablas en una sola consulta, las
      // tablas chicas de una vez y las grandes por tandas con un cursor.
      // Todo sale de la misma foto de la base, así que cada tabla trae
      // exactamente las filas que dice su conteo.
      let cursors = 0;
      for (const s of sections) {
        const list = await this.tablesOf(qr, s.schema, s.only);
        const counts = await this.rowCounts(
          qr,
          s.schema,
          list.map((t) => t.name),
        );
        for (const t of list) {
          const n = counts.get(t.name) ?? 0;
          const table: TableHeader = {
            section: s.section,
            name: t.name,
            columns: t.columns,
            rows: n,
          };
          await write(controlLine({ table }));
          const select = `SELECT row_to_json(x)::text AS j FROM ${ident(s.schema)}.${ident(t.name)} x`;
          // De a pedazos (ver rowPieces): juntar la tanda entera en un solo texto fallaba con filas enormes (n.º 165)
          const writeBatch = async (batch: Array<{ j: string }>) => {
            for (const piece of rowPieces(batch.map((r) => r.j))) await write(piece);
          };
          if (n <= FETCH_SIZE) {
            await writeBatch(await qr.query(select));
          } else {
            // Se cierra solo al terminar la transacción
            const cursor = `eve_backup_${++cursors}`;
            await qr.query(`DECLARE ${cursor} NO SCROLL CURSOR FOR ${select}`);
            for (let fetched = 0; fetched < n;) {
              const batch: Array<{ j: string }> = await qr.query(
                `FETCH ${FETCH_SIZE} FROM ${cursor}`,
              );
              await writeBatch(batch);
              fetched += batch.length;
              if (batch.length < FETCH_SIZE) break;
            }
          }
          tables++;
          rows += n;
        }
      }
      await write(controlLine({ end: { tables, rows } }));
      await qr.query('COMMIT');
    } catch (err) {
      await qr.query('ROLLBACK').catch(() => undefined);
      gzip.destroy();
      throw err;
    } finally {
      await qr.release();
    }
    gzip.end();
    await finished;
    return { header, data: Buffer.concat(chunks) };
  }

  private campaignOrFail(id: number): Campaign {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    return campaign;
  }

  private async campaignInfos(
    q: QueryRunner | DataSource,
    campaigns: Campaign[],
  ): Promise<BackupCampaignInfo[]> {
    const ids = campaigns.map((c) => c.id);
    const counts = await this.countsOf(q, ids);
    // La fecha tal cual la tiene Postgres (con microsegundos): al restaurar queda idéntica.
    const created: Array<{ id: number; at: string }> = ids.length
      ? await q.query(
          `SELECT id, row_to_json(c)->>'createdAt' AS at FROM public.campaigns c WHERE id = ANY($1)`,
          [ids],
        )
      : [];
    const createdAt = new Map(created.map((r) => [Number(r.id), r.at]));
    return campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      active: c.active,
      securityCode: c.securityCode,
      censusEnabled: c.censusEnabled !== false,
      createdAt: createdAt.get(c.id) ?? new Date(c.createdAt).toISOString(),
      counts: counts.get(c.id) ?? {
        coordinators: 0,
        leaders: 0,
        affiliates: 0,
        users: 0,
      },
    }));
  }

  private async countsOf(q: QueryRunner | DataSource, ids: number[]) {
    const out = new Map<number, BackupCampaignInfo['counts']>();
    if (ids.length === 0) return out;
    const sql = ids
      .map((id) => {
        const s = ident(schemaFor(id));
        return `SELECT ${id} AS id, (SELECT count(*)::int FROM ${s}.coordinators) AS coordinators,
                  (SELECT count(*)::int FROM ${s}.leaders) AS leaders,
                  (SELECT count(*)::int FROM ${s}.affiliates) AS affiliates,
                  (SELECT count(*)::int FROM ${s}.users) AS users`;
      })
      .join(' UNION ALL ');
    const rows: Array<{ id: number } & BackupCampaignInfo['counts']> =
      await q.query(sql);
    for (const r of rows)
      out.set(Number(r.id), {
        coordinators: r.coordinators,
        leaders: r.leaders,
        affiliates: r.affiliates,
        users: r.users,
      });
    return out;
  }

  // Cuántas filas tiene cada tabla del schema, en una sola consulta.
  private async rowCounts(
    q: QueryRunner,
    schema: string,
    tables: string[],
  ): Promise<Map<string, number>> {
    if (tables.length === 0) return new Map();
    const rows: Array<{ t: string; n: number }> = await q.query(
      tables
        .map(
          (t, i) =>
            `SELECT $${i + 1}::text AS t, count(*)::int AS n FROM ${ident(schema)}.${ident(t)}`,
        )
        .join(' UNION ALL '),
      tables,
    );
    return new Map(rows.map((r) => [r.t, r.n]));
  }

  // Las tablas de un schema con sus columnas, en orden de dependencias.
  private async tablesOf(
    q: QueryRunner,
    schema: string,
    only?: string[],
  ): Promise<Array<{ name: string; columns: string[] }>> {
    const rows: Array<{ t: string; cols: string[] }> = await q.query(
      `SELECT c.table_name AS t, array_agg(c.column_name::text ORDER BY c.ordinal_position) AS cols
         FROM information_schema.columns c
         JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
        WHERE c.table_schema = $1 AND c.is_generated = 'NEVER'
        GROUP BY c.table_name`,
      [schema],
    );
    const fks: Array<{ table: string; on: string }> = await q.query(
      `SELECT cl.relname AS "table", rf.relname AS "on"
         FROM pg_constraint co
         JOIN pg_class cl ON cl.oid = co.conrelid JOIN pg_namespace n ON n.oid = cl.relnamespace
         JOIN pg_class rf ON rf.oid = co.confrelid JOIN pg_namespace rn ON rn.oid = rf.relnamespace
        WHERE co.contype = 'f' AND n.nspname = $1 AND rn.nspname = $1`,
      [schema],
    );
    const byName = new Map(rows.map((r) => [r.t, r.cols]));
    const names = only
      ? only.filter((t) => byName.has(t))
      : [...byName.keys()].sort();
    return orderByDependencies(names, fks).map((name) => ({
      name,
      columns: byName.get(name)!,
    }));
  }

  // ---- Listar, leer, subir ----

  async list(): Promise<{
    store: string;
    backups: ListedBackup[];
    nightly: NightlyStatus;
    lastAuto: BackupMeta | null;
    lastCopy: LastCopy | null;
    // Las campañas de hoy: en la pantalla, el filtro separa las que ya no
    // existen (solo quedan en respaldos) y «Restaurar personas» ofrece solo estas
    campaigns: Array<{ id: number; name: string }>;
  }> {
    const store = await this.store();
    const [stored, uploaded, downloads] = await Promise.all([
      store.list(),
      (await this.uploads()).list(),
      this.downloads(),
    ]);
    const live = await this.tenancy.refreshCampaigns();
    const expiry = backupExpiry(stored);
    const listed = (b: BackupMeta, isUpload: boolean): ListedBackup => ({
      ...b,
      ...(isUpload ? { uploaded: true } : {}),
      expiresAt: isUpload
        ? new Date((backupIdTime(b.id) ?? 0) + UPLOAD_TTL_MS).toISOString()
        : (expiry.get(b.id)?.expiresAt ?? null),
      lastWithData: !isUpload && (expiry.get(b.id)?.lastWithData ?? false),
      onlyCopy:
        !isUpload &&
        !!b.deletedCampaignId &&
        !this.tenancy.findCampaign(b.deletedCampaignId),
      downloadedAt: downloads.byBackup.get(b.id) ?? null,
    });
    const backups: ListedBackup[] = [
      ...stored.map((b) => listed(b, false)),
      ...uploaded.map((b) => listed(b, true)),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const lastAuto =
      stored
        .filter((b) => b.kind === 'auto')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    return {
      store: store.name,
      backups,
      nightly: this.nightly,
      lastAuto,
      lastCopy: downloads.lastCopy,
      campaigns: live.map((c) => ({ id: c.id, name: c.name })),
    };
  }

  // Bajar un respaldo al computador queda anotado (ver BackupDownload). Si
  // no se puede anotar, la descarga sigue igual.
  async recordDownload(meta: BackupMeta, by: string | null): Promise<void> {
    try {
      await this.main.getRepository(BackupDownload).insert({
        backupId: meta.id,
        backupCreatedAt: new Date(meta.createdAt),
        scope: meta.scope,
        by,
      });
    } catch (err) {
      this.logger.warn(
        `No se pudo anotar la descarga de ${meta.id}: ${errorText(err)}`,
      );
    }
  }

  private async downloads(): Promise<{
    byBackup: Map<string, string>;
    lastCopy: LastCopy | null;
  }> {
    const repo = this.main.getRepository(BackupDownload);
    try {
      const [rows, last] = await Promise.all([
        repo
          .createQueryBuilder('d')
          .select('d.backupId', 'backupId')
          .addSelect('max(d.at)', 'at')
          .groupBy('d.backupId')
          .getRawMany<{ backupId: string; at: Date }>(),
        repo.findOne({
          where: { scope: 'all' },
          order: { backupCreatedAt: 'DESC', at: 'DESC' },
        }),
      ]);
      return {
        byBackup: new Map(
          rows.map((r) => [r.backupId, new Date(r.at).toISOString()]),
        ),
        lastCopy: last
          ? {
              backupId: last.backupId,
              backupCreatedAt: last.backupCreatedAt.toISOString(),
              by: last.by,
              at: last.at.toISOString(),
            }
          : null,
      };
    } catch (err) {
      this.logger.warn(`No se pudieron leer las descargas: ${errorText(err)}`);
      return { byBackup: new Map(), lastCopy: null };
    }
  }

  private async find(
    id: string,
  ): Promise<{ meta: BackupMeta; store: BackupStore }> {
    if (!BACKUP_ID_PATTERN.test(id))
      throw new NotFoundException('Ese respaldo no existe');
    const store = isUploadedBackupId(id)
      ? await this.uploads()
      : await this.store();
    const meta = (await store.list()).find((b) => b.id === id);
    if (!meta)
      throw new NotFoundException('Ese respaldo no existe (o ya venció)');
    return { meta, store };
  }

  async read(id: string): Promise<{ meta: BackupMeta; data: Buffer }> {
    const { meta, store } = await this.find(id);
    return { meta, data: await store.read(meta) };
  }

  // Borrar un respaldo a mano (ej. los de prueba). Si era el de antes de
  // eliminar una campaña que no se restauró, era la última forma de traerla
  // de vuelta: sus fotos se borran también, como cuando vence (ver prune).
  async remove(id: string, by: string | null) {
    const { meta, store } = await this.find(id);
    await store.remove(meta);
    this.logger.log(`Respaldo borrado a mano: ${meta.id} (por ${by ?? '?'})`);
    // Las fotos, solo si ya no queda ningún respaldo guardado con esa campaña
    // (una copia subida no es la última; hallazgo n.º 44)
    const gone = photosGoneWith(meta, await (await this.store()).list());
    if (gone && !this.tenancy.findCampaign(gone)) {
      await deleteCampaignPhotos(gone);
    }
    return { id: meta.id, deleted: true };
  }

  // Qué trae el respaldo y cómo están hoy esas campañas (para comparar antes de restaurar).
  async inspect(id: string) {
    const { meta, data } = await this.read(id);
    const summary = await this.summarize(data);
    return { meta, ...(await this.describe(summary)) };
  }

  async upload(file: { buffer: Buffer; originalname?: string } | undefined) {
    if (!file?.buffer?.length)
      throw new BadRequestException('Elige el archivo del respaldo (.gz)');
    const summary = await this.summarize(file.buffer);
    const { header } = summary;
    const id = newBackupId('subido', backupScopeSlug(header.scope === 'all' ? 'all' : header.campaigns.map((c) => c.name)));
    const meta = await (await this.uploads()).save(
      { ...metaFromHeader(summary.header, file.buffer.length, 1), id },
      file.buffer,
    );
    return {
      meta: { ...meta, uploaded: true },
      ...(await this.describe(summary)),
    };
  }

  private async summarize(data: Buffer): Promise<BackupSummary> {
    try {
      return await inspectBackup(data);
    } catch (err) {
      if (err instanceof BackupFormatError)
        throw new BadRequestException(err.message);
      throw err;
    }
  }

  private async describe(summary: BackupSummary) {
    await this.tenancy.refreshCampaigns();
    const existing = summary.header.campaigns
      .filter((c) => this.tenancy.findCampaign(c.id))
      .map((c) => c.id);
    const current = await this.countsOf(this.main, existing);
    const rowsBySection = new Map<string, number>();
    for (const t of summary.tables)
      rowsBySection.set(
        String(t.section),
        (rowsBySection.get(String(t.section)) ?? 0) + t.rows,
      );
    return {
      header: summary.header,
      rows: summary.rows,
      shared: summary.tables
        .filter((t) => t.section === 'global')
        .map((t) => ({ name: t.name, rows: t.rows })),
      campaigns: summary.header.campaigns.map((c) => {
        const now = this.tenancy.findCampaign(c.id);
        return {
          ...c,
          rows: rowsBySection.get(String(c.id)) ?? 0,
          current: now
            ? {
                name: now.name,
                active: now.active,
                counts: current.get(c.id) ?? null,
              }
            : null,
        };
      }),
    };
  }

  // ---- Restaurar ----

  // Deja las campañas elegidas exactamente como estaban en el respaldo (lo
  // de ahora se reemplaza), y si se pide, vuelve a poner lo compartido que
  // falte (puestos, registros a mano del censo). Antes, guarda un respaldo
  // de cómo están hoy esas campañas. Todo en una sola transacción: si algo
  // falla, no cambia nada.
  async restore(id: string, opts: RestoreOptions) {
    const { meta, data } = await this.read(id);
    const summary = await this.summarize(data);
    const inBackup = new Set(summary.header.campaigns.map((c) => c.id));
    const targets = [...new Set(opts.campaignIds.map(Number))];
    if (targets.some((t) => !Number.isInteger(t) || !inBackup.has(t)))
      throw new BadRequestException('Esa campaña no está en el respaldo');
    if (targets.length === 0 && !opts.includeShared)
      throw new BadRequestException('Elige qué restaurar');

    await this.tenancy.refreshCampaigns();
    await this.assertNoUsernameClash(data, targets);

    // Copia de seguridad de cómo están hoy (por si se restauró el respaldo equivocado).
    const existing = targets.filter((t) => this.tenancy.findCampaign(t));
    let safety: BackupMeta | null = null;
    if (existing.length > 0) {
      try {
        safety = await this.create({
          kind: 'before',
          reason: `Restaurar el respaldo del ${bogotaLabel(summary.header.createdAt)}`,
          by: opts.by,
          campaignIds: existing,
        });
      } catch (err) {
        throw new ServiceUnavailableException(
          `No se pudo guardar el respaldo de cómo están hoy esas campañas, así que no se restauró nada (${errorText(err)})`,
        );
      }
    }

    // Cuántos había antes en cada una (para «Movimientos»)
    const before = new Map<number, { affiliates: number; leaders: number; coordinators: number } | null>();
    for (const t of existing) before.set(t, (await this.movements?.liveCounts(t)) ?? null);

    const created = await this.recreateMissing(targets, summary);

    try {
      const result = await this.load(
        data,
        summary,
        targets,
        opts.includeShared,
        existing,
      );
      await this.tenancy.refreshCampaigns();
      // Un respaldo de antes del paso a Amazon trae rutas de Cloudinary: se
      // borran, igual que al arrancar (ver storage/legacy-photo-paths.ts).
      for (const t of targets)
        await this.tenancy.run(t, () =>
          clearLegacyPhotoPaths(this.tenancy.currentDataSource().manager),
        );
      this.logger.log(
        `Restaurado ${meta.id}: campañas ${targets.join(', ') || '—'}${opts.includeShared ? ' + compartido' : ''} (por ${opts.by ?? '?'})`,
      );
      for (const t of targets) {
        const after = await this.movements?.liveCounts(t);
        const b = before.get(t);
        await this.movements?.record(t, {
          kind: 'restauracion',
          title: `Se restauró el respaldo del ${bogotaLabel(summary.header.createdAt)}`,
          actor: { name: opts.by ?? 'Super Admin', role: 'superadmin' },
          counts: {
            affiliates: after?.affiliates ?? 0,
            leaders: after?.leaders ?? 0,
            coordinators: after?.coordinators ?? 0,
            affiliatesBefore: b?.affiliates ?? 0,
            leadersBefore: b?.leaders ?? 0,
            coordinatorsBefore: b?.coordinators ?? 0,
          },
          detail: created.includes(t) ? 'La campaña se volvió a crear' : null,
        });
      }
      return { ...result, created, safetyBackupId: safety?.id ?? null };
    } catch (err) {
      for (const t of created)
        await this.tenancy.deleteCampaign(t).catch(() => undefined);
      await this.tenancy.refreshCampaigns();
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        `No se pudo restaurar; no se cambió nada (${errorText(err)})`,
      );
    }
  }

  // Las campañas que ya no existen (ej. una eliminada) se vuelven a crear con su mismo número, vacías, y luego se
  // llenan. Si algo falla a mitad, no queda ninguna a medias en la lista: antes, con un número raro en el archivo, la
  // fila se quedaba y el Super Admin ya no veía sus campañas (por validar n.º 5 de la fase 4).
  private async recreateMissing(targets: number[], summary: BackupSummary): Promise<number[]> {
    const created: number[] = [];
    try {
      for (const t of targets.filter((t) => !this.tenancy.findCampaign(t))) {
        const info = summary.header.campaigns.find((c) => c.id === t)!;
        if (!isCampaignNumber(t)) throw new BadRequestException(WRONG_CAMPAIGN_NUMBER);
        await this.main.query(
          // Sin código propio en el respaldo: uno nuevo al azar, nunca el de antes (hallazgo n.º 74)
          `INSERT INTO public.campaigns (id, name, type, active, "securityCode", "createdAt", "censusEnabled")
           VALUES ($1, $2, $3, $4, COALESCE(NULLIF(btrim($5::text), ''), ${RANDOM_CODE_SQL}), $6, $7)`,
          [
            info.id,
            info.name,
            info.type,
            info.active,
            info.securityCode,
            info.createdAt,
            // Si estaba sin censo (punto 67), vuelve sin censo; un respaldo de antes no lo dice: con censo
            info.censusEnabled !== false,
          ],
        );
        created.push(t);
        // El contador de campañas solo sube (hallazgo n.º 3: antes lo bajaba a la mayor que existía)
        await keepCampaignNumbersAhead(this.main);
        await this.main.query(
          `CREATE SCHEMA IF NOT EXISTS ${ident(schemaFor(t))}`,
        );
      }
      if (created.length > 0) {
        await this.tenancy.refreshCampaigns();
        for (const t of created) {
          await this.tenancy.dataSource(t); // crea sus tablas
          // Y su índice de búsqueda, antes de vaciarlas para cargar (si no, se bloquean entre sí)
          await this.tenancy.searchIndexSettled(t);
        }
      }
      return created;
    } catch (err) {
      await this.dropHalfCreated(created);
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(`No se pudo volver a crear la campaña; no se cambió nada (${errorText(err)})`);
    }
  }

  // Quita las campañas que se empezaron a crear al restaurar (su espacio, si alcanzó a tenerlo, y su fila)
  private async dropHalfCreated(ids: number[]) {
    for (const id of ids) {
      if (isCampaignNumber(id)) await this.tenancy.deleteCampaign(id).catch(() => undefined);
      await this.main.query('DELETE FROM public.campaigns WHERE id = $1', [id]).catch(() => undefined);
    }
    if (ids.length > 0) await this.tenancy.refreshCampaigns().catch(() => undefined);
  }

  private async load(
    data: Buffer,
    summary: BackupSummary,
    targets: number[],
    includeShared: boolean,
    // Las campañas que hoy existen: lo de entrar de sus cuentas y su código de seguridad se quedan como hoy
    keepAccessOf: number[] = [],
  ) {
    const targetSet = new Set<number>(targets);
    const keepAccess = new Set<number>(keepAccessOf.filter((t) => targetSet.has(t)));
    const qr = this.main.createQueryRunner();
    await qr.connect();
    const restored = new Map<number, { tables: number; rows: number; foreignPhotos: number }>();
    let sharedInserted = 0;
    const skipped: string[] = [];
    // Mientras se restaura, sus pedidos se responden enseguida que vuelvan en unos minutos: los de sus coordinadores
    // llenaban las conexiones que comparten todas las campañas (tanda A4, hallazgo n.º 177)
    this.tenancy.markRestoring(targets, true);
    try {
      await qr.query('BEGIN');
      // Lo más que espera a otra restauración o a lo que tenga tomadas sus tablas (una descarga abierta que nadie lee):
      // antes esperaba sin fin, y frenaba las demás restauraciones (n.º 170)
      await qr.query(`SET LOCAL lock_timeout = '${RESTORE_WAIT}'`);
      await qr.query('SELECT pg_advisory_xact_lock($1)', [RESTORE_LOCK]);

      // Columnas de hoy de cada tabla (un respaldo viejo puede tener menos o más).
      const columnsNow = new Map<string, Set<string>>();
      const schemas = ['public', ...targets.map(schemaFor)];
      const cols: Array<{ s: string; t: string; c: string }> = await qr.query(
        `SELECT c.table_schema AS s, c.table_name AS t, c.column_name AS c
           FROM information_schema.columns c
           JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
          WHERE c.table_schema = ANY($1) AND c.is_generated = 'NEVER'`,
        [schemas],
      );
      for (const r of cols) {
        const key = `${r.s}.${r.t}`;
        if (!columnsNow.has(key)) columnsNow.set(key, new Set());
        columnsNow.get(key)!.add(r.c);
      }

      // Lo de entrar de hoy, antes de vaciar (ver restore-access.ts)
      await saveAccessOfToday(qr, [...keepAccess]);

      // Vaciar las campañas que se restauran (todas sus tablas, a la vez).
      for (const t of targets) {
        const schema = schemaFor(t);
        const names = [...columnsNow.keys()]
          .filter((k) => k.startsWith(`${schema}.`))
          .map((k) => k.slice(schema.length + 1));
        if (names.length > 0)
          await qr.query(
            `TRUNCATE ${names.map((n) => `${ident(schema)}.${ident(n)}`).join(', ')} RESTART IDENTITY CASCADE`,
          );
        restored.set(t, { tables: 0, rows: 0, foreignPhotos: 0 });
      }

      // Cargar, en el orden del archivo (las tablas de las que dependen otras van primero).
      let current: {
        target: string;
        columns: string[];
        shared: boolean;
        section: TableHeader['section'];
      } | null = null;
      let pending: string[] = [];
      const flush = async () => {
        if (!current || pending.length === 0) return;
        const list = current.columns.map(ident).join(', ');
        const conflict = current.shared ? ' ON CONFLICT DO NOTHING' : '';
        const [{ n }] = await qr.query(
          `WITH ins AS (INSERT INTO ${current.target} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${current.target}, $1::json)${conflict} RETURNING 1)
           SELECT count(*)::int AS n FROM ins`,
          [`[${pending.join(',')}]`],
        );
        if (current.shared) sharedInserted += n;
        else {
          const stats = restored.get(current.section as number)!;
          stats.rows += n;
        }
        pending = [];
      };

      for await (const line of readBackup(data)) {
        if (line.kind === 'table') {
          await flush();
          current = null;
          const t = line.table;
          // De lo compartido, solo lo que va en un respaldo (puestos, registros a mano del censo y barrios):
          // un archivo alterado podría traer otras tablas de public (hallazgo n.º 4)
          const isShared =
            t.section === 'global' &&
            GLOBAL_BACKUP_TABLES.includes(t.name) &&
            (includeShared || t.name === 'voting_places');
          if (t.section === 'global' && !GLOBAL_BACKUP_TABLES.includes(t.name)) {
            if (t.rows > 0) skipped.push(t.name);
            continue;
          }
          const isTarget =
            typeof t.section === 'number' && targetSet.has(t.section);
          if (!isShared && !isTarget) continue;
          const schema = isShared ? 'public' : schemaFor(t.section as number);
          const now = columnsNow.get(`${schema}.${t.name}`);
          if (!now) {
            if (t.rows > 0) skipped.push(t.name);
            continue;
          }
          const columns = t.columns.filter((c) => now.has(c));
          current = {
            target: `${ident(schema)}.${ident(t.name)}`,
            columns,
            shared: isShared,
            section: t.section,
          };
          if (isTarget) restored.get(t.section as number)!.tables++;
        } else if (line.kind === 'row' && current) {
          pending.push(line.json);
          if (pending.length >= INSERT_BATCH) await flush();
        } else if (line.kind === 'end') await flush();
      }
      await flush();

      for (const t of targets) {
        const info = summary.header.campaigns.find((c) => c.id === t)!;
        // Sus datos como estaban (si está suspendida o activa, se deja como está hoy). El código de seguridad, el de
        // hoy si hoy existe (por validar n.º 4 de la fase 4: antes volvía el del respaldo).
        if (keepAccess.has(t)) {
          await qr.query(`UPDATE public.campaigns SET name = $2, type = $3, "createdAt" = $4 WHERE id = $1`, [
            t,
            info.name,
            info.type,
            info.createdAt,
          ]);
          await putBackAccessOfToday(qr, t);
        } else {
          await qr.query(
            `UPDATE public.campaigns SET name = $2, type = $3, "createdAt" = $5,
               "securityCode" = COALESCE(NULLIF(btrim($4::text), ''), ${RANDOM_CODE_SQL}) WHERE id = $1`,
            [t, info.name, info.type, info.securityCode, info.createdAt],
          );
          await dropMovedPushSubscriptions(
            qr,
            t,
            this.tenancy.listCampaigns().map((c) => c.id),
          );
        }
        await this.resetSequences(qr, schemaFor(t));
        // Si hoy está sin censo (el Super Admin se lo quitó, punto 67), queda sin puesto ni mesa
        // aunque el respaldo los traiga (eso también se deja como está hoy)
        await clearCrossIfCensusOff(qr, ident(schemaFor(t)), t);
        const expected = summary.tables
          .filter(
            (x) =>
              x.section === t && columnsNow.has(`${schemaFor(t)}.${x.name}`),
          )
          .reduce((s, x) => s + x.rows, 0);
        if (restored.get(t)!.rows !== expected)
          throw new Error(
            `la campaña ${t} quedó con ${restored.get(t)!.rows} filas de ${expected}`,
          );
        // Solo fotos de esta campaña (hallazgo n.º 4, ver foreign-photos.ts)
        restored.get(t)!.foreignPhotos = await dropForeignPhotos(qr, schemaFor(t), t);
        if (restored.get(t)!.foreignPhotos > 0)
          this.logger.warn(
            `Restaurar: la campaña ${t} traía ${restored.get(t)!.foreignPhotos} fotos de otra campaña; se quitaron`,
          );
      }
      await this.assertUniqueUsernames(qr);
      await qr.query('COMMIT');
    } catch (err) {
      await qr.query('ROLLBACK').catch(() => undefined);
      if ((err as { code?: string }).code === LOCK_TIMEOUT_CODE) throw new ConflictException(RESTORE_BUSY);
      throw err;
    } finally {
      this.tenancy.markRestoring(targets, false);
      await qr.release();
    }
    return {
      campaigns: targets.map((t) => ({ id: t, ...restored.get(t)! })),
      sharedInserted,
      skippedTables: skipped,
    };
  }

  // Los contadores (ids automáticos) quedan después del mayor restaurado.
  private async resetSequences(qr: QueryRunner, schema: string) {
    const seqs: Array<{ t: string; c: string; seq: string }> = await qr.query(
      `SELECT table_name AS t, column_name AS c, pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) AS seq
         FROM information_schema.columns WHERE table_schema = $1 AND column_default LIKE 'nextval(%'`,
      [schema],
    );
    for (const s of seqs.filter((x) => x.seq)) {
      await qr.query(
        `SELECT setval($1, COALESCE((SELECT max(${ident(s.c)}) FROM ${ident(schema)}.${ident(s.t)}), 0) + 1, false)`,
        [s.seq],
      );
    }
  }

  // Un usuario solo puede existir en una campaña (el login la busca por el
  // nombre de usuario). Se revisa antes de tocar nada, para avisar claro.
  private async assertNoUsernameClash(data: Buffer, targets: number[]) {
    if (targets.length === 0) return;
    const incoming = new Map<string, number>();
    let inUsers: number | null = null;
    for await (const line of readBackup(data)) {
      if (line.kind === 'table')
        inUsers =
          typeof line.table.section === 'number' &&
          targets.includes(line.table.section) &&
          line.table.name === 'users'
            ? line.table.section
            : null;
      else if (line.kind === 'row' && inUsers !== null) {
        const u = (JSON.parse(line.json) as { username?: string }).username;
        if (u) incoming.set(u, inUsers);
      }
    }
    if (incoming.size === 0) return;
    const others = this.tenancy
      .listCampaigns()
      .filter((c) => !targets.includes(c.id));
    const parts = [
      `SELECT username, NULL::int AS cid FROM public.platform_admins WHERE username = ANY($1)`,
      ...others.map(
        (c) =>
          `SELECT username, ${c.id} AS cid FROM ${ident(schemaFor(c.id))}.users WHERE username = ANY($1)`,
      ),
      // El usuario de una cuenta eliminada de otra campaña también está reservado (punto 49)
      ...others.map(
        (c) =>
          `SELECT username, ${c.id} AS cid FROM ${ident(schemaFor(c.id))}.removed_users WHERE username = ANY($1)`,
      ),
    ];
    const found: Array<{ username: string; cid: number | null }> =
      await this.main.query(parts.join(' UNION ALL '), [[...incoming.keys()]]);
    // Y los apartados para otra campaña, también una borrada (hallazgo n.º 8, ver tenancy/username-owners.ts)
    const owners: Array<{ username: string; cid: number }> = await this.main.query(
      `SELECT username, "campaignId" AS cid FROM public.username_owners WHERE username = ANY($1)`,
      [[...incoming.keys()]],
    );
    for (const o of owners)
      if (o.cid !== incoming.get(o.username))
        found.push({ username: o.username, cid: o.cid === PLATFORM_OWNER ? null : o.cid });
    const clashes = [...new Map(found.map((c) => [c.username, c])).values()];
    if (clashes.length === 0) return;
    const where = (cid: number | null) => {
      if (cid === null) return 'el Super Admin';
      const campaign = this.tenancy.findCampaign(cid);
      return campaign ? `la campaña "${campaign.name}"` : `una campaña eliminada (n.º ${cid})`;
    };
    const list = clashes
      .slice(0, 5)
      .map((c) => `${c.username} (ya está en ${where(c.cid)})`);
    throw new BadRequestException(
      `No se puede restaurar: ${clashes.length === 1 ? 'un usuario del respaldo ya existe' : `${clashes.length} usuarios del respaldo ya existen`} en otra parte — ${list.join(', ')}${clashes.length > 5 ? '…' : ''}. Cámbiale el usuario allá y vuelve a intentar.`,
    );
  }

  private async assertUniqueUsernames(qr: QueryRunner) {
    const campaigns: Array<{ id: number }> = await qr.query(
      'SELECT id FROM public.campaigns',
    );
    const parts = [
      `SELECT username FROM public.platform_admins`,
      ...campaigns.map(
        (c) => `SELECT username FROM ${ident(schemaFor(c.id))}.users`,
      ),
    ];
    const dup: Array<{ username: string }> = await qr.query(
      `SELECT username FROM (${parts.join(' UNION ALL ')}) u GROUP BY username HAVING count(*) > 1 LIMIT 5`,
    );
    if (dup.length > 0)
      throw new Error(
        `usuarios repetidos entre campañas: ${dup.map((d) => d.username).join(', ')}`,
      );
  }

  // ---- Cada noche y limpieza ----

  onApplicationBootstrap() {
    if (process.env.BACKUP_AUTO === 'false') return;
    // Primera revisión a los 2 minutos de arrancar, luego cada hora.
    this.timers.push(setTimeout(() => void this.tick(), 2 * 60_000).unref());
    this.timers.push(setInterval(() => void this.tick(), HOUR).unref());
  }

  onApplicationShutdown() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  async tick(now = new Date()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const store = await this.store();
      const lastAuto = (list: BackupMeta[]) =>
        list
          .filter((b) => b.kind === 'auto')
          .reduce<string | null>(
            (max, b) => (max === null || b.createdAt > max ? b.createdAt : max),
            null,
          );
      if (nightlyDue(lastAuto(await store.list()), now)) {
        // Si hay dos copias del backend corriendo, solo una lo hace.
        const qr = this.main.createQueryRunner();
        await qr.connect();
        try {
          const [{ ok }] = await qr.query(
            'SELECT pg_try_advisory_lock($1) AS ok',
            [NIGHTLY_LOCK],
          );
          if (ok) {
            try {
              if (nightlyDue(lastAuto(await store.list()), now)) {
                this.nightly.lastAttemptAt = new Date().toISOString();
                await this.create({ kind: 'auto' });
                this.nightly.lastError = null;
              }
            } finally {
              await qr.query('SELECT pg_advisory_unlock($1)', [NIGHTLY_LOCK]);
            }
          }
        } finally {
          await qr.release();
        }
      }
      await this.prune(now);
      await this.pruneUploads(now);
    } catch (err) {
      this.nightly.lastError = errorText(err);
      this.logger.error(`Respaldo automático: ${errorText(err)}`);
    } finally {
      this.ticking = false;
    }
  }

  // Borra los respaldos vencidos. Si uno era el de antes de eliminar una
  // campaña (y no se restauró), recién ahí se borran también sus fotos.
  prune(now = new Date()): Promise<void> {
    // Una limpieza a la vez (la llaman cada respaldo nuevo y la revisión de cada hora).
    this.pruning ??= this.pruneOnce(now).finally(() => (this.pruning = null));
    return this.pruning;
  }

  private async pruneOnce(now: Date): Promise<void> {
    try {
      const store = await this.store();
      const all = await store.list();
      const doomed = backupsToPrune(all, now);
      const remaining = all.filter((b) => !doomed.includes(b));
      for (const meta of doomed) {
        await store.remove(meta);
        this.logger.log(`Respaldo vencido, borrado: ${meta.id}`);
        const gone = photosGoneWith(meta, remaining);
        if (gone && !this.tenancy.findCampaign(gone))
          await deleteCampaignPhotos(gone);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudieron limpiar los respaldos viejos: ${errorText(err)}`,
      );
    }
  }

  private async pruneUploads(now: Date) {
    const uploads = await this.uploads();
    for (const meta of await uploads.list()) {
      const at = backupIdTime(meta.id) ?? 0; // el nombre dice cuándo se subió
      if (now.getTime() - at > UPLOAD_TTL_MS) await uploads.remove(meta);
    }
  }
}

// "5 oct 2026, 3:00 a. m." en hora de Colombia.
const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];
export function bogotaLabel(iso: string): string {
  const d = new Date(new Date(iso).getTime() - 5 * HOUR);
  const h = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${mm} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}
