import type { Leader } from '../leaders/leader.entity.js';
import type { Person } from './person.entity.js';

// Lo que reciben los pedagogos de cada líder asignado y de su coordinador: solo lo que usan sus pantallas (el nombre,
// el celular, la dirección y, el de líderes, la ubicación del mapa). Antes recibían la ficha entera (correo,
// nacimiento, sexo, segundo celular) y los usuarios de quienes los digitaron (hallazgos n.º 180 y 182).

export interface FieldPerson {
  cedula: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  address?: string | null;
  neighborhood?: string | null;
  municipality?: string | null;
  lat?: number | null;
  lng?: number | null;
  geoPrecision?: string | null;
}

export interface FieldLeader {
  personCedula: string;
  coordinatorCedula: string;
  pedagogyStatus: string | null;
  person: FieldPerson | null;
  coordinator: { personCedula: string; person: FieldPerson | null } | null;
}

function fieldPerson(
  p: Person | null | undefined,
  withLocation: boolean,
): FieldPerson | null {
  if (!p) return null;
  return {
    cedula: p.cedula,
    firstName: p.firstName,
    lastName: p.lastName,
    phone: p.phone ?? null,
    address: p.address ?? null,
    neighborhood: p.neighborhood ?? null,
    municipality: p.municipality ?? null,
    ...(withLocation
      ? {
          lat: p.lat ?? null,
          lng: p.lng ?? null,
          geoPrecision: p.geoPrecision ?? null,
        }
      : {}),
  };
}

// El coordinador: solo su nombre y su celular
function coordinatorPerson(p: Person | null | undefined): FieldPerson | null {
  return p
    ? {
        cedula: p.cedula,
        firstName: p.firstName,
        lastName: p.lastName,
        phone: p.phone ?? null,
      }
    : null;
}

// withLocation: la ubicación del líder, para el mapa del Pedagogo de líderes
export function fieldLeader(l: Leader, withLocation = false): FieldLeader {
  return {
    personCedula: l.personCedula,
    coordinatorCedula: l.coordinatorCedula,
    pedagogyStatus: l.pedagogyStatus ?? null,
    person: fieldPerson(l.person, withLocation),
    coordinator: l.coordinator
      ? {
          personCedula: l.coordinator.personCedula,
          person: coordinatorPerson(l.coordinator.person),
        }
      : null,
  };
}
