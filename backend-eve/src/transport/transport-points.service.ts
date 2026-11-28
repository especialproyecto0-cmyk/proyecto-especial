import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransportPoint } from './transport.entities.js';
import { cleanPointInput, isErr } from './transport.rules.js';
import { namedParams, normText, wordsCondition } from '../people/person-search.js';

// Los puntos de transporte de toda la plataforma (ver docs/adr/0005): los
// crea y edita el Super Admin. Las campañas solo los escogen.

const PAGE = 100;
// «Ver en el mapa» del Super Admin: todos los de la búsqueda de una vez. Son cientos por
// ciudad; con tope por si acaso (la pantalla avisa si quedaron por fuera).
export const MAP_MAX = 5000;

export interface PointView {
  id: number;
  city: string;
  name: string;
  address: string;
  zone: string | null;
  lat: number | null;
  lng: number | null;
  active: boolean;
}

export const pointView = (p: TransportPoint): PointView => ({
  id: p.id,
  city: p.city,
  name: p.name,
  address: p.address,
  zone: p.zone,
  lat: p.lat,
  lng: p.lng,
  active: p.active,
});

@Injectable()
export class TransportPointsService {
  constructor(@InjectRepository(TransportPoint) private readonly points: Repository<TransportPoint>) {}

  // Buscar por nombre, dirección o localidad, por ciudad y activos o no (la lista y el mapa)
  private filtered(query: { q?: unknown; city?: unknown; active?: unknown }) {
    const q = typeof query.q === 'string' ? query.q.trim() : '';
    const city = typeof query.city === 'string' ? query.city.trim().toUpperCase() : '';
    const qb = this.points.createQueryBuilder('p');
    if (city) qb.andWhere('p.city = :city', { city });
    if (query.active === 'true') qb.andWhere('p.active = true');
    if (query.active === 'false') qb.andWhere('p.active = false');
    // Palabra por palabra y sin tildes, en el nombre, la dirección o la localidad (ver person-search.ts)
    const { add, params } = namedParams();
    const search = wordsCondition(normText('p.name', 'p.address', 'p.zone'), q, add);
    if (search) qb.andWhere(search, params);
    return qb.orderBy('p.city').addOrderBy('p.name');
  }

  // La lista, de a PAGE
  async list(query: { q?: unknown; city?: unknown; active?: unknown; offset?: unknown } = {}) {
    const offset = Math.max(0, Number(query.offset) || 0);
    const [rows, total] = await this.filtered(query).skip(offset).take(PAGE).getManyAndCount();
    // Con el centro de los ubicados de cada ciudad, para que el mapa de «Nuevo punto»
    // arranque ahí (la mediana: uno mal puesto no lo corre; null si no hay ubicados)
    const cities: Array<{ city: string; count: number; lat: number | null; lng: number | null }> = await this.points.query(
      `SELECT city, count(*)::int AS count,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY lat) AS lat,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY lng) AS lng
         FROM transport_points GROUP BY city ORDER BY city`,
    );
    return { points: rows.map(pointView), total, offset, pageSize: PAGE, cities };
  }

  // «Ver en el mapa» (punto 46): los de la misma búsqueda de la lista, todos de una vez
  async forMap(query: { q?: unknown; city?: unknown; active?: unknown } = {}) {
    const [rows, total] = await this.filtered(query).take(MAP_MAX).getManyAndCount();
    return { points: rows.map(pointView), total, max: MAP_MAX };
  }

  async create(input: unknown) {
    const clean = cleanPointInput(input);
    if (isErr(clean)) throw new BadRequestException(clean.error);
    await this.assertNotRepeated(clean.city, clean.name);
    const saved = await this.points.save(this.points.create({ ...clean, active: true }));
    return pointView(saved);
  }

  async update(id: number, input: unknown) {
    const point = await this.one(id);
    const clean = cleanPointInput(input);
    if (isErr(clean)) throw new BadRequestException(clean.error);
    await this.assertNotRepeated(clean.city, clean.name, id);
    Object.assign(point, clean);
    return pointView(await this.points.save(point));
  }

  // Desactivar: deja de salir para escoger; las campañas que ya lo usan lo siguen viendo
  async setActive(id: number, active: boolean) {
    const point = await this.one(id);
    point.active = active;
    return pointView(await this.points.save(point));
  }

  // Los de una lista de ids (los que usa una campaña), activos o no
  async byIds(ids: number[]): Promise<Map<number, PointView>> {
    if (ids.length === 0) return new Map();
    const rows = await this.points.createQueryBuilder('p').where('p.id IN (:...ids)', { ids }).getMany();
    return new Map(rows.map((p) => [p.id, pointView(p)]));
  }

  async one(id: number) {
    const point = Number.isInteger(id) && id > 0 ? await this.points.findOneBy({ id }) : null;
    if (!point) throw new NotFoundException('Ese punto ya no está');
    return point;
  }

  private async assertNotRepeated(city: string, name: string, exceptId?: number) {
    const same: Array<{ id: number }> = await this.points.query(
      `SELECT id FROM transport_points WHERE city = $1 AND public.eve_norm(name) = public.eve_norm($2) LIMIT 2`,
      [city, name],
    );
    if (same.some((p) => p.id !== exceptId)) throw new BadRequestException(`Ya hay un punto «${name}» en ${city}`);
  }
}
