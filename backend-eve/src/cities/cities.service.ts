import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import { BackupsService } from '../backups/backups.service.js';
import { isOfficialMunicipality, loadAddedMunicipalities, municipalityKey, officialMunicipality } from '../shared/municipalities.js';
import { AddedMunicipality } from './added-municipality.entity.js';
import { addedCityName, cityReview, knownCityFixes, pendingCities, type CityReview } from './city-review.js';

// Super Admin › Barrios y ciudades › Ciudades. La lista de municipios es fija
// (viene en el código, ver shared/municipalities.ts) y solo el Super Admin le
// agrega ciudades; nadie más. Aquí:
// - «Por revisar»: lo escrito que no es de la lista, en todas las campañas
//   (lo de antes, o lo poco que se cuela: un celular con una versión vieja).
//   Se corrige en todas a la vez, con un respaldo antes de cada campaña que
//   cambia, y también en las planillas que esperan revisión (modo planilla).
// - Las agregadas: cuentan igual que las de la lista en todas partes. El
//   servidor puede correr en varias réplicas: cada una refresca la lista en
//   memoria cada minuto (igual que los barrios).

const REFRESH_MS = 60_000;
// El número de la pestaña: contar recorre todas las personas de todas las
// campañas, así que se guarda unos minutos (y se borra al corregir)
const SUMMARY_MS = 5 * 60_000;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

@Injectable()
export class CitiesService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Ciudades');
  private timer: NodeJS.Timeout | null = null;
  private summaryCache: { pending: number; at: number } | null = null;

  constructor(
    @InjectRepository(AddedMunicipality)
    private readonly repo: Repository<AddedMunicipality>,
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
    private readonly backups: BackupsService,
  ) {}

  onApplicationBootstrap(): void {
    void this.refresh().catch((err) => this.logger.error(`Al arrancar: ${errorText(err)}`));
    this.timer = setInterval(() => {
      void this.refresh().catch((err) => this.logger.warn(`No se pudo refrescar la lista: ${errorText(err)}`));
    }, REFRESH_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // Las agregadas, en memoria (ver loadAddedMunicipalities)
  async refresh(): Promise<AddedMunicipality[]> {
    const rows = await this.repo.find({ order: { name: 'ASC' } });
    loadAddedMunicipalities(rows.map((r) => r.name));
    return rows;
  }

  // Cuántas personas tienen cada ciudad escrita, campaña por campaña (una
  // consulta agrupada por campaña)
  private async usage(): Promise<Array<{ campaignId: number; value: string; people: number }>> {
    const out: Array<{ campaignId: number; value: string; people: number }> = [];
    for (const c of this.tenancy.listCampaigns()) {
      const rows = (await this.main.query(
        `SELECT municipality AS value, count(*)::int AS people FROM "${schemaFor(c.id)}".persons
          WHERE municipality IS NOT NULL AND btrim(municipality) <> '' GROUP BY municipality`,
      )) as Array<{ value: string; people: number }>;
      for (const r of rows) out.push({ campaignId: c.id, value: r.value, people: r.people });
    }
    return out;
  }

  private campaignName = (id: number) => this.tenancy.findCampaign(id)?.name ?? `Campaña ${id}`;

  async review(): Promise<
    CityReview & { added: Array<{ id: number; name: string; people: number; createdBy: string | null; createdAt: Date }> }
  > {
    const rows = await this.refresh();
    const usage = await this.usage();
    const review = await cityReview(usage, this.campaignName);
    this.summaryCache = { pending: review.total, at: Date.now() };
    const people = new Map<string, number>();
    for (const u of usage) people.set(u.value, (people.get(u.value) ?? 0) + u.people);
    return {
      ...review,
      added: rows.map((r) => ({ id: r.id, name: r.name, people: people.get(r.name) ?? 0, createdBy: r.createdBy, createdAt: r.createdAt })),
    };
  }

  // Para el número de la pestaña: solo cuenta (sin sugerencias)
  async summary(): Promise<{ pending: number }> {
    if (this.summaryCache && Date.now() - this.summaryCache.at < SUMMARY_MS) return { pending: this.summaryCache.pending };
    await this.refresh();
    const pending = pendingCities((await this.usage()).map((u) => u.value));
    this.summaryCache = { pending, at: Date.now() };
    return { pending };
  }

  // Cambiar lo escrito (from) por una de la lista (o sin ciudad: null) en todas
  // las campañas: las personas y lo que espera en las planillas de los digitadores
  private async relabel(mapping: Map<string, string | null>, reason: string, by: string): Promise<number> {
    const from = [...mapping.keys()];
    const to = [...mapping.values()];
    const campaigns: Array<{ id: number; people: number }> = [];
    for (const c of this.tenancy.listCampaigns()) {
      const s = schemaFor(c.id);
      const [{ people, drafts }] = (await this.main.query(
        `SELECT (SELECT count(*)::int FROM "${s}".persons WHERE municipality = ANY($1)) AS people,
                (SELECT count(*)::int FROM "${s}".digitizer_drafts WHERE pending AND municipality = ANY($1)) AS drafts`,
        [from],
      )) as Array<{ people: number; drafts: number }>;
      if (people > 0 || drafts > 0) campaigns.push({ id: c.id, people });
    }
    for (const c of campaigns) if (c.people > 0) await this.backups.beforeAction(c.id, reason, by);
    const pairs = `(SELECT unnest($1::text[]) AS value, unnest($2::text[]) AS name) v`;
    let total = 0;
    for (const c of campaigns) {
      const s = schemaFor(c.id);
      await this.main.transaction(async (m) => {
        await m.query(`UPDATE "${s}".persons p SET municipality = v.name FROM ${pairs} WHERE p.municipality = v.value`, [from, to]);
        await m.query(`UPDATE "${s}".digitizer_drafts d SET municipality = v.name FROM ${pairs} WHERE d.pending AND d.municipality = v.value`, [from, to]);
      });
      total += c.people;
      this.logger.log(`${reason}: campaña ${c.id}, ${c.people} personas (por ${by})`);
    }
    this.summaryCache = null;
    return total;
  }

  // «Corregir a…» / «Dejar sin ciudad»
  async fix(fromInput: unknown, toInput: unknown, by: string): Promise<{ updated: number }> {
    const from = typeof fromInput === 'string' ? fromInput : '';
    if (!from.trim()) throw new BadRequestException('Falta la ciudad a corregir');
    const to = toInput ?? null;
    if (to !== null && !(typeof to === 'string' && isOfficialMunicipality(to))) throw new BadRequestException('Escoge una ciudad de la lista');
    const updated = await this.relabel(new Map([[from, to as string | null]]), `Ciudades: «${from}» → ${to ?? 'sin ciudad'}`, by);
    return { updated };
  }

  // Las que son la misma ciudad escrita distinto («BOGOTA», «Cartagena»), todas de una vez
  async fixKnown(by: string): Promise<{ updated: number; cities: number }> {
    await this.refresh();
    const known = await knownCityFixes((await this.usage()).map((u) => u.value));
    if (known.size === 0) return { updated: 0, cities: 0 };
    const updated = await this.relabel(known, `Ciudades: ${known.size === 1 ? 'una escrita distinto' : `${known.size} escritas distinto`}`, by);
    return { updated, cities: known.size };
  }

  // Solo el Super Admin agrega ciudades a la lista
  async add(input: unknown, by: string): Promise<{ id: number; name: string }> {
    const name = addedCityName(input);
    const key = municipalityKey(name);
    if (key.length < 2) throw new BadRequestException('Escribe el nombre de la ciudad');
    if (name.length > 80) throw new BadRequestException('El nombre es muy largo (máximo 80 letras)');
    const already = officialMunicipality(name);
    if (already) throw new BadRequestException(already === name ? `«${name}» ya está en la lista` : `Ya está en la lista como «${already}»`);
    const saved = await this.repo.save(this.repo.create({ name, key, createdBy: by }));
    await this.refresh();
    this.summaryCache = null;
    this.logger.log(`Ciudad agregada: «${name}» (por ${by})`);
    return { id: saved.id, name: saved.name };
  }

  // Quitarla de la lista: las personas que la tienen no cambian (quedan por revisar)
  async remove(id: number, by: string): Promise<{ removed: string }> {
    const row = await this.repo.findOneBy({ id });
    if (!row) throw new NotFoundException('Esa ciudad ya no está en la lista');
    await this.repo.delete(row.id);
    await this.refresh();
    this.summaryCache = null;
    this.logger.log(`Ciudad quitada de la lista: «${row.name}» (por ${by})`);
    return { removed: row.name };
  }
}
