import { Injectable, Optional, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { distanceMeters, NEEDS_GEOCODING_SQL, onlyFormatChanged } from '../shared/google-geocoding.util.js';
import { geocodeBatch, stopCode, stopFromProgress, tallyText } from '../shared/geocode-batch.js';
import { normalizeAddress } from '../scripts/normalize-address.js';
import { InMemoryJobs, Jobs, PlatformJobs } from '../jobs/platform-jobs.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { sumInParts } from '../shared/in-parts.js';

export type TransportScope = 'leader' | 'coordinator';

export interface TransportRow {
  personCedula: string;
  name: string;
  address: string | null;
  neighborhood: string | null;
  municipality: string | null;
  homeGeocoded: boolean;
  votingPlace: string | null;
  votingAddress: string | null;
  votingPlaceGeocoded: boolean;
  distanceMeters: number | null;
  // Solo tienen sentido cuando scope es "coordinator" (con scope "leader" es
  // siempre el mismo) — el frontend los usa para el filtro y el diagrama por Líder.
  leaderCedula: string;
  leaderName: string;
}

export interface GeocodeStatus {
  total: number;
  geocoded: number;
  pending: number;
  failed: number;
  running: boolean;
  // Si la última corrida se detuvo (clave o cupo de Google), por qué
  problem: string | null;
}

function fullName(person: { firstName: string; lastName: string } | null | undefined): string {
  if (!person) return '—';
  return `${person.firstName} ${person.lastName}`.trim();
}

// Piloto de "¿necesita transporte?": compara la casa de cada Afiliado contra
// su puesto de votación (ya geocodificado por geocode-puestos.ts) y calcula
// la distancia en línea recta. A propósito NO corre sobre todos los
// afiliados de una — se pide siempre un Líder o Coordinador puntual, para que
// el Admin controle cuántas llamadas a la API de Google Maps se hacen.
@Injectable()
export class TransportService {
  constructor(
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @Optional() platformJobs?: PlatformJobs,
  ) {
    this.jobs = platformJobs ?? new InMemoryJobs();
  }

  // Si hay una corrida en curso: en la base, una por campaña (ver
  // PlatformJobs), para que con varios servidores no arranquen dos a la vez.
  // Si el servidor se cae a mitad, el siguiente clic en "Calcular" (pasados
  // 5 minutos) retoma lo que quede pendiente.
  private readonly jobs: Jobs;
  private jobKey(): string {
    return `geocode-transport:${tenantStorage.getStore()?.campaignId ?? 0}`;
  }

  private validateScope(scope: TransportScope): void {
    if (scope !== 'leader' && scope !== 'coordinator') {
      throw new BadRequestException('scope debe ser "leader" o "coordinator"');
    }
  }

  // Para getGeocodeStatus/retryFailedGeocodes/runGeocoding, que solo necesitan
  // el join de Líder para FILTRAR (cuando scope es "coordinator"), sin traer sus datos.
  private scopedQuery(scope: TransportScope, cedula: string): SelectQueryBuilder<Affiliate> {
    this.validateScope(scope);

    const qb = this.affiliatesRepository.createQueryBuilder('a').innerJoin('a.leader', 'l');
    if (scope === 'leader') {
      qb.where('a.leaderCedula = :cedula', { cedula });
    } else {
      qb.where('l.coordinatorCedula = :cedula', { cedula });
    }
    return qb;
  }

  async getTransportReport(scope: TransportScope, cedula: string): Promise<TransportRow[]> {
    this.validateScope(scope);

    // Aparte de scopedQuery() porque este SÍ necesita los datos del Líder
    // (nombre) para cada fila, no solo usarlo para filtrar.
    const qb = this.affiliatesRepository
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.person', 'p')
      .innerJoinAndSelect('a.leader', 'leader')
      .innerJoinAndSelect('leader.person', 'leaderPerson')
      .leftJoinAndSelect('a.votingPlaceRef', 'vp');

    if (scope === 'leader') {
      qb.where('a.leaderCedula = :cedula', { cedula });
    } else {
      qb.where('leader.coordinatorCedula = :cedula', { cedula });
    }

    const affiliates = await qb.orderBy('leaderPerson.firstName', 'ASC').addOrderBy('p.firstName', 'ASC').addOrderBy('p.lastName', 'ASC').getMany();

    return affiliates.map((a) => {
      const home = a.person.lat != null && a.person.lng != null ? { lat: a.person.lat, lng: a.person.lng } : null;
      const votingPoint =
        a.votingPlaceRef?.lat != null && a.votingPlaceRef?.lng != null
          ? { lat: a.votingPlaceRef.lat, lng: a.votingPlaceRef.lng }
          : null;

      return {
        personCedula: a.personCedula,
        name: fullName(a.person),
        address: a.person.address ?? null,
        neighborhood: a.person.neighborhood ?? null,
        municipality: a.person.municipality ?? null,
        homeGeocoded: home !== null,
        votingPlace: a.votingPlace ?? null,
        votingAddress: a.votingAddress ?? null,
        votingPlaceGeocoded: votingPoint !== null,
        distanceMeters: home && votingPoint ? distanceMeters(home.lat, home.lng, votingPoint.lat, votingPoint.lng) : null,
        leaderCedula: a.leaderCedula,
        leaderName: fullName(a.leader.person),
      };
    });
  }

  // "running" es el estado REAL de la corrida (ver PlatformJobs) — "pending > 0" NO
  // significa que algo esté corriendo ahora mismo, solo que faltan
  // direcciones por intentar (mismo criterio que Pedagogía).
  async getGeocodeStatus(scope: TransportScope, cedula: string): Promise<GeocodeStatus> {
    // Primero si sigue corriendo: si ya terminó, los conteos de abajo son los finales
    const job = await this.jobs.status(this.jobKey());
    const withAddress = this.scopedQuery(scope, cedula)
      .innerJoin('a.person', 'p')
      .andWhere('p.address IS NOT NULL')
      .andWhere("p.address != ''");

    const total = await withAddress.getCount();
    // "pending" incluye tanto los que nunca se han intentado como los que
    // cambiaron de dirección DESPUÉS del último intento (ver NEEDS_GEOCODING_SQL)
    // — esos últimos se vuelven a tomar solos en el próximo "Calcular", sin
    // que haga falta "Reintentar fallidos".
    const pending = await withAddress.clone().andWhere(NEEDS_GEOCODING_SQL).getCount();
    const geocoded = await withAddress.clone().andWhere(`NOT ${NEEDS_GEOCODING_SQL}`).andWhere('p.lat IS NOT NULL').getCount();
    // Ya se intentaron CON LA DIRECCIÓN ACTUAL y no dieron coordenadas — no se
    // vuelven a tocar solas (para no martillar direcciones que de verdad no
    // existen), pero si la falla fue nuestra (ej. la API mal configurada) sí
    // se puede reintentar a propósito con retryFailedGeocodes().
    const failed = await withAddress.clone().andWhere(`NOT ${NEEDS_GEOCODING_SQL}`).andWhere('p.lat IS NULL').getCount();

    return { total, geocoded, pending, failed, running: job.running, problem: job.running ? null : stopFromProgress(job.progress) };
  }

  async retryFailedGeocodes(scope: TransportScope, cedula: string): Promise<{ reset: number }> {
    const rows = await this.scopedQuery(scope, cedula)
      .innerJoin('a.person', 'p')
      .select('a.personCedula', 'personCedula')
      .andWhere('p.address IS NOT NULL')
      .andWhere("p.address != ''")
      .andWhere('p.lat IS NULL')
      .andWhere(`NOT ${NEEDS_GEOCODING_SQL}`)
      .getRawMany<{ personCedula: string }>();

    const cedulas = rows.map((r) => r.personCedula);
    if (cedulas.length === 0) return { reset: 0 };

    // Por partes: en una campaña grande pueden ser más de las que caben en una consulta
    await sumInParts(cedulas, async (part) => (await this.peopleRepository.update({ cedula: In(part) }, { geocodedAt: null }))?.affected);
    return { reset: cedulas.length };
  }

  // Arranca (si no hay una corrida en curso) la geocodificación de los
  // Afiliados de este Líder/Coordinador con dirección que nunca se han
  // intentado — no se espera aquí, el endpoint responde de una vez y el
  // Admin consulta el progreso con getGeocodeStatus().
  async startGeocoding(scope: TransportScope, cedula: string): Promise<{ started: boolean }> {
    const key = this.jobKey();
    if (!(await this.jobs.tryStart(key))) {
      console.warn('Transporte: ya hay una corrida en curso, se ignora este clic.');
      return { started: false };
    }

    // Sin cédulas ni direcciones en los registros: son datos personales
    console.warn(`Transporte: arrancando geocodificación (por ${scope === 'leader' ? 'líder' : 'coordinador'})`);
    this.jobs.runApart(key, 'Transporte', async () => {
      await this.runGeocoding(key, scope, cedula);
      console.warn('Transporte: terminó.');
    });
    return { started: true };
  }

  private async runGeocoding(key: string, scope: TransportScope, cedula: string): Promise<void> {
    const affiliates = await this.scopedQuery(scope, cedula)
      .innerJoinAndSelect('a.person', 'p')
      .andWhere('p.address IS NOT NULL')
      .andWhere("p.address != ''")
      .andWhere(NEEDS_GEOCODING_SQL)
      .getMany();

    console.warn(`Transporte: encontró ${affiliates.length} afiliado(s) por intentar.`);

    const tally = await geocodeBatch(
      affiliates.map((a) => ({
        cedula: a.personCedula,
        address: a.person.address,
        // normalizeAddress() SOLO transforma lo que se le manda a Google a
        // geocodificar (ej. "CRA 8E #36B-75 TORRE 3" -> "Carrera 8E 36B-75")
        // — nunca toca lo que queda guardado en persons.address, que sigue
        // completo tal cual se subió (torre/piso/apto incluido) para que lo
        // vean los informes.
        query: [normalizeAddress(a.person.address), a.person.neighborhood, a.person.municipality, 'Colombia'].filter(Boolean).join(', '),
        formatOnly: onlyFormatChanged(a.person),
      })),
      {
        coords: (t, coords) =>
          this.peopleRepository
            .update({ cedula: t.cedula }, { lat: coords?.lat ?? null, lng: coords?.lng ?? null, geocodedAt: new Date(), geocodedAddress: t.address })
            .then(() => undefined),
        formatOnly: (t) => this.peopleRepository.update({ cedula: t.cedula }, { geocodedAddress: t.address }).then(() => undefined),
      },
    );
    // La pantalla muestra por qué se detuvo (ver getGeocodeStatus)
    if (tally.stoppedBy) await this.jobs.progress(key, { stoppedBy: stopCode(tally.stoppedBy) });
    // Solo cuántos, nunca a quién ni dónde (ver google-geocoding.util.ts)
    console.warn(`Transporte: ${tallyText(tally)}`);
  }
}
