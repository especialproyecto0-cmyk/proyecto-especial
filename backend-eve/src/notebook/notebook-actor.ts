// Quién usa la libreta (docs/contexto.md, punto 60; ADR 0014). La libreta es del Visor
// (ownerUserId); su Auxiliar trabaja en ella con su propia cuenta. Reglas, sin base de datos:
// - Todo lo que hace el auxiliar queda en la libreta del Visor, con su nombre (authorUserId,
//   authorName). Lo de antes, sin autor, es del Visor.
// - Notas: el Visor las ve todas (las suyas y las de sus auxiliares); el auxiliar, solo las suyas.
// - Corregir y borrar: el Visor, todo lo de su libreta; el auxiliar, solo lo que creó él.
// - Reuniones y contactos los ven los dos: el auxiliar pasa lista y sube fotos en cualquiera.

export interface NotebookActor {
  // users.id del Visor dueño de la libreta
  owner: number;
  // users.id de quien hace la acción (el Visor o su auxiliar)
  userId: number;
  // Su nombre, como sale en la libreta («Ana Rojas»)
  name: string;
  // El nombre del Visor («Carlos Pérez»)
  ownerName: string;
  aux: boolean;
}

// De quién son las notas que se ven: todas las de la libreta (un número: el Visor, o el Admin con
// el código) o solo las que escribió el auxiliar
export type NotesOf = number | { owner: number; author: number };

export const notesOf = (a: NotebookActor): NotesOf => (a.aux ? { owner: a.owner, author: a.userId } : a.owner);
export const ownerOfNotes = (s: NotesOf): number => (typeof s === 'number' ? s : s.owner);

// La condición de las notas que se ven, para una consulta cuyo $1 es el dueño. Si es un auxiliar,
// agrega su id al final de params y la condición de autor con ese número.
export function notesWhere(s: NotesOf, alias: string, params: unknown[]): string {
  const base = `${alias}"ownerUserId" = $1`;
  if (typeof s === 'number') return base;
  params.push(s.author);
  return `${base} AND ${alias}"authorUserId" = $${params.length}`;
}

// Lo que guarda una cosa nueva: quién la hizo (null si es el Visor, como lo de antes)
export const authorOf = (a: NotebookActor | undefined): { authorUserId: number | null; authorName: string | null } =>
  a?.aux ? { authorUserId: a.userId, authorName: a.name.slice(0, 160) } : { authorUserId: null, authorName: null };

// ¿Puede corregir o borrar algo que creó authorUserId? Sin actor: el código de antes (el Visor)
export const canChange = (a: NotebookActor | undefined, authorUserId: number | null | undefined): boolean =>
  !a || !a.aux || (authorUserId ?? null) === a.userId;

export const NOT_YOURS = 'Esto lo creó otra persona. Solo lo puede cambiar o borrar quien lo creó, o el Visor.';
export const VISOR_GONE = 'El Visor al que ayudas ya no está en la campaña. Habla con el admin.';
export const VISOR_SUSPENDED = 'La cuenta del Visor al que ayudas está suspendida. Habla con el admin.';
export const VISOR_EXPIRED = 'Al Visor al que ayudas se le venció el plazo de acceso, y con él el tuyo. Habla con el admin.';

// Quién lo creó, para la pantalla («Creada por …»), solo cuando dice algo: el Visor ve el nombre del
// auxiliar en lo que hizo un auxiliar (lo suyo, nada); el auxiliar ve «tú» o el nombre de quien lo creó
export function byLabel(a: NotebookActor | undefined, row: { authorUserId?: number | null; authorName?: string | null }): string | null {
  const author = row.authorUserId ?? null;
  if (!a || !a.aux) return author === null ? null : (row.authorName ?? 'un auxiliar');
  if (author === a.userId) return 'tú';
  return author === null ? a.ownerName : (row.authorName ?? 'un auxiliar');
}
