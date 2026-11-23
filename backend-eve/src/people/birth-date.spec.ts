import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { BIRTH_DATE_MESSAGE, cleanBirthDate } from './birth-date.js';
import { Person } from './person.entity.js';

describe('cleanBirthDate: la fecha de nacimiento antes de guardar', () => {
  it('año-mes-día: tal cual (también con la hora pegada)', () => {
    expect(cleanBirthDate('1985-03-27')).toBe('1985-03-27');
    expect(cleanBirthDate(' 1985-03-27 ')).toBe('1985-03-27');
    expect(cleanBirthDate('1985-03-27T00:00:00.000Z')).toBe('1985-03-27');
    expect(cleanBirthDate('2000-02-29')).toBe('2000-02-29');
  });

  it('vacía: null; sin tocar: undefined; una fecha de verdad: se deja', () => {
    expect(cleanBirthDate('')).toBeNull();
    expect(cleanBirthDate('   ')).toBeNull();
    expect(cleanBirthDate(null)).toBeNull();
    expect(cleanBirthDate(undefined)).toBeUndefined();
    expect(cleanBirthDate(new Date('1985-03-27T00:00:00Z'))).toBeUndefined();
  });

  it('lo que no es una fecha: el aviso claro (400), no un error interno', () => {
    for (const bad of ['no-es-fecha', '27/03/1985', '1985-02-30', '1985-13-01', '19850327', new Date('x')]) {
      expect(() => cleanBirthDate(bad)).toThrow(BadRequestException);
      expect(() => cleanBirthDate(bad)).toThrow(BIRTH_DATE_MESSAGE);
    }
  });

  it('la persona la revisa antes de guardarse', () => {
    const p = Object.assign(new Person(), { cedula: '1', firstName: 'A', lastName: 'B', birthDate: '' });
    p.checkBirthDate();
    expect(p.birthDate).toBeNull();
    p.birthDate = '1985-03-27';
    p.checkBirthDate();
    expect(p.birthDate).toBe('1985-03-27');
    p.birthDate = 'no-es-fecha';
    expect(() => p.checkBirthDate()).toThrow(BIRTH_DATE_MESSAGE);
  });
});
