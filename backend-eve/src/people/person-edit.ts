import type { Repository } from 'typeorm';
import type { Person } from './person.entity.js';
import { cleanBirthDate } from './birth-date.js';
import {
  cleanEmail,
  normalizeUpper,
  normalizeUpperRequired,
} from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';

// Editar a una persona en Organización (afiliado, líder o coordinador). Hallazgo n.º 158: antes se leía la fila entera
// y se guardaba con save; si mientras tanto otra persona le ponía la foto, la aprobaba o la quitaba, ese guardado lo
// deshacía (y la volvía a crear). Ahora solo se cambia lo que viene, con update (que nunca crea la fila).
export interface PersonEditInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
}

// Lo que cambia, con las mismas limpiezas de siempre (lo que no se entiende, se deja como estaba: no va)
export function personEditPatch(data: PersonEditInput): Partial<Person> {
  const p: Partial<Person> = {};
  if (data.firstName) p.firstName = normalizeUpperRequired(data.firstName);
  if (data.lastName) p.lastName = normalizeUpperRequired(data.lastName);
  if (data.phone !== undefined)
    p.phone = data.phone ? (cleanPhone(data.phone) ?? data.phone) : data.phone;
  if (data.phone2 !== undefined)
    p.phone2 = data.phone2
      ? (cleanPhone(data.phone2) ?? data.phone2)
      : data.phone2;
  if (data.email !== undefined)
    p.email = data.email ? (cleanEmail(data.email) ?? data.email) : data.email;
  const address =
    data.address !== undefined ? cleanAddress(data.address) : undefined;
  if (address !== undefined) p.address = address;
  const neighborhood =
    data.neighborhood !== undefined
      ? neighborhoodValue(data.neighborhood)
      : undefined;
  if (neighborhood !== undefined && neighborhood !== null)
    p.neighborhood = neighborhood;
  const municipality =
    data.municipality !== undefined
      ? municipalityValue(data.municipality)
      : undefined;
  if (municipality !== undefined) p.municipality = municipality;
  // La fecha, como la revisa la persona antes de guardarse (con update no corre ese paso, ver person.entity.ts)
  if (data.birthDate !== undefined) {
    const clean = cleanBirthDate(data.birthDate);
    p.birthDate = (clean === undefined ? data.birthDate : clean) as string;
  }
  const sex = data.sex !== undefined ? normalizeUpper(data.sex) : undefined;
  if (sex !== undefined && sex !== null) p.sex = sex;
  return p;
}

export async function updatePersonFields(
  repo: Repository<Person>,
  cedula: string,
  data: PersonEditInput,
): Promise<void> {
  const patch = personEditPatch(data);
  if (Object.keys(patch).length > 0) await repo.update({ cedula }, patch);
}

export const GONE_WHILE_EDITING =
  'Ya no está: alguien lo quitó mientras lo editabas.';
