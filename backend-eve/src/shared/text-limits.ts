import type { NextFunction, Request, Response } from 'express';
import { trimTrailingSlashes } from './trailing-slash.js';

// Topes de largo de lo que se escribe (tanda A2, hallazgos n.º 163, 164, 169 y 175 de la sesión A). Sin ellos, una
// cuenta de campo podía guardar textos de varios MB que después leen otros (la lista del líder cada 15 s, Visitas,
// el historial de llamadas, Coordinadores…) y el servidor de todas las campañas los arma enteros.

// Ningún texto de lo que manda una pantalla pasa de esto (las notas más largas son de 2.000 letras). Lo único más
// largo a propósito es el ícono del modo discreto, que el Super Admin sube como imagen (PNG en base64).
export const BODY_TEXT_MAX = 20_000;
export const BODY_TEXT_TOO_LONG = `Un texto es demasiado largo (más de ${BODY_TEXT_MAX.toLocaleString('es-CO')} letras). Acórtalo y vuelve a guardar.`;
const LONG_TEXT_ROUTES = new Set(['PUT /platform/discreet-mode/icon']);

// Los datos de una persona: de sobra para lo que se escribe de verdad. Lo que pase se corta al guardar (el barrio
// ya tiene el suyo, en neighborhoods/neighborhood-names.ts).
export const PERSON_NAME_MAX = 120;
export const PERSON_EMAIL_MAX = 120;
export const PERSON_PHONE_MAX = 30;
export const PERSON_CITY_MAX = 100;

// Corta un texto sin dejar medio emoji al final
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

// Si en lo que llegó hay un texto más largo que max (recorre objetos y listas sin recursión)
export function hasLongText(value: unknown, max = BODY_TEXT_MAX): boolean {
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (typeof v === 'string') {
      if (v.length > max) return true;
    } else if (Array.isArray(v)) {
      for (const item of v) stack.push(item);
    } else if (v && typeof v === 'object') {
      for (const [key, item] of Object.entries(v as Record<string, unknown>)) {
        if (key.length > max) return true;
        stack.push(item);
      }
    }
  }
  return false;
}

// Va después de leer el JSON (main.ts): un texto demasiado largo se responde con 400 antes de llegar a la ruta
export function bodyTextLimit(req: Request, res: Response, next: NextFunction) {
  const route = `${req.method.toUpperCase()} ${trimTrailingSlashes(req.path).toLowerCase()}`;
  if (
    req.body &&
    typeof req.body === 'object' &&
    !LONG_TEXT_ROUTES.has(route) &&
    hasLongText(req.body)
  ) {
    res
      .status(400)
      .json({
        statusCode: 400,
        error: 'Bad Request',
        message: BODY_TEXT_TOO_LONG,
      });
    return;
  }
  next();
}
