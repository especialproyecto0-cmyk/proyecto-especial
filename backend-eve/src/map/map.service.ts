import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { LEADERS_ONLY_NAME_MESSAGE } from '../affiliates/affiliates.service.js';
import {
  APPROXIMATE_PLACE,
  toMapAffiliate,
  toMapResponse,
  toPlaceSummary,
  AffiliateSqlRow,
  MapAffiliate,
  MapPlaceSummary,
  MapResponse,
  PlaceCountRow,
  UnlocatedPlace,
} from './map-rows.js';
import { readInParts, sumInParts } from '../shared/in-parts.js';
import type { XlsxColumn, XlsxSheet } from '../shared/xlsx-stream.js';
import { resolveMapScope, scopeFilter, MapUser, MapQuery } from './map-scope.js';
import { CAMPAIGN_PLACES_SQL } from '../voting-places/campaign-places.js';

export type ExportRow = {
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
};

// Las columnas del Excel de afiliados por puesto, con su ancho
export const EXPORT_COLUMNS: XlsxColumn[] = [
  { title: 'Puesto', width: 40 },
  { title: 'Direccion', width: 28 },
  { title: 'Municipio', width: 16 },
  { title: 'Mesa', width: 6 },
  { title: 'Cedula', width: 14 },
  { title: 'Nombres', width: 18 },
  { title: 'Apellidos', width: 18 },
  { title: 'Telefono', width: 14 },
  { title: 'Lider', width: 24 },
  { title: 'Coordinador', width: 24 },
  { title: 'Estado foto', width: 12 },
  { title: 'Cubierto', width: 10 },
];

type ExportSqlRow = AffiliateSqlRow & {
  placeName: string | null;
  placeAddress: string | null;
  placeMunicipality: string | null;
  covered: boolean | null;
  lat: number | null;
};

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

// Lo que la campaña anotó de cada puesto (punto 55): de su propia tabla, no de la de
// puestos (que es de toda la plataforma). Se usa con LEFT JOIN voting_place_marks m.
const MARK_COLUMNS = `COALESCE(m.covered, false) AS covered, m."coveredBy", m."coveredAt", m.note, m."noteBy", m."noteAt"`;

// La nota de un puesto: corta, para leerla de un vistazo en la ficha
export const NOTE_MAX = 500;
// Cuántos puestos se marcan de una vez (una ciudad grande tiene unos 1.000)
export const COVER_MANY_MAX = 5_000;

export interface PlaceMark {
  covered: boolean;
  coveredBy: string | null;
  coveredAt: string | null;
}

export interface PlaceNote {
  note: string | null;
  noteBy: string | null;
  noteAt: string | null;
}

// Quién hizo el cambio, como se ve en la ficha del puesto: «Lo marcó Ana Pérez»
export interface MarkUser extends MapUser {
  username?: string;
  impersonatedBy?: string | null;
}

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
  // Una sola pasada por los afiliados: primero se cuenta por puesto (una sola clave) y
  // después se pegan los datos del puesto; de ahí salen también los totales (toMapResponse).
  // Con 287 mil afiliados: 0,3 s (agrupando por todas las columnas del puesto, más otra
  // pasada para los totales) → 0,04 s. El mapa se pone al día solo cada 30–60 s por cada
  // persona que lo tiene abierto (docs/contexto.md, puntos 51 y 56).
  async getMap(user: MapUser, query: MapQuery): Promise<MapResponse> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const leaderJoin = filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : '';

    const rows = await this.query<PlaceCountRow>(
      `SELECT vp.key, vp.name, vp.address, vp.municipality, vp.locality, vp.lat, vp.lng, vp.precision,
              ${MARK_COLUMNS}, vp."registeredVoters", s.count, s.approved, s.uploaded, s."recentUploads"
         FROM (SELECT a."votingPlaceKey",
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
                WHERE true${filter.sql}
                GROUP BY a."votingPlaceKey") s
         LEFT JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = s."votingPlaceKey"
         LEFT JOIN voting_place_marks m ON m."placeKey" = vp.key
        ORDER BY s.count DESC, vp.key`,
      filter.params,
    );
    return toMapResponse(rows);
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
  // (el panel lo consulta cada 8 s, por cada persona con el mapa abierto). Mismo
  // alcance por rol que el resto del mapa: un líder solo ve las suyas, un
  // coordinador las de su equipo. Primero las N últimas y después sus nombres:
  // juntando antes, la base recorría a todos los afiliados (docs/contexto.md, punto 56).
  // - Sin filtro (Admin, supervisor, visor): por el índice de la hora de subida
  //   (AFFILIATE_UPLOADED_INDEX). Con 287 mil afiliados: de 0,03–1,1 s a 0,0003 s.
  // - Con filtro (un coordinador o un líder): primero las fotos de ese equipo y después
  //   las últimas. Por el índice, la base recorrería las fotos de toda la campaña buscando
  //   las de un equipo que todavía no tiene (con 100 mil fotos: 0,09 s; así, 0,001 s).
  async getRecentPhotoUploads(user: MapUser, query: MapQuery, limit: number): Promise<MapAffiliate[]> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const leaderJoin = filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : '';
    const page = Math.min(Math.max(limit, 1), 50);
    const columns = 'a."personCedula", a."votingTable", a."photoStatus", a."uploadedAt", a."leaderCedula"';

    const latest = filter.sql
      ? `WITH team AS MATERIALIZED (
           SELECT ${columns}
             FROM affiliates a
             ${leaderJoin}
            WHERE a."uploadedAt" IS NOT NULL${filter.sql}
         ),
         latest AS (SELECT * FROM team ORDER BY "uploadedAt" DESC LIMIT ${page})`
      : `WITH latest AS (
           SELECT ${columns}
             FROM affiliates a
            WHERE a."uploadedAt" IS NOT NULL
            ORDER BY a."uploadedAt" DESC
            LIMIT ${page}
         )`;
    const rows = await this.query<AffiliateSqlRow>(
      `${latest}
       SELECT ${AFFILIATE_COLUMNS}
         FROM latest a
         ${AFFILIATE_JOINS}
        ORDER BY a."uploadedAt" DESC`,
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
        : `vp.key IS NOT NULL AND (vp.lat IS NULL OR vp.lng IS NULL OR vp.precision = '${APPROXIMATE_PLACE}')`;

    const [{ total }] = await this.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM affiliates a
         ${filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : ''}
         LEFT JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = a."votingPlaceKey"
        WHERE ${where}${filter.sql}`,
      filter.params,
    );

    const page = Math.min(Math.max(limit, 1), MAX_PAGE);
    const rows = await this.query<
      AffiliateSqlRow & { placeKey: string | null; placeName: string | null; placeAddress: string | null; placeMunicipality: string | null; placePrecision: string | null }
    >(
      `SELECT ${AFFILIATE_COLUMNS},
              vp.key AS "placeKey", vp.name AS "placeName", vp.address AS "placeAddress", vp.municipality AS "placeMunicipality",
              vp.precision AS "placePrecision"
         FROM affiliates a
         ${AFFILIATE_JOINS}
         LEFT JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = a."votingPlaceKey"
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
            // Tiene punto, pero solo por la calle: por eso no se pinta
            ...(r.placePrecision === APPROXIMATE_PLACE ? { approximate: true } : {}),
          },
        };
      }),
    };
  }

  // El Excel sí lleva TODAS las filas — es una descarga, no una pantalla. Va por su
  // propia consulta plana para no atar el peso del mapa al del export.
  // placeKey: solo los de un puesto («Excel del puesto» en su ficha, punto 55)
  // El Excel de afiliados por puesto (punto 58). Aquí se revisa el alcance (quién puede ver
  // qué) y se cuentan las filas, antes de que empiece a salir el archivo; las filas se leen
  // de a partes mientras el archivo sale (ver shared/xlsx-stream.ts).
  async exportPlan(user: MapUser, query: MapQuery, placeKey?: string): Promise<{ total: number; sheet: XlsxSheet }> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope, placeKey ? 1 : 0);
    const where = `WHERE ${placeKey ? 'a."votingPlaceKey" = $1' : 'true'}${filter.sql}`;
    const params = placeKey ? [placeKey, ...filter.params] : filter.params;
    const leaderJoin = filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : '';
    const [counted] = await this.query<{ total: number }>(`SELECT count(*)::int AS total FROM affiliates a ${leaderJoin} ${where}`, params);
    const total = Number(counted?.total ?? 0);
    const sql = `SELECT ${AFFILIATE_COLUMNS},
              vp.name AS "placeName", vp.address AS "placeAddress", vp.municipality AS "placeMunicipality",
              COALESCE(m.covered, false) AS covered, vp.lat
         FROM affiliates a
         ${AFFILIATE_JOINS}
         LEFT JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = a."votingPlaceKey"
         LEFT JOIN voting_place_marks m ON m."placeKey" = vp.key
        ${where}
        ORDER BY vp.lat IS NULL, vp.name NULLS LAST, ${MESA_SQL} NULLS LAST, p."lastName"`;
    // La base de la campaña de quien descarga (se toma ya: el archivo sale después)
    const dataSource = this.affiliatesRepository.manager.connection;
    async function* rows(): AsyncGenerator<ExportRow[]> {
      for await (const part of readInParts<ExportSqlRow>(dataSource, sql, params)) yield part.map(toExportRow);
    }
    return { total, sheet: { name: 'Afiliados por puesto', columns: EXPORT_COLUMNS, rows: rows(), empty: 'No hay afiliados para descargar' } };
  }

  // Los colegios de la ciudad donde todavía no hay afiliados (en el alcance de quien mira),
  // para planear (punto 55): los del catálogo de puestos, con coordenadas, en los mismos
  // municipios de los puestos que sí tienen. Se piden al abrir el mapa y al cambiar de
  // filtro, no cada vez que el mapa se pone al día.
  async emptyPlaces(user: MapUser, query: MapQuery): Promise<MapPlaceSummary[]> {
    const scope = await this.scopeFor(user, query);
    const filter = scopeFilter(scope);
    const leaderJoin = filter.needsLeaderJoin ? 'JOIN leaders l ON l."personCedula" = a."leaderCedula"' : '';
    const rows = await this.query<PlaceCountRow>(
      `WITH mine AS (
         SELECT DISTINCT a."votingPlaceKey" AS key
           FROM affiliates a
           ${leaderJoin}
          WHERE a."votingPlaceKey" IS NOT NULL${filter.sql}
       ),
       towns AS (
         SELECT DISTINCT vp.municipality FROM voting_places vp JOIN mine ON mine.key = vp.key WHERE vp.municipality IS NOT NULL
       )
       SELECT vp.key, vp.name, vp.address, vp.municipality, vp.locality, vp.lat, vp.lng, vp.precision,
              ${MARK_COLUMNS}, vp."registeredVoters", 0 AS count, 0 AS approved, 0 AS uploaded, 0 AS "recentUploads"
         FROM ${CAMPAIGN_PLACES_SQL} vp
         LEFT JOIN voting_place_marks m ON m."placeKey" = vp.key
        WHERE vp.lat IS NOT NULL AND vp.lng IS NOT NULL AND vp.precision IS DISTINCT FROM '${APPROXIMATE_PLACE}'
          AND vp.municipality IN (SELECT municipality FROM towns)
          AND NOT EXISTS (SELECT 1 FROM mine WHERE mine.key = vp.key)
        ORDER BY vp.name, vp.key`,
      filter.params,
    );
    return rows.map((r) => toPlaceSummary(r));
  }

  // «Cubierto» de un puesto, en la campaña de quien lo marca (punto 55). Queda quién lo
  // cambió por última vez y cuándo: «Lo marcó Ana Pérez · 12 nov».
  async setCovered(user: MarkUser, key: string, covered: boolean): Promise<PlaceMark> {
    await this.assertPlace(key);
    const by = await this.whoName(user);
    const [row] = await this.query<{ covered: boolean; coveredBy: string | null; coveredAt: Date | null }>(
      `INSERT INTO voting_place_marks ("placeKey", covered, "coveredBy", "coveredAt")
       VALUES ($1, $2, $3, now())
       ON CONFLICT ("placeKey") DO UPDATE SET covered = EXCLUDED.covered, "coveredBy" = EXCLUDED."coveredBy", "coveredAt" = EXCLUDED."coveredAt"
       RETURNING covered, "coveredBy", "coveredAt"`,
      [key, covered, by],
    );
    return { covered: row.covered, coveredBy: row.coveredBy, coveredAt: row.coveredAt ? new Date(row.coveredAt).toISOString() : null };
  }

  // Varios a la vez («Marcar cubiertos» / «Quitar cubierto» con la lista escogida). Los que
  // ya estaban así no cambian (ni quién ni cuándo); las llaves que no son puestos se ignoran.
  async setCoveredMany(user: MarkUser, keys: string[], covered: boolean): Promise<PlaceMark & { changed: number }> {
    const unique = [...new Set(keys)];
    const by = await this.whoName(user);
    const at = new Date();
    const changed = await sumInParts(unique, async (part) => {
      const rows = await this.query<{ placeKey: string }>(
        `INSERT INTO voting_place_marks ("placeKey", covered, "coveredBy", "coveredAt")
         SELECT vp.key, $2, $3, $4 FROM voting_places vp WHERE vp.key = ANY($1::text[])
         ON CONFLICT ("placeKey") DO UPDATE SET covered = EXCLUDED.covered, "coveredBy" = EXCLUDED."coveredBy", "coveredAt" = EXCLUDED."coveredAt"
          WHERE voting_place_marks.covered IS DISTINCT FROM EXCLUDED.covered
         RETURNING "placeKey"`,
        [part, covered, by, at],
      );
      return rows.length;
    });
    return { changed, covered, coveredBy: by, coveredAt: at.toISOString() };
  }

  // La nota del puesto: vacía la borra
  async setNote(user: MarkUser, key: string, note: string): Promise<PlaceNote> {
    await this.assertPlace(key);
    const text = note.trim();
    if (text.length > NOTE_MAX) throw new BadRequestException(`La nota del puesto puede tener hasta ${NOTE_MAX} letras`);
    const by = text ? await this.whoName(user) : null;
    const [row] = await this.query<{ note: string | null; noteBy: string | null; noteAt: Date | null }>(
      `INSERT INTO voting_place_marks ("placeKey", note, "noteBy", "noteAt")
       VALUES ($1, $2, $3, CASE WHEN $2::text IS NULL THEN NULL ELSE now() END)
       ON CONFLICT ("placeKey") DO UPDATE SET note = EXCLUDED.note, "noteBy" = EXCLUDED."noteBy", "noteAt" = EXCLUDED."noteAt"
       RETURNING note, "noteBy", "noteAt"`,
      [key, text || null, by],
    );
    return { note: row.note, noteBy: row.noteBy, noteAt: row.noteAt ? new Date(row.noteAt).toISOString() : null };
  }

  private async assertPlace(key: string): Promise<void> {
    if (!(await this.placesRepository.existsBy({ key }))) throw new BadRequestException('Ese puesto no existe');
  }

  // El nombre de quien hace el cambio, como queda anotado: el de su ficha, o su usuario.
  // El Super Admin dando soporte queda como «Soporte de EVE», sin su usuario: lo que hace
  // adentro no se le muestra a la campaña (como en el Historial; revisión de seguridad del punto 55).
  private async whoName(user: MarkUser): Promise<string> {
    if (user.impersonatedBy) return 'Soporte de EVE';
    if (user.personCedula) {
      const [p] = await this.query<{ name: string }>(
        `SELECT trim(concat_ws(' ', "firstName", "lastName")) AS name FROM persons WHERE cedula = $1`,
        [user.personCedula],
      );
      if (p?.name) return p.name;
    }
    return user.username ?? 'Alguien';
  }
}

function toExportRow(r: ExportSqlRow): ExportRow {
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
}
