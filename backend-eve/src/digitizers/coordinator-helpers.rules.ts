import { randomInt } from 'node:crypto';

// Reglas de los Ayudantes de un coordinador (ver coordinator-helpers.service.ts):
// el nombre que llevan, su usuario y su contraseña. Sin base de datos, para probarlas solas.

// Hasta cuántos caracteres puede tener el nombre que escribe el admin
const NAME_MAX = 60;

// En mayúsculas y sin espacios de más, como se guardan los nombres
const upper = (text: string) => text.trim().replace(/\s+/g, ' ').toUpperCase();

// El nombre que escribe el admin (opcional): '' si no puso nada
export function cleanHelperName(input: unknown): string | { error: string } {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') return { error: 'El nombre no es válido' };
  const name = upper(input);
  if (name.length > NAME_MAX) return { error: `El nombre puede tener hasta ${NAME_MAX} letras` };
  if (name && !/^[A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ .'-]*$/.test(name)) return { error: 'El nombre solo puede llevar letras' };
  return name;
}

// Los nombres de la persona del Ayudante: los que escribió el admin, o «AYUDANTE 2» «DE CARLOS RUIZ»
export function helperPersonName(name: string, number: number, coordinator: { firstName?: string | null; lastName?: string | null }) {
  if (name) {
    const [first, ...rest] = name.split(' ');
    return { firstName: first, lastName: rest.join(' ') };
  }
  const firstLast = upper(coordinator.lastName ?? '').split(' ')[0] ?? '';
  return { firstName: `AYUDANTE ${number}`, lastName: upper(`DE ${coordinator.firstName ?? ''} ${firstLast}`) };
}

// Cómo sale en la planilla, el verificador y el calendario: «MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ
// ORTIZ»; el que no tiene nombre ya lo dice («AYUDANTE 2 DE CARLOS RUIZ»)
export function helperLabel(helperName: string, coordinatorName: string): string {
  const name = upper(helperName);
  if (!name) return `AYUDANTE DE ${upper(coordinatorName)}`;
  return name.startsWith('AYUDANTE ') ? name : `${name}, AYUDANTE DE ${upper(coordinatorName)}`;
}

// Lo que va antes de «.ay1» en el usuario: «carlos.ruiz» (sin tildes ni espacios)
export function helperUsernameBase(coordinator: { firstName?: string | null; lastName?: string | null }): string {
  const part = (text: string) =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]/g, '');
  const first = part((coordinator.firstName ?? '').trim().split(/\s+/)[0] ?? '');
  const last = part((coordinator.lastName ?? '').trim().split(/\s+/)[0] ?? '');
  return [first || 'coordinador', last].filter(Boolean).join('.');
}

// 8 letras y números al azar, sin los que se confunden (0/O, 1/l/I), como las demás cuentas
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function helperPassword(): string {
  let out = '';
  for (let i = 0; i < 8; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

// Corto, para las listas del coordinador: «MARÍA PÉREZ» o «AYUDANTE 2»
export function helperShortName(label: string): string {
  const name = upper(label);
  if (name.includes(',')) return name.split(',')[0].trim();
  return name.replace(/ DE .*$/, '');
}
