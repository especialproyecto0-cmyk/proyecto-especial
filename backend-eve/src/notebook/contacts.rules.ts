import { cleanText, NAME_MAX, PHONE_MAX } from './notebook.rules.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';

// Contactos del Visor (ver contacts.service.ts y ADR 0009): lo que se limpia y se revisa, sin base de datos.

export const CONTACT_NOTE_MAX = 500;
export const PLACE_MAX = 160;
export const SEND_MAX = 500;
export const DECIDE_MAX = 200;

export interface ContactInput {
  clientId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  cedula: string | null;
  place: string | null;
  note: string | null;
}

// Los nombres, sin espacios de más y en mayúsculas (como el resto de EVE)
const cleanName = (value: unknown): string => (cleanText(value, NAME_MAX) ?? '').replace(/\s+/g, ' ').toLocaleUpperCase('es');

const cleanCedula = (value: unknown): { error: string } | { cedula: string | null } => {
  const raw = typeof value === 'string' || typeof value === 'number' ? String(value).replace(/[\s.]/g, '') : '';
  if (!raw) return { cedula: null };
  const error = cedulaValidationError(raw);
  return error ? { error: 'La cédula solo lleva números (hasta 10)' } : { cedula: raw };
};

const cleanPhone = (value: unknown): { error: string } | { phone: string | null } => {
  const phone = cleanText(value, PHONE_MAX);
  if (phone && !/^[0-9 +()-]+$/.test(phone)) return { error: 'El celular solo lleva números' };
  return { phone };
};

export function cleanContact(input: Record<string, unknown> | null | undefined): { error: string } | ContactInput {
  const body = input ?? {};
  const clientId = typeof body.clientId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.clientId) ? body.clientId : null;
  if (!clientId) return { error: 'Dato inválido' };
  const firstName = cleanName(body.firstName);
  if (!firstName) return { error: 'Escribe el nombre' };
  const phone = cleanPhone(body.phone);
  if ('error' in phone) return phone;
  const cedula = cleanCedula(body.cedula);
  if ('error' in cedula) return cedula;
  return {
    clientId,
    firstName,
    lastName: cleanName(body.lastName),
    phone: phone.phone,
    cedula: cedula.cedula,
    place: cleanText(body.place, PLACE_MAX),
    note: cleanText(body.note, CONTACT_NOTE_MAX),
  };
}

// Cambiar un contacto: solo lo que vino
export function cleanContactPatch(input: Record<string, unknown> | null | undefined): { error: string } | Partial<ContactInput> {
  const body = input ?? {};
  const out: Partial<ContactInput> = {};
  if ('firstName' in body) {
    const firstName = cleanName(body.firstName);
    if (!firstName) return { error: 'Escribe el nombre' };
    out.firstName = firstName;
  }
  if ('lastName' in body) out.lastName = cleanName(body.lastName);
  if ('phone' in body) {
    const phone = cleanPhone(body.phone);
    if ('error' in phone) return phone;
    out.phone = phone.phone;
  }
  if ('cedula' in body) {
    const cedula = cleanCedula(body.cedula);
    if ('error' in cedula) return cedula;
    out.cedula = cedula.cedula;
  }
  if ('place' in body) out.place = cleanText(body.place, PLACE_MAX);
  if ('note' in body) out.note = cleanText(body.note, CONTACT_NOTE_MAX);
  return out;
}

export interface SendCheck {
  status: string | null;
  cedula: string | null;
  firstName: string;
  lastName: string;
  // Si esa cédula ya tiene un rol en EVE: cómo se dice («afiliado de Ana Pérez», «líder»)
  inEve: string | null;
}

// Por qué este contacto no se puede mandar al Admin (null: sí se puede)
export function sendProblem(c: SendCheck): string | null {
  if (c.status === 'pending') return 'ya lo mandaste: está esperando al admin';
  if (c.status === 'added') return 'ya es afiliado';
  if (!c.cedula) return 'falta la cédula';
  if (!c.firstName.trim() || !c.lastName.trim()) return 'faltan los apellidos';
  if (c.inEve) return `ya está en la campaña (${c.inEve})`;
  return null;
}

// «No agregar»: por qué (lo ve el Visor en su contacto)
export const REJECT_REASONS: Record<string, string> = {
  no_vota: 'No vota aquí',
  ya_esta: 'Ya está en la campaña',
  datos: 'Datos incompletos o mal escritos',
  otro: 'Otro',
};

// Lo que ve el Visor (también cuando no entró porque ya era de otro líder: queda en Cruces)
export const REJECT_TEXT: Record<string, string> = { ...REJECT_REASONS, cruce: 'Ya es afiliado de otro líder (quedó en Cruces)' };

export function cleanReject(input: Record<string, unknown> | null | undefined): { error: string } | { reason: string; note: string | null } {
  const body = input ?? {};
  const reason = typeof body.reason === 'string' && body.reason in REJECT_REASONS ? body.reason : null;
  if (!reason) return { error: 'Escoge por qué no se agrega' };
  const note = cleanText(body.note, CONTACT_NOTE_MAX);
  if (reason === 'otro' && !note) return { error: 'Escribe por qué no se agrega' };
  return { reason, note };
}

// Una lista de números (ids) que llega de la pantalla, sin repetidos y con tope
export function idList(value: unknown, max: number): { error: string } | { ids: number[] } {
  if (!Array.isArray(value)) return { error: 'No hay contactos marcados' };
  const ids = [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (ids.length === 0) return { error: 'No hay contactos marcados' };
  if (ids.length > max) return { error: `Van hasta ${max.toLocaleString('es-CO')} a la vez` };
  return { ids };
}

// Los botones de estado del Visor
export const CONTACT_STATES = ['all', 'unsent', 'pending', 'added', 'rejected', 'inEve'] as const;
export type ContactState = (typeof CONTACT_STATES)[number];
export const stateOf = (value: unknown): ContactState =>
  typeof value === 'string' && (CONTACT_STATES as readonly string[]).includes(value) ? (value as ContactState) : 'all';
