import type { User } from '../users/user.entity.js';

// Lo que muestra el mapa de «dónde están los pedagogos» (Admin, Supervisor y Visor): su nombre, dónde está y
// cuándo. Nada más de la cuenta: ni la clave cifrada ni lo demás que guarda (hallazgo n.º 34).
export interface PedagogoLocation {
  personCedula: string;
  person: { firstName: string; lastName: string };
  lat: number | null;
  lng: number | null;
  lastSeenAt: Date | null;
  locationUpdatedAt: Date | null;
}

export function pedagogoLocation(u: User): PedagogoLocation {
  return {
    personCedula: u.personCedula,
    person: { firstName: u.person?.firstName ?? '', lastName: u.person?.lastName ?? '' },
    lat: u.lat ?? null,
    lng: u.lng ?? null,
    lastSeenAt: u.lastSeenAt ?? null,
    locationUpdatedAt: u.locationUpdatedAt ?? null,
  };
}
