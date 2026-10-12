import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { cleanCedulas, cleanIds } from './id-list.js';

describe('id-list', () => {
  it('cleanIds deja enteros positivos sin repetir', () => {
    expect(cleanIds([3, '4', 3, 0, -1, 2.5, 'x', null])).toEqual([3, 4]);
  });

  it('cleanIds con algo que no es lista devuelve vacío', () => {
    expect(cleanIds(undefined)).toEqual([]);
    expect(cleanIds('1,2')).toEqual([]);
  });

  it('cleanCedulas recorta, quita vacíos, repetidos y lo que no es texto ni número', () => {
    expect(cleanCedulas([' 123 ', '123', '', 456, { a: 1 }, null])).toEqual(['123', '456']);
  });

  it('pasarse del tope es un error claro, no una consulta gigante', () => {
    expect(() => cleanIds([1, 2, 3], 2)).toThrow(BadRequestException);
    expect(() => cleanCedulas(['a', 'b', 'c'], 2)).toThrow(/máximo 2/);
  });
});
