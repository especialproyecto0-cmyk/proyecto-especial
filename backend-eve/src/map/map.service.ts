import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { LEADERS_ONLY_NAME_MESSAGE } from '../affiliates/affiliates.service.js';
import { toMapAffiliate, AffiliateSqlRow, MapAffiliate, MapPlaceSummary, MapResponse, UnlocatedPlace } from './map-rows.js';
import { resolveMapScope, scopeFilter, MapUser, MapQuery } from './map-scope.js';

export interface ExportRow {
  Puesto: string;
  Direccion: string;
  Municipio: string;
  Mesa: number | string;
  Cedula: string;
  Nombres: string;
  Apellidos: string;
  Telefono: string;
  Lider: string;
  Coordinador: string;
  'Estado foto': string;
  Cubierto: string;
}

export type UnlocatedKind = 'noCensus' | 'noCoordinates';

const MAX_PAGE = 500;

// La mesa vive en affiliates.votingTable (texto, lo deja el cruce de CensusService).
// El regex evita reventar si el texto no es un número.
const MESA_SQL = `CASE WHEN a."votingTable" ~ '^[0-9]+$' THEN a."votingTable"::int END`;

// Líder y coordinador de cada afiliado, con sus nombres. Se usa igual en el detalle
// de un puesto, en las listas de sin ubicar y en el export.
const AFFILIATE_JOINS = `
  JOIN persons p ON p.cedula = a."personCedula"
  LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
  LEFT JOIN persons lp ON lp.cedula = l."personCedula"
  LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"`;

const AFFILIATE_COLUMNS = `
  a."personCedula" AS cedula, p."firstName", p."lastName", p.phone,
  ${MESA_SQL} AS mesa, a."photoStatus", a."uploadedAt",
  a."leaderCedula", lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName",
  l."coordinatorCedula", cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName"`;

@Injectable()
export class MapService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(VotingPlace)
    private readonly placesRepository: Repository<VotingPlace>,
    @InjectRepository(SystemSetting)
    private readonly settingsRepository: Repository<SystemSetting>,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.affiliatesRepository.manager.query(sql, params);
  }

  // Resuelve el alcance por rol y comprueba que un coordinador no pida un líder ajeno.
  // Con «Los líderes solo ven nombre y cédula» prendido, el líder no pide el mapa: trae el puesto y
  // la mesa de sus afiliados (y el Excel, todo). Ninguna pantalla del líder lo usa; esto cierra que
  // lo pida a mano. Vale para todas las rutas del mapa porque todas pasan por aquí.
  private async scopeFor(user: MapUser, query: MapQuery): Promise<MapQuery> {
    if (user.role === 'leader') {
      const setting = await this.settingsRepository.findOneBy({ id: 1 });
      if (setting?.leadersOnlyNameAndCedula) throw new ForbiddenException(LEADERS_ONLY_NAME_MESSAGE);
    }
    const scope = resolveMapScope(user, query);
    if (user.role === 'coordinator' && scope.leaderCedula) {
      const own = await this.leadersRepository.findOneBy({
        personCedula: scope.leaderCedula,
        coordinatorCedula: scope.coordinatorCedula,
      });
      if (!own) throw new ForbiddenException('Ese líder no pertenece a tu equipo');
    }
    return scope;
  }

  // Solo conteos por puesto: es lo único que el mapa necesita para pintar marcadores.
  // La lista de afiliados de cada puesto se pide aparte, al abrir el marcador.
  async getMap(user: MapUser, query: MapQuery): Promise<MapResponse> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const leaderJoin = filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : '';

    const places = await this.query<
      MapPlaceSummary & {
        count: string | number;
        approved: string | number;
        uploaded: string | number;
        recentUploads: string | number;
        registeredVoters: string | number | null;
      }
    >(
      `SELECT vp.key, vp.name, vp.address, vp.municipality, vp.locality, vp.lat, vp.lng, vp.precision, vp.covered,
              vp."registeredVoters",
              count(*)::int AS count,
              count(*) FILTER (WHERE a."photoStatus" = 'approved')::int AS approved,
              -- Ya tiene foto, esté aprobada, por revisar o rechazada — a diferencia
              -- de "approved", esto mide avance de SUBIDA, no de revisión.
              count(*) FILTER (WHERE a."photoStatus" != 'pending')::int AS uploaded,
              -- Para "Actividad reciente": cuántas se subieron en los últimos 30 min,
              -- así se ve en el mapa dónde está pasando algo AHORA MISMO.
              count(*) FILTER (WHERE a."uploadedAt" > NOW() - INTERVAL '30 minutes')::int AS "recentUploads"
         FROM affiliates a
         ${leaderJoin}
         JOIN voting_places vp ON vp.key = a."votingPlaceKey"
        WHERE vp.lat IS NOT NULL AND vp.lng IS NOT NULL${filter.sql}
        GROUP BY vp.key, vp.name, vp.address, vp.municipality, vp.locality, vp.lat, vp.lng, vp.precision, vp.covered, vp."registeredVoters"
        ORDER BY count(*) DESC`,
      filter.params,
    );

    const [counts] = await this.query<{ total: number; located: number; noCensus: number; noCoordinates: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE vp.lat IS NOT NULL AND vp.lng IS NOT NULL)::int AS located,
              count(*) FILTER (WHERE vp.key IS NULL)::int AS "noCensus",
              count(*) FILTER (WHERE vp.key IS NOT NULL AND (vp.lat IS NULL OR vp.lng IS NULL))::int AS "noCoordinates"
         FROM affiliates a
         ${leaderJoin}
         LEFT JOIN voting_places vp ON vp.key = a."votingPlaceKey"
        WHERE true${filter.sql}`,
      filter.params,
    );

    return {
      places: places.map((p) => {
        const count = Number(p.count);
        const registeredVoters = p.registeredVoters == null ? null : Number(p.registeredVoters);
        return {
          ...p,
          count,
          approved: Number(p.approved),
          uploaded: Number(p.uploaded),
          recentUploads: Number(p.recentUploads),
          covered: !!p.covered,
          registeredVoters,
          coveragePercent: registeredVoters ? Math.round((count / registeredVoters) * 1000) / 10 : null,
        };
      }),
      unlocated: { noCensus: counts.noCensus, noCoordinates: counts.noCoordinates },
      summary: {
        total: counts.total,
        located: counts.located,
        noCensus: counts.noCensus,
        noCoordinates: counts.noCoordinates,
        places: places.length,
        covered: places.filter((p) => p.covered).length,
      },
    };
  }

  // Los afiliados de UN puesto — lo que se carga al abrir un marcador.
  async affiliatesAtPlace(user: MapUser, query: MapQuery, key: string): Promise<MapAffiliate[]> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope, 1);

    const rows = await this.query<AffiliateSqlRow>(
      `SELECT ${AFFILIATE_COLUMNS}
         FROM affiliates a
         ${AFFILIATE_JOINS}
        WHERE a."votingPlaceKey" = $1${filter.sql}
        ORDER BY ${MESA_SQL} NULLS LAST, p."lastName", p."firstName"`,
      [key, ...filter.params],
    );
    return rows.map(toMapAffiliate);
  }

  // Las últimas fotos subidas — para el panel de "Actividad en vivo" del mapa
  // (el panel lo consulta cada pocos segundos). Mismo alcance por rol que el
  // resto del mapa: un líder solo ve las suyas, un coordinador las de su equipo.
  async getRecentPhotoUploads(user: MapUser, query: MapQuery, limit: number): Promise<MapAffiliate[]> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const page = Math.min(Math.max(limit, 1), 50);

    const rows = await this.query<AffiliateSqlRow>(
      `SELECT ${AFFILIATE_COLUMNS}
         FROM affiliates a
         ${AFFILIATE_JOINS}
        WHERE a."uploadedAt" IS NOT NULL${filter.sql}
        ORDER BY a."uploadedAt" DESC
        LIMIT ${page}`,
      filter.params,
    );
    return rows.map(toMapAffiliate);
  }

  // Los que no se pueden pintar, por página: sin cruce en el censo, o con puesto
  // pero sin coordenadas. Se piden solo al desplegar ese panel.
  async unlocatedAffiliates(
    user: MapUser,
    query: MapQuery,
    kind: UnlocatedKind,
    limit: number,
    offset: number,
  ): Promise<{ affiliates: Array<MapAffiliate & { place?: UnlocatedPlace }>; total: number }> {
    if (kind !== 'noCensus' && kind !== 'noCoordinates') {
      throw new BadRequestException('kind debe ser noCensus o noCoordinates');
    }
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const where =
      kind === 'noCensus'
        ? 'vp.key IS NULL'
        : 'vp.key IS NOT NULL AND (vp.lat IS NULL OR vp.lng IS NULL)';

    const [{ total }] = await this.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM affiliates a
         ${filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : ''}
         LEFT JOIN voting_places vp ON vp.key = a."votingPlaceKey"
        WHERE ${where}${filter.sql}`,
      filter.params,
    );

    const page = Math.min(Math.max(limit, 1), MAX_PAGE);
    const rows = await this.query<AffiliateSqlRow & { placeKey: string | null; placeName: string | null; placeAddress: string | null; placeMunicipality: string | null }>(
      `SELECT ${AFFILIATE_COLUMNS},
              vp.key AS "placeKey", vp.name AS "placeName", vp.address AS "placeAddress", vp.municipality AS "placeMunicipality"
         FROM affiliates a
         ${AFFILIATE_JOINS}
         LEFT JOIN voting_places vp ON vp.key = a."votingPlaceKey"
        WHERE ${where}${filter.sql}
        ORDER BY p."lastName", p."firstName"
        LIMIT ${page} OFFSET ${Math.max(offset, 0)}`,
      filter.params,
    );

    return {
      total,
      affiliates: rows.map((r) => {
        const affiliate = toMapAffiliate(r);
        if (kind === 'noCensus' || !r.placeKey) return affiliate;
        return {
          ...affiliate,
          place: {
            key: r.placeKey,
            name: r.placeName ?? '',
            address: r.placeAddress ?? '',
            municipality: r.placeMunicipality ?? '',
            count: 0,
          },
        };
      }),
    };
  }

  // El Excel sí lleva TODAS las filas — es una descarga, no una pantalla. Va por su
  // propia consulta plana para no atar el peso del mapa al del export.
  async buildExportRows(user: MapUser, query: MapQuery): Promise<ExportRow[]> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);

    const rows = await this.query<AffiliateSqlRow & {
      placeName: string | null;
      placeAddress: string | null;
      placeMunicipality: string | null;
      covered: boolean | null;
      lat: number | null;
    }>(
      `SELECT ${AFFILIATE_COLUMNS},
              vp.name AS "placeName", vp.address AS "placeAddress", vp.municipality AS "placeMunicipality",
              vp.covered, vp.lat
         FROM affiliates a
         ${AFFILIATE_JOINS}
         LEFT JOIN voting_places vp ON vp.key = a."votingPlaceKey"
        WHERE true${filter.sql}
        ORDER BY vp.lat IS NULL, vp.name NULLS LAST, ${MESA_SQL} NULLS LAST, p."lastName"`,
      filter.params,
    );

    return rows.map((r) => {
      const a = toMapAffiliate(r);
      return {
        Puesto: r.placeName ?? 'SIN CRUCE EN CENSO',
        Direccion: r.placeAddress ?? '',
        Municipio: r.placeMunicipality ?? '',
        Mesa: a.mesa ?? '',
        Cedula: a.cedula,
        Nombres: a.firstName,
        Apellidos: a.lastName,
        Telefono: a.phone ?? '',
        Lider: a.leader?.name ?? '',
        Coordinador: a.coordinator?.name ?? '',
        'Estado foto': a.photoStatus,
        Cubierto: r.covered ? 'Sí' : 'No',
      };
    });
  }

  async setCovered(key: string, covered: boolean): Promise<VotingPlace> {
    const place = await this.placesRepository.findOneBy({ key });
    if (!place) throw new BadRequestException(`No existe el puesto ${key}`);
    place.covered = covered;
    return this.placesRepository.save(place);
  }
}
