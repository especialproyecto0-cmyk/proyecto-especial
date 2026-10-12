import { BadRequestException } from '@nestjs/common';

// Listas que llegan del navegador para operaciones en bloque (asignar o quitar
// muchos de una vez). Se limpian igual en todas partes: sin repetidos, sin
// vacíos, y con un tope para que un cuerpo gigante no se vuelva una consulta
// gigante. El tope es generoso: una campaña grande tiene unos pocos miles de líderes.
export const BULK_MAX = 5000;

function capped<T>(list: T[], max: number): T[] {
  if (list.length > max) throw new BadRequestException(`Son demasiados de una vez (máximo ${max.toLocaleString('es-CO')})`);
  return list;
}

// Ids numéricos (de asignaciones, llamadas...): enteros positivos.
export function cleanIds(value: unknown, max = BULK_MAX): number[] {
  const list = Array.isArray(value) ? [...new Set(value.map(Number).filter((id) => Number.isInteger(id) && id > 0))] : [];
  return capped(list, max);
}

// Cédulas: texto sin espacios a los lados.
export function cleanCedulas(value: unknown, max = BULK_MAX): string[] {
  const list = Array.isArray(value)
    ? [...new Set(value.filter((c) => typeof c === 'string' || typeof c === 'number').map((c) => String(c).trim()).filter(Boolean))]
    : [];
  return capped(list, max);
}
