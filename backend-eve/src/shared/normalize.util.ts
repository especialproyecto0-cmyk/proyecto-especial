import { clip, PERSON_EMAIL_MAX, PERSON_NAME_MAX } from './text-limits.js';

// Para campos OPCIONALES (pueden venir vacíos): devuelve undefined si no hay valor. Con tope de largo (tanda A2,
// hallazgo n.º 175): lo que pase de PERSON_NAME_MAX se corta.
export function normalizeUpper(value?: string): string | undefined {
  if (!value) return undefined;
  return clip(value.trim().toUpperCase(), PERSON_NAME_MAX);
}

// Para campos OBLIGATORIOS (siempre traen algo): nunca devuelve undefined
export function normalizeUpperRequired(value: string): string {
  return clip(value.trim().toUpperCase(), PERSON_NAME_MAX);
}

// El correo, sin espacios a los lados y con tope de largo (antes se guardaba tal como llegaba; n.º 175).
// undefined si viene vacío.
export function cleanEmail(value?: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? clip(text, PERSON_EMAIL_MAX) : undefined;
}
