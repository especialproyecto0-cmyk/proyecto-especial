import { ConflictException, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { DataSource, EntityTarget, ObjectLiteral, Repository } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions.js';
import { randomBytes, randomInt } from 'node:crypto';
import { Campaign, CampaignType } from './campaign.entity.js';
import { PlatformAdmin } from './platform-admin.entity.js';
import { PlatformSetting } from './platform-setting.entity.js';
import { LOOK_OFF, lookFromCampaigns, storedBackground, storedColor, type PlatformLook } from './look.js';
import { storedChoice, storedRoles, type NeutralWords } from './neutral-words.js';
import { PlatformIcon } from './platform-icon.entity.js';
import { ALL_ENTITIES, schemaFor } from './entities.js';
import { tenantStorage, type TenantStore } from './tenant-context.js';
import { keepCampaignNumbersAhead } from './campaign-numbers.js';
import { guardCampaignUsernames } from './username-owners.js';
import { ensureSearchIndex } from '../people/person-search.js';

// Conexiones por campaña: cada una abre su propio grupo de conexiones con
// search_path = campaign_<id>, public. Así TODO el código de siempre — los
// repositorios y las consultas SQL escritas a mano, que dicen "FROM affiliates"
// sin más — cae solo en las tablas de la campaña de quien hace la petición, y
// lo compartido (census_records, voting_places) sigue encontrándose en public.
// Las conexiones que no se usan se cierran solas (idleTimeoutMillis), así que
// muchas campañas no significan muchas conexiones abiertas a la vez.
const TENANT_POOL_MAX = Number(process.env.TENANT_POOL_MAX ?? 40);

// Lo que se espera cuando una campaña no tiene código propio: nadie lo puede escribir (cambia en cada arranque)
const NO_CODE = `sin-codigo:${randomBytes(24).toString('hex')}`;

export type UsernameLocation = { kind: 'platform'; admin: PlatformAdmin } | { kind: 'campaign'; campaign: Campaign };

// Propiedades que Nest (o Node) leen de cualquier provider al arrancar, antes
// de que exista una petición — el repositorio "de campaña" debe responder
// "no tengo eso" en vez de fallar por no haber campaña activa.
const PASSIVE_PROPS = new Set<PropertyKey>([
  'then',
  'constructor',
  'toJSON',
  'onModuleInit',
  'onApplicationBootstrap',
  'onModuleDestroy',
  'beforeApplicationShutdown',
  'onApplicationShutdown',
]);

// Cada cuánto cada servidor repasa la lista de campañas, y el mínimo entre
// dos repasos por una campaña que no encontró (ver refreshCampaigns)
const CAMPAIGNS_REFRESH_MS = 10_000;
const MISS_REFRESH_GAP_MS = 2_000;

// Lo que se puede cambiar de una campaña
type CampaignPatch = Partial<
  Pick<
    Campaign,
    | 'name'
    | 'type'
    | 'active'
    | 'securityCode'
    | 'adminTwoFactor'
    | 'digitizerQuota'
    | 'digitizerRequestsEnabled'
    | 'digitizerSheetsEnabled'
    | 'digitizerMode'
    | 'digitizerExcelColumns'
    | 'censusEnabled'
    | 'censusOffAt'
  >
>;

export const CAMPAIGN_IN_USE =
  'No se pudo borrar ahora: la campaña está en uso (por ejemplo, una descarga que no ha terminado). Intenta de nuevo en unos minutos.';

@Injectable()
export class TenancyService implements OnApplicationShutdown {
  private readonly logger = new Logger('Campañas');
  private readonly storage = tenantStorage;
  private readonly sources = new Map<number, Promise<DataSource>>();
  // El primer intento de armar el índice de búsqueda de cada campaña (nunca falla: si no puede, reintenta solo)
  private readonly searchIndexes = new Map<number, Promise<void>>();
  private campaigns: Campaign[] = [];
  private refreshedAt = 0;
  private missRefresh: Promise<boolean> | null = null;
  private refreshTimer: NodeJS.Timeout | null = null;
  // El modo discreto de toda la app y su dirección neutra (ver look.ts): se repasa con las campañas
  private state: PlatformLook = LOOK_OFF;
  // Las imágenes del ícono, cargadas una vez por versión (ver iconPng)
  private icons: { v: number; load: Promise<Map<string, Buffer>> } | null = null;

  constructor(private readonly main: DataSource) {}

  // ---- Campañas ----

  // La lista de campañas vive en memoria de cada servidor. Con varios
  // servidores, lo que se cambie en otro (crear, suspender, borrar, cambiar el
  // código de seguridad) se ve aquí a más tardar en 10 s: se repasa sola (ver
  // warmUp); y si llega alguien de una campaña que este servidor todavía no
  // conoce, se repasa en el momento (findCampaignFresh, locateUsername).
  async refreshCampaigns(): Promise<Campaign[]> {
    this.campaigns = await this.main.getRepository(Campaign).find({ order: { id: 'ASC' } });
    this.refreshedAt = Date.now();
    await this.refreshLook();
    return this.campaigns;
  }

  // ---- Modo discreto de toda la app y su dirección neutra (ver look.ts, ADR 0015) ----

  // Si no se puede leer, se queda con lo que tenía: nunca frena la lista de campañas.
  // La primera vez (discreet sin decidir) pasa lo de las campañas discretas de antes.
  private async refreshLook(): Promise<void> {
    try {
      const repo = this.main.getRepository(PlatformSetting);
      let row = await repo.findOneBy({ id: 1 });
      if (row?.discreet === null || row?.discreet === undefined) {
        const from = lookFromCampaigns(this.campaigns);
        row = await repo.save({ id: 1, neutralHost: row?.neutralHost ?? null, discreet: from.discreet, discreetName: from.discreetName });
        if (from.discreet) this.logger.log('Modo discreto: había campañas discretas, quedó prendido en toda la app');
      }
      this.state = lookOfRow(row);
    } catch (err) {
      this.logger.warn(`No se pudo leer el modo discreto: ${String(err)}`);
    }
  }

  look(): PlatformLook {
    return this.state;
  }

  neutralHost(): string | null {
    return this.state.neutralHost;
  }

  async setNeutralHost(host: string | null): Promise<string | null> {
    await this.main.getRepository(PlatformSetting).save({ id: 1, neutralHost: host });
    this.state = { ...this.state, neutralHost: host };
    return host;
  }

  // Prender o apagar el modo discreto de toda la app, cambiarle el nombre (ya limpio) o «Nada: solo el
  // formulario para entrar»
  async setDiscreet(patch: {
    discreet?: boolean;
    discreetName?: string | null;
    bare?: boolean;
    phrase?: string | null;
    color?: string | null;
    background?: string | null;
  }): Promise<PlatformLook> {
    const next = { ...this.state, ...patch };
    await this.main.getRepository(PlatformSetting).save({
      id: 1,
      discreet: next.discreet,
      discreetName: next.discreetName,
      discreetBare: next.bare,
      discreetPhrase: next.phrase,
      discreetColor: next.color,
      discreetBackground: next.background,
    });
    this.state = next;
    return next;
  }

  // Las palabras neutras para la gente de calle (punto 94): interruptor, palabras y roles, ya limpios
  async setNeutralWords(words: NeutralWords): Promise<PlatformLook> {
    await this.main
      .getRepository(PlatformSetting)
      .save({ id: 1, neutralWords: words.on, neutralWordsChoice: words.choice, neutralWordsRoles: words.roles });
    this.state = { ...this.state, words };
    return this.state;
  }

  // El ícono nuevo (punto 63): sus imágenes reemplazan las de antes y sube la versión, todo junto
  async setIcon(icon: { id: string; color: string | null; images: Map<string, Buffer> }, base: string | null): Promise<PlatformLook> {
    const v = (this.state.icon?.v ?? 0) + 1;
    await this.main.transaction(async (em) => {
      await em.getRepository(PlatformIcon).clear();
      await em.getRepository(PlatformIcon).save([...icon.images].map(([size, png]) => ({ size, png })));
      await em
        .getRepository(PlatformSetting)
        .save({ id: 1, discreetIconId: icon.id, discreetIconColor: icon.color, discreetIconVersion: v, discreetIconBase: base });
    });
    this.state = { ...this.state, icon: { id: icon.id, color: icon.color, v }, iconBase: base };
    return this.state;
  }

  // Volver al ícono de siempre (las rayas)
  async resetIcon(): Promise<PlatformLook> {
    await this.main.transaction(async (em) => {
      await em.getRepository(PlatformIcon).clear();
      await em
        .getRepository(PlatformSetting)
        .save({ id: 1, discreetIconId: null, discreetIconColor: null, discreetIconVersion: null, discreetIconBase: null });
    });
    this.state = { ...this.state, icon: null, iconBase: null };
    return this.state;
  }

  // Una imagen del ícono (GET /look/icon/…): en memoria hasta que cambie la versión
  async iconPng(size: string): Promise<Buffer | null> {
    const v = this.state.icon?.v ?? null;
    if (v === null) return null;
    if (this.icons?.v !== v) {
      this.icons = { v, load: this.loadIcons() };
      this.icons.load.catch(() => (this.icons = null));
    }
    return (await this.icons.load).get(size) ?? null;
  }

  private async loadIcons(): Promise<Map<string, Buffer>> {
    const rows = await this.main.getRepository(PlatformIcon).find();
    return new Map(rows.map((r) => [r.size, r.png]));
  }

  // Repasa la lista porque se buscó una campaña que no está: varios pedidos a
  // la vez comparten un solo repaso, y no más de uno cada 2 s (un usuario que
  // no existe no martilla la base). true si se repasó.
  private refreshOnMiss(): Promise<boolean> {
    if (Date.now() - this.refreshedAt < MISS_REFRESH_GAP_MS) return Promise.resolve(false);
    this.missRefresh ??= this.refreshCampaigns()
      .then(() => true)
      .finally(() => (this.missRefresh = null));
    return this.missRefresh;
  }

  // Como findCampaign, pero si no está, repasa la lista antes de decir que no existe.
  async findCampaignFresh(id: number): Promise<Campaign | undefined> {
    const found = this.findCampaign(id);
    if (found) return found;
    await this.refreshOnMiss();
    return this.findCampaign(id);
  }

  listCampaigns(): Campaign[] {
    return this.campaigns;
  }

  findCampaign(id: number): Campaign | undefined {
    return this.campaigns.find((c) => c.id === id);
  }

  // La primera campaña (la de siempre): a ella pertenecen los tokens que se
  // emitieron antes de existir las campañas (no traen "cid"), para que nadie
  // tenga que volver a iniciar sesión por este cambio.
  defaultCampaignId(): number | null {
    return this.campaigns[0]?.id ?? null;
  }

  async createCampaign(name: string, type: CampaignType): Promise<Campaign> {
    const repo = this.main.getRepository(Campaign);
    // Cada campaña nueva con su propio código de seguridad (6 números al azar).
    const securityCode = String(randomInt(100_000, 1_000_000));
    // Nunca el número de una campaña borrada: lo compartido y sus fotos siguen con ese número (hallazgo n.º 3)
    await keepCampaignNumbersAhead(this.main);
    const campaign = await repo.save(repo.create({ name, type, securityCode }));
    await this.main.query(`CREATE SCHEMA IF NOT EXISTS "${schemaFor(campaign.id)}"`);
    await this.refreshCampaigns();
    await this.dataSource(campaign.id); // crea sus tablas (synchronize)
    this.logger.log(`Campaña creada: ${campaign.id} "${name}" (${type})`);
    return campaign;
  }

  // Solo cambia lo que viene. Antes leía la fila entera y la guardaba con save: si mientras tanto otro cambiaba otra
  // cosa (el Super Admin suspendía la campaña, le cambiaba el código, le quitaba el censo o le pedía los dos pasos),
  // el guardado del Admin en Planillas lo deshacía (hallazgo n.º 157).
  async updateCampaign(id: number, patch: CampaignPatch): Promise<Campaign> {
    const repo = this.main.getRepository(Campaign);
    if (Object.keys(patch).length > 0) {
      const result = await repo.update({ id }, patch);
      if (!result.affected) throw new Error(`No existe la campaña ${id}`);
    }
    const campaign = await repo.findOneBy({ id });
    if (!campaign) throw new Error(`No existe la campaña ${id}`);
    await this.refreshCampaigns();
    return campaign;
  }

  // Borra la campaña para siempre: su schema completo (coordinadores,
  // líderes, afiliados, usuarios, configuración...) y su fila. Primero la
  // base (todo o nada), luego se cierra su grupo de conexiones.
  async deleteCampaign(id: number): Promise<void> {
    await this.main
      .transaction(async (m) => {
        // Lo más que espera a lo que tenga tomadas sus tablas (una descarga abierta que nadie lee): antes esperaba sin
        // fin (tanda A4, hallazgo n.º 170)
        await m.query(`SET LOCAL lock_timeout = '60s'`);
        await m.query(`DROP SCHEMA IF EXISTS "${schemaFor(id)}" CASCADE`);
        await m.delete(Campaign, { id });
      })
      .catch((err: unknown) => {
        if ((err as { code?: string }).code === '55P03') throw new ConflictException(CAMPAIGN_IN_USE);
        throw err;
      });
    await this.refreshCampaigns();
    const pending = this.sources.get(id);
    this.sources.delete(id);
    const ds = await pending?.catch(() => null);
    if (ds?.isInitialized) await ds.destroy();
    this.logger.log(`Campaña eliminada: ${id}`);
  }

  // Las campañas que se están restaurando en este servidor (ver BackupsService.load y tenant.middleware.ts)
  private readonly restoring = new Map<number, number>();
  markRestoring(ids: number[], on: boolean): void {
    for (const id of ids) {
      const n = (this.restoring.get(id) ?? 0) + (on ? 1 : -1);
      if (n > 0) this.restoring.set(id, n);
      else this.restoring.delete(id);
    }
  }
  isRestoring(id: number): boolean {
    return this.restoring.has(id);
  }

  // El código de seguridad de una campaña (o de la de la petición en curso). Sin código propio ya no vale el de antes,
  // que está escrito en el programa (hallazgo n.º 74): no vale ninguno hasta que tenga el suyo (al arrancar se le pone
  // uno al azar, ver ensureSecurityCodes). Para mostrárselo al Super Admin, storedSecurityCode.
  securityCodeOf(campaignId: number | undefined): string {
    const campaign = campaignId === undefined ? undefined : this.findCampaign(campaignId);
    return campaign?.securityCode || NO_CODE;
  }

  storedSecurityCode(campaignId: number): string | null {
    return this.findCampaign(campaignId)?.securityCode || null;
  }

  currentSecurityCode(): string {
    return this.securityCodeOf(this.currentCampaignId() ?? this.defaultCampaignId() ?? undefined);
  }

  // ---- Conexión de cada campaña ----

  dataSource(campaignId: number): Promise<DataSource> {
    let pending = this.sources.get(campaignId);
    if (!pending) {
      pending = this.openDataSource(campaignId);
      this.sources.set(campaignId, pending);
      pending.catch(() => this.sources.delete(campaignId)); // reintentar en la próxima
    }
    return pending;
  }

  private async openDataSource(campaignId: number): Promise<DataSource> {
    const schema = schemaFor(campaignId);
    const base = this.main.options as PostgresConnectionOptions;
    const ds = new DataSource({
      ...base,
      name: `campaign-${campaignId}`,
      schema,
      entities: ALL_ENTITIES,
      synchronize: base.synchronize,
      extra: { ...base.extra, max: TENANT_POOL_MAX, options: `-c search_path=${schema},public` },
    } as PostgresConnectionOptions);
    await ds.initialize();
    // Sus usuarios quedan apartados para ella y la base no deja guardar uno de otra campaña (hallazgo n.º 8)
    const { conflicts } = await guardCampaignUsernames(this.main, campaignId, schema);
    if (conflicts > 0)
      this.logger.warn(
        `Campaña ${campaignId}: ${conflicts} usuario(s) de sus cuentas ya eran de otra campaña desde antes; cámbiales el usuario en Credenciales`,
      );
    // En segundo plano: mientras tanto, la búsqueda va como siempre
    this.searchIndexes.set(campaignId, ensureSearchIndex(this.main, campaignId, schema));
    return ds;
  }

  // Cuando terminó el primer intento de armar el índice de búsqueda de una campaña recién abierta. Restaurar una
  // campaña borrada lo espera antes de vaciar sus tablas: si no, los dos se bloquean entre sí y Postgres cancela uno
  // (la restauración, o el índice).
  searchIndexSettled(campaignId: number): Promise<void> {
    return this.searchIndexes.get(campaignId) ?? Promise.resolve();
  }

  // Abre (y sincroniza) la conexión de todas las campañas — al arrancar, para
  // que sus tablas existan antes de la primera petición.
  async warmUp(): Promise<void> {
    for (const c of await this.refreshCampaigns()) await this.dataSource(c.id);
    this.refreshTimer ??= setInterval(() => {
      this.refreshCampaigns().catch((err: unknown) => this.logger.warn(`No se pudo repasar la lista de campañas: ${String(err)}`));
    }, CAMPAIGNS_REFRESH_MS);
    this.refreshTimer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
    for (const pending of this.sources.values()) {
      const ds = await pending.catch(() => null);
      if (ds?.isInitialized) await ds.destroy();
    }
  }

  // ---- Campaña activa (la de la petición en curso) ----

  // Corre fn "dentro" de una campaña: todo lo que use los repositorios o la
  // base de datos desde ahí (incluso de forma asíncrona) va a esa campaña.
  async run<T>(campaignId: number, fn: () => T | Promise<T>, user?: TenantStore['user']): Promise<T> {
    const dataSource = await this.dataSource(campaignId);
    return this.storage.run({ campaignId, dataSource, ...(user ? { user } : {}) }, fn);
  }

  async forEachCampaign(fn: (campaign: Campaign) => Promise<void>): Promise<void> {
    for (const campaign of this.campaigns) await this.run(campaign.id, () => fn(campaign));
  }

  currentCampaignId(): number | undefined {
    return this.storage.getStore()?.campaignId;
  }

  currentDataSource(): DataSource {
    const store = this.storage.getStore();
    if (!store) throw new Error('No hay una campaña activa para esta operación');
    return store.dataSource;
  }

  // Lo que se inyecta como @InjectRepository(Entidad) para las entidades de
  // campaña: un "repositorio" que, en cada uso, delega en el de la campaña
  // activa. Por eso los servicios no cambian nada para ser multi-campaña.
  repositoryProxy<T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> {
    const storage = this.storage;
    return new Proxy({} as Repository<T>, {
      get(_target, prop) {
        const store = storage.getStore();
        if (!store) {
          if (typeof prop === 'symbol' || PASSIVE_PROPS.has(prop)) return undefined;
          throw new Error(`No hay una campaña activa (${String((entity as { name?: string }).name ?? entity)}.${String(prop)})`);
        }
        const repo = store.dataSource.getRepository(entity);
        const value = Reflect.get(repo, prop, repo);
        return typeof value === 'function' ? value.bind(repo) : value;
      },
    });
  }

  // ---- Usuarios: el nombre de usuario es único entre TODAS las campañas ----

  // ¿De quién es este usuario? Así el login no necesita saber la campaña: la
  // encuentra. Primero el Super Admin, luego cada campaña.
  async locateUsername(username: string): Promise<UsernameLocation | null> {
    const admin = await this.main.getRepository(PlatformAdmin).findOneBy({ username });
    if (admin) return { kind: 'platform', admin };
    if (this.campaigns.length === 0) return null;
    const find = async () => {
      const union = this.campaigns.map((c) => `SELECT ${c.id} AS cid FROM "${schemaFor(c.id)}".users WHERE username = $1`).join(' UNION ALL ');
      try {
        const rows: Array<{ cid: number }> = await this.main.query(`${union} LIMIT 1`, [username]);
        return rows[0] ? this.findCampaign(Number(rows[0].cid)) : undefined;
      } catch (err) {
        // Una campaña sin su tabla de cuentas (un momento al crearla o al borrarla, o si eso falló a medias) hacía fallar
        // la búsqueda de todas: nadie de ninguna campaña podía entrar (hallazgo n.º 91). Se busca en cada una, sin esa.
        this.noteBrokenUsers(err);
        return this.findUsernameOneByOne(username);
      }
    };
    // No está: puede ser de una campaña recién creada en otro servidor
    const campaign = (await find()) ?? ((await this.refreshOnMiss()) ? await find() : undefined);
    return campaign ? { kind: 'campaign', campaign } : null;
  }

  // La búsqueda de una en una, cuando alguna campaña no tiene lista su tabla de cuentas
  private async findUsernameOneByOne(username: string): Promise<Campaign | undefined> {
    for (const c of this.campaigns) {
      try {
        const rows: unknown[] = await this.main.query(`SELECT 1 FROM "${schemaFor(c.id)}".users WHERE username = $1 LIMIT 1`, [username]);
        if (rows.length > 0) return this.findCampaign(c.id);
      } catch {
        // Esta es la que no está lista: se sigue con las demás
      }
    }
    return undefined;
  }

  // En los registros, como mucho una vez por minuto (con muchos intentos de entrar no llena los registros)
  private brokenUsersNotedAt = 0;
  private noteBrokenUsers(err: unknown): void {
    if (Date.now() - this.brokenUsersNotedAt < 60_000) return;
    this.brokenUsersNotedAt = Date.now();
    const e = err as { code?: unknown; driverError?: { code?: unknown } } | null;
    const code = e?.code ?? e?.driverError?.code;
    this.logger.warn(`Una campaña no tiene lista su tabla de cuentas (${typeof code === 'string' ? code : 'error'}): se busca el usuario de una en una`);
  }

  // Usuarios ya tomados FUERA de la tabla de usuarios de la campaña activa: el
  // Super Admin, los apartados para otras campañas (sus cuentas, sus cuentas
  // eliminadas y las de campañas borradas; ver username-owners.ts, hallazgo n.º 8)
  // y las cuentas eliminadas de esta (punto 49: ese usuario no se le da a nadie
  // más, por si la cuenta vuelve) — para que al generar "juan.perez" no choque.
  private takenElsewhereSql(where: string): string {
    const current = this.currentCampaignId();
    const and = where.replace(/^ WHERE /, ' AND ');
    return [
      `SELECT username FROM public.platform_admins${where}`,
      current === undefined
        ? `SELECT username FROM public.username_owners${where}`
        : `SELECT username FROM public.username_owners WHERE "campaignId" <> ${Number(current)}${and}`,
      ...(current === undefined ? [] : [`SELECT username FROM "${schemaFor(current)}".removed_users${where}`]),
    ].join(' UNION ALL ');
  }

  async usernamesTakenElsewhere(): Promise<Set<string>> {
    const rows: Array<{ username: string }> = await this.main.query(this.takenElsewhereSql(''));
    return new Set(rows.map((r) => r.username));
  }

  async isUsernameTakenElsewhere(username: string): Promise<boolean> {
    const rows: unknown[] = await this.main.query(`${this.takenElsewhereSql(' WHERE username = $1')} LIMIT 1`, [username]);
    return rows.length > 0;
  }

  // ¿Ese usuario lo tiene hoy una cuenta que puede entrar (en cualquier campaña o el Super Admin)?
  // Para recuperar una cuenta eliminada con su mismo usuario.
  async isUsernameActive(username: string): Promise<boolean> {
    const parts = [
      `SELECT 1 FROM public.platform_admins WHERE username = $1`,
      ...this.campaigns.map((c) => `SELECT 1 FROM "${schemaFor(c.id)}".users WHERE username = $1`),
    ];
    const rows: unknown[] = await this.main.query(`${parts.join(' UNION ALL ')} LIMIT 1`, [username]);
    return rows.length > 0;
  }
}

// El modo discreto como queda en memoria, de la fila de platform_settings
function lookOfRow(row: PlatformSetting): PlatformLook {
  const v = row.discreetIconVersion ?? null;
  return {
    discreet: row.discreet === true,
    discreetName: row.discreetName ?? null,
    neutralHost: row.neutralHost ?? null,
    bare: row.discreetBare === true,
    icon: v !== null && row.discreetIconId ? { id: row.discreetIconId, color: row.discreetIconColor ?? null, v } : null,
    iconBase: row.discreetIconBase ?? null,
    phrase: row.discreetPhrase ?? null,
    color: storedColor(row.discreetColor),
    background: storedBackground(row.discreetBackground),
    words: { on: row.neutralWords === true, choice: storedChoice(row.neutralWordsChoice), roles: storedRoles(row.neutralWordsRoles) },
  };
}
