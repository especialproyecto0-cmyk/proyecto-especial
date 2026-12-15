import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  BODY_TEXT_MAX,
  BODY_TEXT_TOO_LONG,
  bodyTextLimit,
  clip,
  hasLongText,
} from './text-limits.js';
import {
  cleanEmail,
  normalizeUpper,
  normalizeUpperRequired,
} from './normalize.util.js';
import { cleanAddress, cleanPhone } from './address-format.js';
import { municipalityValue } from './municipalities.js';

const long = 'A'.repeat(BODY_TEXT_MAX + 1);

function run(method: string, path: string, body: unknown) {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const next = vi.fn();
  bodyTextLimit(
    { method, path, body } as unknown as Request,
    res as unknown as Response,
    next,
  );
  return { res, next };
}

// Tanda A2 (hallazgos n.º 163, 164, 169 y 175 de la sesión A): ningún texto suelto de más de 20.000 letras llega a una
// ruta, salvo el ícono del modo discreto (una imagen que sube el Super Admin)
describe('tope de largo de lo que llega', () => {
  it('encuentra un texto largo aunque vaya hondo en el objeto o sea una llave', () => {
    expect(hasLongText({ a: [{ b: { c: long } }] })).toBe(true);
    expect(hasLongText({ [long]: 1 })).toBe(true);
    expect(
      hasLongText({
        a: ['x'.repeat(BODY_TEXT_MAX)],
        n: 3,
        ok: true,
        nada: null,
      }),
    ).toBe(false);
  });
  it('responde 400 en español y no deja pasar', () => {
    const { res, next } = run('POST', '/pedagogy/notes', { notes: long });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: BODY_TEXT_TOO_LONG }),
    );
    expect(next).not.toHaveBeenCalled();
  });
  it('lo normal y el ícono del modo discreto pasan', () => {
    expect(
      run('POST', '/groups', { code: 'G1', name: 'NORTE' }).next,
    ).toHaveBeenCalled();
    expect(
      run('PUT', '/platform/discreet-mode/icon', { images: { 512: long } })
        .next,
    ).toHaveBeenCalled();
    expect(
      run('PUT', '/Platform/Discreet-Mode/Icon/', { images: { 512: long } })
        .next,
    ).toHaveBeenCalled();
    expect(
      run('POST', '/platform/discreet-mode/icon', { images: { 512: long } })
        .next,
    ).not.toHaveBeenCalled();
  });
});

describe('los datos de una persona se guardan con tope de largo (n.º 175)', () => {
  it('nombres, correo, dirección, celular y ciudad', () => {
    expect(normalizeUpperRequired('a'.repeat(5000))).toHaveLength(120);
    expect(normalizeUpper('m'.repeat(5000))).toHaveLength(120);
    expect(cleanEmail(`${'a'.repeat(5000)}@x.co`)).toHaveLength(120);
    expect(cleanEmail('  ana@correo.co ')).toBe('ana@correo.co');
    expect(cleanEmail('   ')).toBeUndefined();
    expect(
      cleanAddress(`CALLE 45 #23-10, ${'TORRE '.repeat(1000)}`),
    ).toHaveLength(200);
    expect(cleanPhone('3'.repeat(5000))).toHaveLength(30);
    expect(cleanPhone('300 123 / 310 456 '.repeat(500))).toHaveLength(30);
    expect(municipalityValue('X'.repeat(5000))).toHaveLength(100);
  });
  it('lo de siempre sigue igual', () => {
    expect(normalizeUpperRequired(' ana maría ')).toBe('ANA MARÍA');
    expect(cleanAddress('cl 45 # 23-10')).toBe('CALLE 45 #23-10');
    expect(cleanPhone('+57 300 123 4567')).toBe('3001234567');
  });
  it('no deja medio emoji al final', () => {
    expect(clip(`${'a'.repeat(9)}😀`, 10)).toBe('a'.repeat(9));
  });
});
