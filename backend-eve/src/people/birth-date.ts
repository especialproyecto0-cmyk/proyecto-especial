import { BadRequestException } from '@nestjs/common';

// La fecha de nacimiento, revisada justo antes de guardar a la persona (Person.checkBirthDate).
//
// Las pantallas la mandan como año-mes-día (el selector de fecha) y las cargas de Excel
// también (parseExcelDate). Si llegaba otra cosa, la base la rechazaba con un error
// interno (500) y, antes del filtro de errores, el registro del servidor se quedaba con
// los datos de la persona (docs/seguridad/hallazgos.md, n.º 14). Ahora: un aviso claro.

export const BIRTH_DATE_MESSAGE = 'La fecha de nacimiento no es válida: escríbela como año-mes-día, por ejemplo 1985-03-27';

// undefined: no se tocó · null: vacía · 'AAAA-MM-DD': bien · si no, el aviso (400)
export function cleanBirthDate(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new BadRequestException(BIRTH_DATE_MESSAGE);
    return undefined; // una fecha de verdad: se guarda como venía
  }
  if (typeof value !== 'string') throw new BadRequestException(BIRTH_DATE_MESSAGE);
  const text = value.trim();
  if (!text) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (!m) throw new BadRequestException(BIRTH_DATE_MESSAGE);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new BadRequestException(BIRTH_DATE_MESSAGE);
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}
