import { Affiliate } from '../affiliates/affiliate.entity.js';

export interface MapAffiliate {
  cedula: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  mesa: number | null;
  photoStatus: string;
  leader: { cedula: string; name: string } | null;
  coordinator: { cedula: string; name: string } | null;
}

export interface MapPlaceInfo {
  key: string;
  name: string;
  address: string;
  municipality: string;
}

export interface MapPlace extends MapPlaceInfo {
  lat: number;
  lng: number;
  precision: string | null;
  covered: boolean;
  affiliates: MapAffiliate[];
}

export interface MapResponse {
  places: MapPlace[];
  unlocated: {
    noCensus: MapAffiliate[];
    noCoordinates: Array<MapAffiliate & { place: MapPlaceInfo }>;
  };
  summary: { total: number; located: number; noCensus: number; noCoordinates: number; places: number; covered: number };
}

const fullName = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}`.trim() : '');

function toMapAffiliate(a: Affiliate, mesas: Map<string, number>): MapAffiliate {
  const coordinator = a.leader?.coordinator;
  return {
    cedula: a.personCedula,
    firstName: a.person?.firstName ?? '',
    lastName: a.person?.lastName ?? '',
    phone: a.person?.phone ?? null,
    mesa: mesas.get(a.personCedula) ?? null,
    photoStatus: a.photoStatus,
    leader: a.leader ? { cedula: a.leader.personCedula, name: fullName(a.leader.person) } : null,
    coordinator: coordinator ? { cedula: coordinator.personCedula, name: fullName(coordinator.person) } : null,
  };
}

// Agrupa afiliados (con person, leader.person, leader.coordinator.person y votingPlaceRef cargados)
// por puesto de votación. Los que no cruzaron con el censo o cuyo puesto no tiene coordenadas
// van aparte para que el usuario sepa qué falta.
export function groupAffiliatesByPlace(affiliates: Affiliate[], mesas: Map<string, number>): MapResponse {
  const byKey = new Map<string, MapPlace>();
  const noCensus: MapAffiliate[] = [];
  const noCoordinates: Array<MapAffiliate & { place: MapPlaceInfo }> = [];

  for (const affiliate of affiliates) {
    const place = affiliate.votingPlaceRef;
    const mapped = toMapAffiliate(affiliate, mesas);

    if (!affiliate.votingPlaceKey || !place) {
      noCensus.push(mapped);
      continue;
    }
    const info: MapPlaceInfo = { key: place.key, name: place.name, address: place.address, municipality: place.municipality };
    if (place.lat == null || place.lng == null) {
      noCoordinates.push({ ...mapped, place: info });
      continue;
    }

    let group = byKey.get(place.key);
    if (!group) {
      group = { ...info, lat: place.lat, lng: place.lng, precision: place.precision ?? null, covered: !!place.covered, affiliates: [] };
      byKey.set(place.key, group);
    }
    group.affiliates.push(mapped);
  }

  const places = [...byKey.values()].sort((a, b) => b.affiliates.length - a.affiliates.length);
  const located = places.reduce((sum, p) => sum + p.affiliates.length, 0);

  return {
    places,
    unlocated: { noCensus, noCoordinates },
    summary: {
      total: affiliates.length,
      located,
      noCensus: noCensus.length,
      noCoordinates: noCoordinates.length,
      places: places.length,
      covered: places.filter((p) => p.covered).length,
    },
  };
}
