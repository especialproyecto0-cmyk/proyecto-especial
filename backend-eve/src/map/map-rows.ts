// Formas que viajan al frontend del mapa, y la traducción desde las filas planas
// que devuelve SQL.
//
// El mapa NO manda la lista de afiliados en la respuesta principal: manda un conteo
// por puesto. La lista de un puesto se pide aparte al abrir su marcador. Con 33 mil
// afiliados, mandarlos todos costaba 9,6 MB y 16 s por carga.

export interface MapAffiliate {
  cedula: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  mesa: number | null;
  photoStatus: string;
  uploadedAt: string | null;
  leader: { cedula: string; name: string } | null;
  coordinator: { cedula: string; name: string } | null;
}

export interface MapPlaceInfo {
  key: string;
  name: string;
  address: string;
  municipality: string;
}

// Un puesto ubicado en el mapa: sus datos, si está cubierto, y CUÁNTOS afiliados
// votan ahí. Los afiliados en sí se piden por separado.
export interface MapPlaceSummary extends MapPlaceInfo {
  locality: string | null;
  lat: number;
  lng: number;
  precision: string | null;
  covered: boolean;
  // Quién lo marcó o lo quitó por última vez y cuándo; la nota del puesto (punto 55)
  coveredBy: string | null;
  coveredAt: string | null;
  note: string | null;
  noteBy: string | null;
  noteAt: string | null;
  count: number;
  // Afiliados de ese puesto con la foto ya aprobada, para pintar el avance.
  approved: number;
  // Ya tiene foto (aprobada, por revisar o rechazada) — avance de SUBIDA, no
  // de revisión; distinto de "approved".
  uploaded: number;
  // Fotos subidas en los últimos 30 minutos — para "Actividad reciente".
  recentUploads: number;
  // Total de votantes que el censo registra en este puesto (no solo los
  // nuestros) — null si el censo nunca se cruzó o no se pudo resolver este
  // puesto contra divipol.dbf. coveragePercent es count/registeredVoters, o
  // null si no hay con qué calcularlo.
  registeredVoters: number | null;
  coveragePercent: number | null;
}

// Un puesto que existe pero que no se pinta: sin lat/lng, o solo por la calle (approximate)
export interface UnlocatedPlace extends MapPlaceInfo {
  count: number;
  approximate?: boolean;
}

export interface MapResponse {
  places: MapPlaceSummary[];
  unlocated: { noCensus: number; noCoordinates: number };
  summary: { total: number; located: number; noCensus: number; noCoordinates: number; places: number; covered: number };
}

export interface AffiliateSqlRow {
  cedula: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  mesa: number | null;
  photoStatus: string;
  uploadedAt: Date | string | null;
  leaderCedula: string | null;
  leaderFirstName: string | null;
  leaderLastName: string | null;
  coordinatorCedula: string | null;
  coordinatorFirstName: string | null;
  coordinatorLastName: string | null;
}

const fullName = (first: string | null, last: string | null) => `${first ?? ''} ${last ?? ''}`.trim();

export function toMapAffiliate(row: AffiliateSqlRow): MapAffiliate {
  return {
    cedula: row.cedula,
    firstName: row.firstName ?? '',
    lastName: row.lastName ?? '',
    phone: row.phone ?? null,
    mesa: row.mesa ?? null,
    photoStatus: row.photoStatus,
    uploadedAt: row.uploadedAt ? new Date(row.uploadedAt).toISOString() : null,
    leader: row.leaderCedula ? { cedula: row.leaderCedula, name: fullName(row.leaderFirstName, row.leaderLastName) } : null,
    coordinator: row.coordinatorCedula
      ? { cedula: row.coordinatorCedula, name: fullName(row.coordinatorFirstName, row.coordinatorLastName) }
      : null,
  };
}

// Una fila por puesto con sus conteos, como la arma MapService.getMap en una sola pasada.
// key es null cuando el afiliado no tiene puesto o su puesto no está en la tabla de puestos
// (sin cruce en el censo); lat/lng null, cuando el puesto existe pero no tiene coordenadas.
export interface PlaceCountRow {
  key: string | null;
  name: string | null;
  address: string | null;
  municipality: string | null;
  locality: string | null;
  lat: number | null;
  lng: number | null;
  precision: string | null;
  covered: boolean | null;
  coveredBy: string | null;
  coveredAt: Date | string | null;
  note: string | null;
  noteBy: string | null;
  noteAt: Date | string | null;
  registeredVoters: string | number | null;
  count: string | number;
  approved: string | number;
  uploaded: string | number;
  recentUploads: string | number;
}

// Un puesto se pinta solo si está bien ubicado. Los de «Solo la calle» (la carga inicial con
// OpenStreetMap encontró la vía, no el colegio) pueden quedar a kilómetros: no se pintan, van con
// los «Sin ubicar» hasta que alguien los ponga (Transporte › Puestos de votación; punto 80)
export const APPROXIMATE_PLACE = 'calle';
export const placeDrawable = (row: { lat: number | null; lng: number | null; precision: string | null }) =>
  row.lat != null && row.lng != null && row.precision !== APPROXIMATE_PLACE;

// Los puestos que se pintan (los bien ubicados) y los totales, de las mismas filas
export function toMapResponse(rows: PlaceCountRow[]): MapResponse {
  const places: MapPlaceSummary[] = [];
  let total = 0;
  let noCensus = 0;
  let noCoordinates = 0;
  for (const row of rows) {
    const count = Number(row.count);
    total += count;
    if (row.key == null) {
      noCensus += count;
      continue;
    }
    if (!placeDrawable(row)) {
      noCoordinates += count;
      continue;
    }
    places.push(toPlaceSummary(row, count));
  }
  const located = total - noCensus - noCoordinates;
  return {
    places,
    unlocated: { noCensus, noCoordinates },
    summary: { total, located, noCensus, noCoordinates, places: places.length, covered: places.filter((p) => p.covered).length },
  };
}

const isoOrNull = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

// Un puesto con sus conteos y lo que la campaña anotó de él (cubierto, nota)
export function toPlaceSummary(row: PlaceCountRow, count = Number(row.count)): MapPlaceSummary {
  const registeredVoters = row.registeredVoters == null ? null : Number(row.registeredVoters);
  return {
    // Solo se llama con puestos que existen y tienen coordenadas
    key: row.key as string,
    // Tal como vienen de la tabla de puestos (pueden ser null), igual que antes
    name: row.name as string,
    address: row.address as string,
    municipality: row.municipality as string,
    locality: row.locality,
    lat: row.lat as number,
    lng: row.lng as number,
    precision: row.precision,
    covered: !!row.covered,
    coveredBy: row.coveredBy ?? null,
    coveredAt: isoOrNull(row.coveredAt),
    note: row.note ?? null,
    noteBy: row.noteBy ?? null,
    noteAt: isoOrNull(row.noteAt),
    count,
    approved: Number(row.approved),
    uploaded: Number(row.uploaded),
    recentUploads: Number(row.recentUploads),
    registeredVoters,
    coveragePercent: registeredVoters ? Math.round((count / registeredVoters) * 1000) / 10 : null,
  };
}
