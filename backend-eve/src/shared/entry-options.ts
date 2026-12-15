import type { Person } from '../people/person.entity.js';
import { cleanAddress, cleanPhone } from './address-format.js';
import { cleanEmail, normalizeUpper } from './normalize.util.js';
import { municipalityValue } from './municipalities.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';

// Cómo entra un registro cuando lo digita un Digitador (ver DigitizersService):
// - no pisa los datos de una persona que ya estaba en la base con algún rol
//   (a lo más llena lo que le faltaba): corrige solo lo suyo. Si estaba sin
//   rol, keepExistingPerson va en false y queda con lo digitado (personRoles);
// - lo nuevo queda con su nombre ("Digitado por …").
// Sin opciones, todo sigue como siempre (la carga manual del Admin).
export interface EntryOptions {
  enteredBy?: { username: string; name: string };
  keepExistingPerson?: boolean;
  // El Admin que lo crea (sin enteredBy): queda como quien lo volvió a meter si se había eliminado
  adminName?: string;
  // Lo integra el Admin desde una planilla: ya vio «ya se había eliminado» antes de integrar, así que
  // no le vuelve a salir en «Volvieron a entrar»
  seenByAdmin?: boolean;
  // Para «Movimientos» (ADR 0010): 'excel' = el Excel sin internet del digitador (se suma por persona);
  // 'planilla' y 'visor' = lo integra el Admin y queda en un solo movimiento (no se suma uno por uno)
  via?: 'excel' | 'planilla' | 'visor';
  // Si se había eliminado, cómo volvió (Validación › Eliminados, punto 77). Sin esto: digitado = 'directo'; el
  // Admin = 'manual' (o 'libreta' si viene de la libreta del Visor)
  returnHow?: 'planilla' | 'coordinador';
}

// Cómo se cuenta lo uno por uno en «Movimientos» (null = lo anota quien llamó, en un movimiento)
export function entryHow(opts: EntryOptions): 'manual' | 'digitado' | 'excel' | null {
  if (opts.via === 'planilla' || opts.via === 'visor') return null;
  if (opts.via === 'excel') return 'excel';
  return opts.enteredBy ? 'digitado' : 'manual';
}

interface PersonFieldsInput {
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

// Llena solo lo vacío de una persona que ya existía (nombres, nunca)
export function fillMissingPersonFields(person: Person, data: PersonFieldsInput): void {
  const values: Partial<Record<keyof PersonFieldsInput, string | undefined>> = {
    phone: cleanPhone(data.phone),
    phone2: cleanPhone(data.phone2),
    email: cleanEmail(data.email),
    address: cleanAddress(data.address),
    neighborhood: neighborhoodValue(data.neighborhood),
    municipality: municipalityValue(data.municipality),
    birthDate: data.birthDate,
    sex: normalizeUpper(data.sex),
  };
  for (const [key, value] of Object.entries(values) as Array<[keyof PersonFieldsInput, string | undefined]>) {
    if (!isEmpty(value) && isEmpty(person[key])) person[key] = value as string;
  }
}

// Las columnas "Digitado por" de un registro nuevo
export function enteredByColumns(opts: EntryOptions): { enteredBy?: string; enteredByName?: string } {
  return opts.enteredBy ? { enteredBy: opts.enteredBy.username, enteredByName: opts.enteredBy.name } : {};
}
