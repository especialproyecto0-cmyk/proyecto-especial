import { describe, expect, it } from 'vitest';
import { QueryFailedError } from 'typeorm';
import { safeError, safeErrorStack, safeErrorText } from './safe-error.js';

// Datos inventados de una persona: nada de esto puede salir en el registro
const CEDULA = '1045678901';
const CELULAR = '3009990001';
const NOMBRE = 'SONDEOREGISTRO';
const DIRECCION = 'CALLE FALSA 123 SONDEO';

function dbError(message: string, extra: Record<string, unknown> = {}) {
  const driverError = Object.assign(new Error(message), { code: '22007', table: 'persons', detail: `Key (cedula)=(${CEDULA}) already exists.`, ...extra });
  return new QueryFailedError(
    'INSERT INTO "campaign_2"."persons"("cedula", "firstName", "phone", "address", "birthDate") VALUES ($1, $2, $3, $4, $5)',
    [CEDULA, NOMBRE, CELULAR, DIRECCION, 'no-es-fecha'],
    driverError,
  );
}

const leaks = (text: string) => [CEDULA, CELULAR, NOMBRE, DIRECCION, 'no-es-fecha', 'INSERT INTO'].filter((v) => text.includes(v));

describe('safeError: el registro del servidor sin datos de personas (hallazgo n.º 14)', () => {
  it('un error de la base: sin la consulta, sus valores ni el detalle; con el tipo, el código y la tabla', () => {
    const err = dbError('invalid input syntax for type date: "no-es-fecha"');
    const text = safeError(err);
    expect(leaks(text)).toEqual([]);
    expect(safeErrorText(err)).toBe('QueryFailedError: invalid input syntax for type date: "…" (Postgres 22007 · tabla persons)');
  });

  it('un duplicado: el mensaje sí (con el nombre de la restricción), el «Key (cedula)=…» no', () => {
    const err = dbError('duplicate key value violates unique constraint "PK_persons"', { code: '23505', constraint: 'PK_persons' });
    const text = safeError(err);
    expect(leaks(text)).toEqual([]);
    expect(text).toContain('duplicate key value violates unique constraint "PK_persons" (Postgres 23505 · tabla persons · restricción PK_persons)');
  });

  it('un mensaje con una cédula o un celular: tapados', () => {
    expect(safeErrorText(new Error(`No se encontró ${CEDULA} ni ${CELULAR}`))).toBe('Error: No se encontró … ni …');
  });

  it('la pila: solo dónde pasó (la primera línea repite el mensaje)', () => {
    const err = new Error(`falló con ${CEDULA}`);
    const stack = safeErrorStack(err) ?? '';
    expect(stack.split('\n').every((l) => /^\s+at /.test(l))).toBe(true);
    expect(stack).not.toContain(CEDULA);
  });

  it('lo que no es un Error', () => {
    expect(safeErrorText(undefined)).toBe('Error sin detalle');
    expect(safeErrorText(`texto con ${CEDULA}`)).toBe('texto con …');
    expect(safeErrorText({ error: { message: 'sin conexión' } })).toBe('Error: sin conexión');
    // Un error de Amazon (code propio, no de Postgres) y con la llave de la foto pegada
    const s3 = Object.assign(new Error('The specified key does not exist.'), { name: 'NoSuchKey', code: 'NoSuchKey', Key: `c2/afiliados/${CEDULA}.jpg` });
    expect(safeError(s3)).not.toContain(CEDULA);
    expect(safeErrorText(s3)).toBe('NoSuchKey: The specified key does not exist.');
  });
});
