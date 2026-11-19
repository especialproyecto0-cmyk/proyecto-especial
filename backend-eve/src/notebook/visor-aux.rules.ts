// Reglas del Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014): el nombre que lleva y su
// usuario. Sin base de datos, para probarlas solas. El nombre que escribe el admin y la contraseña
// son las mismas reglas de los ayudantes del coordinador (coordinator-helpers.rules.ts).

const upper = (text: string) => text.trim().replace(/\s+/g, ' ').toUpperCase();

// Los nombres de la persona del auxiliar: los que escribió el admin, o «AUXILIAR 2» «DE CARLOS PÉREZ»
export function auxPersonName(name: string, number: number, visor: { firstName?: string | null; lastName?: string | null }) {
  if (name) {
    const [first, ...rest] = name.split(' ');
    return { firstName: first, lastName: rest.join(' ') };
  }
  const firstLast = upper(visor.lastName ?? '').split(' ')[0] ?? '';
  return { firstName: `AUXILIAR ${number}`, lastName: upper(`DE ${visor.firstName ?? ''} ${firstLast}`) };
}

// Lo que va antes de «.aux1» en el usuario: el nombre del Visor sin tildes ni espacios
// («carlos.perez»); si no tiene nombre, su usuario sin «.visor» («carlos.visor2» → «carlos»)
export function auxUsernameBase(visor: { username?: string | null; firstName?: string | null; lastName?: string | null }): string {
  const part = (text: string) =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  const first = part((visor.firstName ?? '').trim().split(/\s+/)[0] ?? '');
  const last = part((visor.lastName ?? '').trim().split(/\s+/)[0] ?? '');
  if (first) return [first, last].filter(Boolean).join('.');
  const fromUser = (visor.username ?? '').toLowerCase().replace(/\.visor\d*$/, '');
  return /^[a-z0-9]+(\.[a-z0-9]+)*$/.test(fromUser) ? fromUser.slice(0, 40) : 'visor';
}
