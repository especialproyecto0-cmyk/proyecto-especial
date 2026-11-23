import { hideNumbers } from '../sensitive-log/sensitive-rules.js';

// El texto de un error para el registro del servidor, SIN datos de personas
// (docs/seguridad/hallazgos.md, n.º 14).
//
// Un error de la base (QueryFailedError de TypeORM) trae pegados la consulta, sus
// valores (`parameters`: cédula, nombres, celular, dirección… hasta 100 por error) y el
// `detail` de Postgres («Key (cedula)=(…) already exists»). Impreso entero (console.warn
// con el error, o el registro de Nest) todo eso quedaba en los registros de Railway.
// Aquí sale solo: el tipo de error, el mensaje con los valores tapados, el código de
// Postgres, la tabla y la restricción, y dónde pasó en el código.

const MAX_MESSAGE = 300;
const MAX_FRAMES = 8;

// Postgres pone el valor que no le gustó al final, entre comillas:
// invalid input syntax for type date: "no-es-fecha" → …: "…"
const hideQuotedValues = (text: string) => text.replace(/: "[^"]*"/g, ': "…"');

const clean = (text: string) => hideNumbers(hideQuotedValues(text.replace(/\s+/g, ' ').trim())).slice(0, MAX_MESSAGE);

type ErrorLike = {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  table?: unknown;
  constraint?: unknown;
  stack?: unknown;
  error?: { message?: unknown };
};

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

// Una línea: «QueryFailedError: invalid input syntax for type date: "…" (Postgres 22007 · tabla persons)»
export function safeErrorText(err: unknown): string {
  if (err === null || err === undefined) return 'Error sin detalle';
  if (typeof err === 'string') return clean(err) || 'Error sin detalle';
  if (typeof err !== 'object') return 'Error sin detalle';
  const e = err as ErrorLike;
  const name = text(e.name) ?? 'Error';
  const message = text(e.message) ?? text(e.error?.message);
  const extra = [
    text(e.code) ? `Postgres ${text(e.code)}` : null,
    text(e.table) ? `tabla ${text(e.table)}` : null,
    text(e.constraint) ? `restricción ${text(e.constraint)}` : null,
  ].filter(Boolean);
  // El código de Postgres solo si de verdad es uno (5 caracteres); otros errores usan code para lo suyo
  const pg = typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code);
  const tail = pg && extra.length ? ` (${extra.join(' · ')})` : '';
  return `${name}: ${message ? clean(message) : 'sin mensaje'}${tail}`;
}

// Dónde pasó: solo las líneas «at …» de la pila (la primera línea repite el mensaje)
export function safeErrorStack(err: unknown): string | undefined {
  const stack = (err as ErrorLike | null)?.stack;
  if (typeof stack !== 'string') return undefined;
  const frames = stack
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => hideNumbers(line));
  return frames.length ? frames.join('\n') : undefined;
}

// Para los console.warn('…', err): el texto seguro y, si hay, dónde pasó
export function safeError(err: unknown): string {
  const stack = safeErrorStack(err);
  return stack ? `${safeErrorText(err)}\n${stack}` : safeErrorText(err);
}
