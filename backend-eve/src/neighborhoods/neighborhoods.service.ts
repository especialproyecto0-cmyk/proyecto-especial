import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { BackupsService } from '../backups/backups.service.js';
import { inParts } from '../shared/in-parts.js';
import {
  Neighborhood,
  type NeighborhoodSource,
} from './neighborhood.entity.js';
import {
  INITIAL_NEIGHBORHOODS,
  neighborhoodKey,
  neighborhoodKeySql,
  neighborhoodName,
} from './neighborhood-names.js';
import {
  loadNeighborhoodRegistry,
  onNewNeighborhood,
  removeRegistryName,
  setRegistryName,
  type NewNeighborhood,
} from './neighborhood-registry.js';

// Barrios: una lista para todas las campañas, que maneja el Super Admin.
// - Al arrancar por primera vez entra la lista inicial (neighborhood-names.ts).
// - Lo que alguien escribe y no estaba queda como «nuevo» (ya se puede
//   escoger) con quién lo escribió; lo que ya estaba en la base sin estar en
//   la lista, también (ver registerExisting).
// - El Super Admin lo deja, lo corrige, lo une con otro o lo borra; en los
//   tres últimos se arreglan también las personas que lo tienen, en todas las
//   campañas, con un respaldo antes (ver relabelPeople). El nombre de antes
//   queda como alias: si lo vuelven a escribir, se guarda el bueno.
// El servidor puede correr en varias réplicas: cada una refresca la lista en
// memoria (neighborhood-registry.ts) cada minuto.

const REFRESH_MS = 60_000;
const MAX_BULK = 5000;
// Barrios en un Excel de «Cargar una lista»
const MAX_LIST = 20_000;
const KEY = neighborhoodKeySql('neighborhood');
// Barrios «por revisar» que puede dejar cada campaña: los que pasen esperan a que el Super Admin revise los que hay
// (la lista es una para todas; sin tope, una campaña la llenaba de nombres falsos; hallazgos n.º 85 y 172)
export const NEW_PER_CAMPAIGN = 3000;

type NewEntry = Omit<NewNeighborhood, 'source'> & {
  source: NeighborhoodSource;
};

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

@Injectable()
export class NeighborhoodsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger('Barrios');
  private timer: NodeJS.Timeout | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  // Cuántos «por revisar» tiene cada campaña (se rehace al refrescar) y a cuáles ya se les avisó que llegaron al tope
  private pendingOf = new Map<number, number>();
  private full = new Set<number>();

  constructor(
    @InjectRepository(Neighborhood)
    private readonly repo: Repository<Neighborhood>,
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    private readonly backups: BackupsService,
  ) {}

  onApplicationBootstrap(): void {
    onNewNeighborhood((entry) => this.queue(entry));
    void this.start().catch((err) =>
      this.logger.error(`Al arrancar: ${errorText(err)}`),
    );
    this.timer = setInterval(() => {
      void this.refresh().catch((err) =>
        this.logger.warn(`No se pudo refrescar la lista: ${errorText(err)}`),
      );
    }, REFRESH_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async start(): Promise<void> {
    if ((await this.repo.count()) === 0) await this.seed();
    await this.refresh();
    await this.registerExisting();
  }

  private async seed(): Promise<void> {
    const rows = INITIAL_NEIGHBORHOODS.map((n) => ({
      name: neighborhoodName(n)!,
      key: neighborhoodKey(n),
      status: 'ok' as const,
      source: 'list' as const,
    }));
    await this.repo
      .createQueryBuilder()
      .insert()
      .values(rows)
      .orIgnore()
      .execute();
    this.logger.log(`Lista inicial: ${rows.length} barrios`);
  }

  // La lista en memoria, como está en la base (los alias, con el nombre bueno)
  async refresh(): Promise<void> {
    const rows = await this.repo.find();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const pending = new Map<number, number>();
    for (const r of rows)
      if (r.status === 'new' && r.campaignId)
        pending.set(r.campaignId, (pending.get(r.campaignId) ?? 0) + 1);
    this.pendingOf = pending;
    for (const id of this.full)
      if ((pending.get(id) ?? 0) < NEW_PER_CAMPAIGN) this.full.delete(id);
    loadNeighborhoodRegistry(
      rows.map((r) => ({
        key: r.key,
        name:
          r.status === 'alias'
            ? (byId.get(r.aliasOf ?? 0)?.name ?? r.name)
            : r.name,
      })),
    );
  }

  // Lo que ya estaba escrito en la base sin estar en la lista: por revisar
  private async registerExisting(): Promise<void> {
    const known = new Set(
      (await this.repo.find({ select: { key: true } })).map((r) => r.key),
    );
    let added = 0;
    for (const c of this.tenancy.listCampaigns()) {
      let rows: Array<{ neighborhood: string }> = [];
      try {
        rows = await this.main.query(
          `SELECT DISTINCT neighborhood FROM "${schemaFor(c.id)}".persons WHERE neighborhood IS NOT NULL`,
        );
      } catch (err) {
        this.logger.warn(
          `Campaña ${c.id}: no se pudieron revisar sus barrios (${errorText(err)})`,
        );
        continue;
      }
      for (const r of rows) {
        const name = neighborhoodName(r.neighborhood);
        const key = neighborhoodKey(name);
        if (!name || !key || known.has(key)) continue;
        known.add(key);
        const listed = await this.insertNew({
          name,
          key,
          source: 'existing',
          campaignId: c.id,
          username: null,
          role: null,
        });
        if (listed) added++;
      }
    }
    if (added > 0) {
      this.logger.log(
        `${added} barrios que ya estaban en la base quedaron por revisar`,
      );
      await this.refresh();
    }
  }

  // Uno a la vez, sin hacer esperar a quien guardó la persona
  private queue(entry: NewNeighborhood): void {
    this.writes = this.writes
      .then(() => this.insertNew(entry))
      .catch((err) =>
        this.logger.warn(
          `No se pudo anotar el barrio «${entry.name}»: ${errorText(err)}`,
        ),
      );
  }

  private async insertNew(e: NewEntry): Promise<boolean> {
    // La persona queda guardada con su barrio igual; solo no entra a la lista hasta que haya cupo
    if (
      e.campaignId &&
      (this.pendingOf.get(e.campaignId) ?? 0) >= NEW_PER_CAMPAIGN
    ) {
      if (!this.full.has(e.campaignId)) {
        this.full.add(e.campaignId);
        this.logger.warn(
          `Campaña ${e.campaignId}: ya tiene ${NEW_PER_CAMPAIGN} barrios por revisar; los nuevos no entran a la lista hasta que el Super Admin revise`,
        );
      }
      return false;
    }
    const who =
      e.username && e.campaignId
        ? await this.personName(e.campaignId, e.username)
        : null;
    await this.repo
      .createQueryBuilder()
      .insert()
      .values({
        name: e.name,
        key: e.key,
        status: 'new',
        source: e.source,
        campaignId: e.campaignId,
        createdBy: e.username,
        createdByName: who,
        createdByRole: e.role,
      })
      .orIgnore()
      .execute();
    if (e.campaignId)
      this.pendingOf.set(
        e.campaignId,
        (this.pendingOf.get(e.campaignId) ?? 0) + 1,
      );
    return true;
  }

  private async personName(
    campaignId: number,
    username: string,
  ): Promise<string | null> {
    const s = schemaFor(campaignId);
    try {
      const [r] = (await this.main.query(
        `SELECT p."firstName", p."lastName" FROM "${s}".users u JOIN "${s}".persons p ON p.cedula = u."personCedula" WHERE u.username = $1`,
        [username],
      )) as Array<{ firstName: string | null; lastName: string | null }>;
      return r
        ? `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim() || null
        : null;
    } catch {
      return null;
    }
  }

  // ================= Para escoger al digitar =================

  // Los nombres (los de la lista y los nuevos de esta campaña) y los alias (llave → nombre bueno). Los nuevos de otra
  // campaña no salen: no los ha revisado el Super Admin (n.º 85)
  async names(): Promise<{ names: string[]; aliases: Record<string, string> }> {
    const campaignId = this.tenancy.currentCampaignId();
    const rows = await this.repo.find();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const aliases: Record<string, string> = {};
    for (const r of rows) {
      const target =
        r.status === 'alias' ? byId.get(r.aliasOf ?? 0) : undefined;
      if (target) aliases[r.key] = target.name;
    }
    return {
      names: rows
        .filter(
          (r) =>
            r.status === 'ok' ||
            (r.status === 'new' && r.campaignId === campaignId),
        )
        .map((r) => r.name)
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
      aliases,
    };
  }

  // ================= Super Admin › Barrios =================

  async summary(): Promise<{ pending: number; total: number }> {
    const [pending, total] = await Promise.all([
      this.repo.count({ where: { status: 'new' } }),
      this.repo.count({ where: { status: 'ok' } }),
    ]);
    return { pending, total };
  }

  // Cada barrio con cuántas personas lo tienen (y en qué campañas), quién lo
  // escribió si es nuevo y los nombres que se corrigen solos a él
  async list() {
    const rows = await this.repo.find({ order: { name: 'ASC' } });
    const usage = await this.usage();
    const campaignNames = new Map(
      this.tenancy.listCampaigns().map((c) => [c.id, c.name]),
    );
    const aliases = new Map<number, string[]>();
    for (const r of rows) {
      if (r.status !== 'alias' || !r.aliasOf) continue;
      const list = aliases.get(r.aliasOf);
      if (list) list.push(r.name);
      else aliases.set(r.aliasOf, [r.name]);
    }
    const items = rows
      .filter((r) => r.status !== 'alias')
      .map((r) => {
        const u = usage.get(r.key);
        return {
          id: r.id,
          name: r.name,
          status: r.status,
          source: r.source,
          createdAt: r.createdAt,
          createdBy: r.createdBy,
          createdByName: r.createdByName,
          createdByRole: r.createdByRole,
          campaignName: r.campaignId
            ? (campaignNames.get(r.campaignId) ?? null)
            : null,
          people: u?.total ?? 0,
          campaigns: [...(u?.byCampaign ?? new Map<number, number>())].map(
            ([id, people]) => ({
              id,
              name: campaignNames.get(id) ?? `Campaña ${id}`,
              people,
            }),
          ),
          aliases: aliases.get(r.id) ?? [],
        };
      });
    return { items };
  }

  private async usage(): Promise<
    Map<string, { total: number; byCampaign: Map<number, number> }>
  > {
    const out = new Map<
      string,
      { total: number; byCampaign: Map<number, number> }
    >();
    for (const c of this.tenancy.listCampaigns()) {
      const rows = (await this.main.query(
        `SELECT ${KEY} AS key, count(*)::int AS n FROM "${schemaFor(c.id)}".persons WHERE neighborhood IS NOT NULL GROUP BY 1`,
      )) as Array<{ key: string; n: number }>;
      for (const r of rows) {
        const u = out.get(r.key) ?? {
          total: 0,
          byCampaign: new Map<number, number>(),
        };
        u.total += r.n;
        u.byCampaign.set(c.id, r.n);
        out.set(r.key, u);
      }
    }
    return out;
  }

  private async findItem(id: number): Promise<Neighborhood> {
    const n = await this.repo.findOneBy({ id });
    if (!n || n.status === 'alias')
      throw new NotFoundException('Ese barrio ya no está en la lista');
    return n;
  }

  private parseName(input: unknown): { name: string; key: string } {
    const name = neighborhoodName(typeof input === 'string' ? input : '');
    const key = neighborhoodKey(name);
    if (!name || !key)
      throw new BadRequestException('Escribe el nombre del barrio');
    return { name, key };
  }

  private taken(other: Neighborhood): BadRequestException {
    return new BadRequestException(
      other.status === 'alias'
        ? `«${other.name}» ya se corrige solo a otro barrio de la lista`
        : `«${other.name}» ya está en la lista: si es el mismo, usa «Unir con…»`,
    );
  }

  async add(input: unknown, by: string) {
    const { name, key } = this.parseName(input);
    const existing = await this.repo.findOneBy({ key });
    if (existing?.status === 'new') {
      await this.repo.update(existing.id, { status: 'ok' });
      return { id: existing.id, name: existing.name };
    }
    if (existing) throw this.taken(existing);
    const saved = await this.repo.save(
      this.repo.create({
        name,
        key,
        status: 'ok',
        source: 'admin',
        createdBy: by,
      }),
    );
    setRegistryName(key, name);
    return { id: saved.id, name: saved.name };
  }

  async approve(id: number) {
    const n = await this.findItem(id);
    await this.repo.update(n.id, { status: 'ok' });
    return { id: n.id, name: n.name };
  }

  // Cambiarle el nombre (ej. «LA PRADRA» → «LA PRADERA»): las personas que lo
  // tienen quedan con el nuevo, y el de antes se corrige solo de aquí en adelante
  async rename(id: number, input: unknown, by: string) {
    const n = await this.findItem(id);
    const { name, key } = this.parseName(input);
    // Volver a uno de sus nombres de antes se puede (deja de ser alias)
    const other = key !== n.key ? await this.repo.findOneBy({ key }) : null;
    if (other && other.aliasOf !== n.id) throw this.taken(other);
    const aliasRows = (await this.repo.findBy({ aliasOf: n.id })).filter(
      (a) => a.id !== other?.id,
    );
    const people = await this.relabelPeople(
      [n.key, ...aliasRows.map((a) => a.key)],
      name,
      `Barrios: cambiar «${n.name}» por «${name}»`,
      by,
    );
    await this.main.transaction(async (m) => {
      if (other) await m.delete(Neighborhood, other.id);
      await m.update(Neighborhood, n.id, { name, key, status: 'ok' });
      if (key !== n.key) {
        await m.insert(Neighborhood, {
          name: n.name,
          key: n.key,
          status: 'alias',
          aliasOf: n.id,
          source: n.source,
          campaignId: n.campaignId,
          createdBy: n.createdBy,
          createdByName: n.createdByName,
          createdByRole: n.createdByRole,
        });
      }
    });
    for (const k of [n.key, key, ...aliasRows.map((a) => a.key)])
      setRegistryName(k, name);
    return { id: n.id, name, people };
  }

  // Unirlo con otro de la lista (ej. «HIPODROMO» con «EL HIPODROMO»): las
  // personas quedan con el otro, y este nombre se corrige solo de aquí en adelante
  async merge(id: number, intoId: number, by: string) {
    if (!Number.isInteger(intoId))
      throw new BadRequestException('Escoge con cuál barrio unirlo');
    const n = await this.findItem(id);
    const into = await this.findItem(intoId);
    if (n.id === into.id) throw new BadRequestException('Escoge otro barrio');
    const { people } = await this.bulkMerge([{ id: n.id, into: into.id }], by);
    return { id: into.id, name: into.name, people };
  }

  // Borrarlo (ej. escribieron cualquier cosa): sale de la lista y las personas
  // que lo tienen quedan sin barrio
  async remove(id: number, by: string) {
    const n = await this.findItem(id);
    const { people } = await this.bulkRemove([n.id], by);
    return { deleted: true, people };
  }

  // ---- En bloque (cuando hay cientos por revisar) ----

  // Los barrios de la lista con esos ids (no los alias), sin repetidos
  private async findItems(idsInput: unknown): Promise<Neighborhood[]> {
    const ids = [
      ...new Set(
        (Array.isArray(idsInput) ? idsInput : [])
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ];
    if (ids.length === 0)
      throw new BadRequestException('No hay barrios marcados');
    if (ids.length > MAX_BULK)
      throw new BadRequestException(`Máximo ${MAX_BULK} barrios a la vez`);
    const rows = await this.repo.findBy({ id: In(ids) });
    return rows.filter((r) => r.status !== 'alias');
  }

  async bulkApprove(ids: unknown) {
    const items = (await this.findItems(ids)).filter((i) => i.status === 'new');
    if (items.length > 0)
      await this.repo.update(
        { id: In(items.map((i) => i.id)) },
        { status: 'ok' },
      );
    return { done: items.length };
  }

  // Borrar varios: salen de la lista y quienes los tienen quedan sin barrio
  async bulkRemove(ids: unknown, by: string) {
    const items = await this.findItems(ids);
    if (items.length === 0) return { done: 0, people: 0 };
    const aliasRows = await this.repo.findBy({
      aliasOf: In(items.map((i) => i.id)),
    });
    const keys = [...items, ...aliasRows].map((r) => r.key);
    const people = await this.relabel(
      new Map(keys.map((k) => [k, null])),
      `Barrios: borrar ${items.length === 1 ? `«${items[0].name}»` : `${items.length} barrios`}`,
      by,
    );
    await this.repo.delete([...items, ...aliasRows].map((r) => r.id));
    for (const k of keys) removeRegistryName(k);
    return { done: items.length, people };
  }

  // Unir varios, cada uno con el suyo (pairs: [{ id, into }]) — ej. «Unir cada
  // uno con su sugerencia», o varios con uno solo. Un barrio que se está
  // uniendo no puede ser a la vez con el que se une otro.
  async bulkMerge(pairsInput: unknown, by: string) {
    const raw = (Array.isArray(pairsInput) ? pairsInput : []) as Array<{
      id?: unknown;
      into?: unknown;
    }>;
    const wanted = new Map<number, number>();
    for (const p of raw) {
      const id = Number(p?.id);
      const into = Number(p?.into);
      if (
        Number.isInteger(id) &&
        Number.isInteger(into) &&
        id > 0 &&
        into > 0 &&
        id !== into
      )
        wanted.set(id, into);
    }
    if (wanted.size === 0)
      throw new BadRequestException('No hay barrios para unir');
    if (wanted.size > MAX_BULK)
      throw new BadRequestException(`Máximo ${MAX_BULK} barrios a la vez`);
    if ([...wanted.values()].some((into) => wanted.has(into)))
      throw new BadRequestException(
        'Un barrio que se está uniendo no puede ser con el que se une otro',
      );
    const rows = await this.repo.findBy({
      id: In([...wanted.keys(), ...wanted.values()]),
    });
    const byId = new Map(
      rows.filter((r) => r.status !== 'alias').map((r) => [r.id, r]),
    );
    const pairs = [...wanted]
      .map(([id, into]) => ({ item: byId.get(id), into: byId.get(into) }))
      .filter(
        (p): p is { item: Neighborhood; into: Neighborhood } =>
          !!p.item && !!p.into,
      );
    if (pairs.length === 0) return { done: 0, people: 0 };

    const aliasRows = await this.repo.findBy({
      aliasOf: In(pairs.map((p) => p.item.id)),
    });
    const target = new Map(pairs.map((p) => [p.item.id, p.into]));
    const mapping = new Map<string, string>();
    for (const p of pairs) mapping.set(p.item.key, p.into.name);
    for (const a of aliasRows) mapping.set(a.key, target.get(a.aliasOf!)!.name);
    const people = await this.relabel(
      mapping,
      pairs.length === 1
        ? `Barrios: unir «${pairs[0].item.name}» con «${pairs[0].into.name}»`
        : `Barrios: unir ${pairs.length} barrios`,
      by,
    );
    await this.main.transaction(async (m) => {
      for (const a of aliasRows)
        await m.update(Neighborhood, a.id, {
          aliasOf: target.get(a.aliasOf!)!.id,
        });
      for (const p of pairs)
        await m.update(Neighborhood, p.item.id, {
          status: 'alias',
          aliasOf: p.into.id,
        });
    });
    for (const [k, name] of mapping) setRegistryName(k, name);
    return { done: pairs.length, people };
  }

  // Las personas (y lo que digitaron y sigue en planilla) con alguno de esos
  // barrios pasan al que dice mapping (llave → nombre; null: sin barrio), en
  // todas las campañas y en un solo paso por campaña. Antes, un respaldo de
  // cada campaña que se toca; si no se puede, no se cambia nada.
  // ---- Descargar / cargar la lista por Excel (Super Admin) ----
  // La lista queda igual al archivo: se agregan los que faltan, se quitan los
  // que no vienen (con sus correcciones; quienes los tienen quedan sin
  // barrio, con un respaldo antes) y los «por revisar» que vienen quedan en
  // la lista. Sin historial: solo los nombres. Las correcciones de los que se
  // quedan, se quedan.

  private listNames(input: unknown): Array<{ name: string; key: string }> {
    const raw = Array.isArray(input) ? input : [];
    if (raw.length > MAX_LIST)
      throw new BadRequestException(
        `Son ${raw.length.toLocaleString('es-CO')} barrios: máximo ${MAX_LIST.toLocaleString('es-CO')}`,
      );
    const byKey = new Map<string, string>();
    for (const value of raw) {
      const name = neighborhoodName(
        typeof value === 'string' || typeof value === 'number' ? value : '',
      );
      const key = neighborhoodKey(name);
      if (name && key && !byKey.has(key)) byKey.set(key, name);
    }
    if (byKey.size === 0)
      throw new BadRequestException(
        'El archivo no trae barrios: van en una columna BARRIO',
      );
    return [...byKey].map(([key, name]) => ({ key, name }));
  }

  // Cómo quedaría la lista con ese archivo (no cambia nada)
  async replacePlan(input: unknown) {
    const wanted = this.listNames(input);
    const wantedKeys = new Set(wanted.map((w) => w.key));
    const rows = await this.repo.find();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const usage = await this.usage();
    // Las correcciones de cada uno, juntadas una vez (antes se recorría la lista entera por cada barrio: con 40 mil,
    // 18 s sin atender a nadie; hallazgo n.º 172)
    const aliasesOf = new Map<number, Neighborhood[]>();
    for (const a of rows) {
      if (a.status !== 'alias' || !a.aliasOf) continue;
      const list = aliasesOf.get(a.aliasOf);
      if (list) list.push(a);
      else aliasesOf.set(a.aliasOf, [a]);
    }
    const peopleOf = (r: Neighborhood) =>
      [r, ...(aliasesOf.get(r.id) ?? [])]
        .map((x) => usage.get(x.key)?.total ?? 0)
        .reduce((a, b) => a + b, 0);
    const add = wanted.filter((w) => {
      const row = byKey.get(w.key);
      return !row || row.status === 'alias';
    });
    const remove = rows
      .filter((r) => r.status !== 'alias' && !wantedKeys.has(r.key))
      .map((r) => ({ id: r.id, name: r.name, people: peopleOf(r) }))
      .sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
    return {
      total: wanted.length,
      keep: wanted.length - add.length,
      add: add.map((a) => a.name),
      remove,
    };
  }

  // keepUsed: los que no vienen pero alguien tiene, se quedan en la lista
  async replace(input: unknown, keepUsed: unknown, by: string) {
    const wanted = this.listNames(input);
    const plan = await this.replacePlan(wanted.map((w) => w.name));
    const removing = plan.remove.filter((r) => !keepUsed || r.people === 0);
    let people = 0;
    for (let i = 0; i < removing.length; i += MAX_BULK) {
      const part = removing.slice(i, i + MAX_BULK).map((r) => r.id);
      people += (await this.bulkRemove(part, by)).people;
    }
    const rows = await this.repo.find();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const toInsert: Array<Partial<Neighborhood>> = [];
    const nowOk: number[] = [];
    for (const w of wanted) {
      const row = byKey.get(w.key);
      if (!row)
        toInsert.push({
          name: w.name,
          key: w.key,
          status: 'ok',
          source: 'admin',
          createdBy: by,
        });
      // Una corrección que ahora viene como barrio: queda como uno más de la lista
      else if (row.status === 'alias')
        await this.repo.update(row.id, {
          name: w.name,
          status: 'ok',
          aliasOf: null,
        });
      else if (row.status === 'new') nowOk.push(row.id);
    }
    // Los «por revisar» que vienen en el archivo, de una vez por partes (no uno por uno; n.º 172)
    for (const part of inParts(nowOk))
      await this.repo.update({ id: In(part) }, { status: 'ok' });
    for (let i = 0; i < toInsert.length; i += 1000)
      await this.repo
        .createQueryBuilder()
        .insert()
        .values(toInsert.slice(i, i + 1000))
        .orIgnore()
        .execute();
    await this.refresh();
    this.logger.log(
      `Lista cargada por ${by}: ${wanted.length} barrios, ${plan.add.length} nuevos, ${removing.length} quitados (${people} personas sin barrio)`,
    );
    return {
      total: wanted.length,
      added: plan.add.length,
      removed: removing.length,
      kept: plan.remove.length - removing.length,
      people,
    };
  }

  private async relabelPeople(
    keys: string[],
    value: string | null,
    reason: string,
    by: string,
  ): Promise<number> {
    return this.relabel(new Map(keys.map((k) => [k, value])), reason, by);
  }

  private async relabel(
    mapping: Map<string, string | null>,
    reason: string,
    by: string,
  ): Promise<number> {
    const keys = [...mapping.keys()];
    const values = [...mapping.values()];
    const campaigns: Array<{ id: number; people: number }> = [];
    for (const c of this.tenancy.listCampaigns()) {
      const s = schemaFor(c.id);
      const [{ people, drafts }] = (await this.main.query(
        `SELECT (SELECT count(*)::int FROM "${s}".persons WHERE neighborhood IS NOT NULL AND ${KEY} = ANY($1)) AS people,
                (SELECT count(*)::int FROM "${s}".digitizer_drafts WHERE pending AND neighborhood IS NOT NULL AND ${KEY} = ANY($1)) AS drafts`,
        [keys],
      )) as Array<{ people: number; drafts: number }>;
      if (people > 0 || drafts > 0) campaigns.push({ id: c.id, people });
    }
    for (const c of campaigns)
      if (c.people > 0) await this.backups.beforeAction(c.id, reason, by);
    const pairs = `(SELECT unnest($1::text[]) AS key, unnest($2::text[]) AS value) v`;
    let total = 0;
    for (const c of campaigns) {
      const s = schemaFor(c.id);
      await this.main.transaction(async (m) => {
        await m.query(
          `UPDATE "${s}".persons p SET neighborhood = v.value FROM ${pairs}
            WHERE p.neighborhood IS NOT NULL AND ${neighborhoodKeySql('p.neighborhood')} = v.key AND p.neighborhood IS DISTINCT FROM v.value`,
          [keys, values],
        );
        await m.query(
          `UPDATE "${s}".digitizer_drafts d SET neighborhood = v.value FROM ${pairs}
            WHERE d.pending AND d.neighborhood IS NOT NULL AND ${neighborhoodKeySql('d.neighborhood')} = v.key AND d.neighborhood IS DISTINCT FROM v.value`,
          [keys, values],
        );
      });
      total += c.people;
      this.logger.log(
        `${reason}: campaña ${c.id}, ${c.people} personas (por ${by})`,
      );
    }
    return total;
  }
}
