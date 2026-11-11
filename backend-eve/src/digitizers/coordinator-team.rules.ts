import { helperShortName } from './coordinator-helpers.rules.js';

// El coordinador ve y maneja lo de sus ayudantes (docs/contexto.md, punto 39):
// su lista es lo suyo y lo de sus ayudantes, también lo de los que el admin ya
// quitó (sus planillas siguen con la cédula del coordinador, ver saveDraft y
// fromCoordinator). El ayudante sigue viendo solo lo suyo. Lo que digitó cada
// uno sigue a su nombre (planillas, verificador, calendario del admin).

export interface TeamUser {
  username: string;
  role: string;
}

// La condición sobre «d» (el registro) y «s» (su planilla) para lo que ve
// quien entra; $n es el número de su dato en la consulta
export function teamScope(me: TeamUser, coordinatorCedula: string, n: number): { sql: string; value: string } {
  return me.role === 'ayudante'
    ? { sql: `d."enteredBy" = $${n}`, value: me.username }
    : { sql: `s."fromCoordinator" = $${n}`, value: coordinatorCedula };
}

// Las planillas de un ayudante dicen «AYUDANTE» («MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ» o «AYUDANTE 2 DE …»)
export const isHelperSheet = (sheetName: string | null | undefined): boolean => !!sheetName && /\bAYUDANTE\b/i.test(sheetName);

export interface TypedBy {
  username: string;
  // Corto: «MARÍA PÉREZ» o «AYUDANTE 2»
  name: string;
  // El admin ya lo quitó
  gone: boolean;
}

// Quién digitó un registro, para el coordinador: null si lo digitó él (o con
// otra cuenta suya); si no, su ayudante. current: los ayudantes que tiene hoy.
export function typedByOf(enteredBy: string, sheetName: string | null | undefined, me: string, current: ReadonlySet<string>): TypedBy | null {
  if (enteredBy === me || !isHelperSheet(sheetName)) return null;
  return { username: enteredBy, name: helperShortName(sheetName!), gone: !current.has(enteredBy) };
}

export interface CorrectedBy {
  username: string | null;
  // «CARLOS RUIZ ORTIZ» o, si fue un ayudante, corto: «MARÍA PÉREZ»
  name: string;
  role: 'coordinator' | 'helper';
  at: Date;
}

// Quién corrigió lo devuelto (antes no se guardaba: entonces null y se dice solo «Corregido»)
export function correctedByOf(r: {
  correctedAt?: Date | null;
  correctedBy?: string | null;
  correctedByName?: string | null;
  correctedByRole?: string | null;
}): CorrectedBy | null {
  if (!r.correctedAt || !r.correctedByName) return null;
  const helper = r.correctedByRole === 'helper';
  return {
    username: r.correctedBy ?? null,
    name: helper ? helperShortName(r.correctedByName) : r.correctedByName,
    role: helper ? 'helper' : 'coordinator',
    at: r.correctedAt,
  };
}

// Lo de cada uno con un líder (o en total): enviados, por verificar, por
// corregir, no entraron y cuántos están en la base
export interface TypistCounts {
  sent: number;
  toVerify: number;
  returned: number;
  notIn: number;
  inBase: number;
}

export interface TypistRow extends TypistCounts {
  // null: el coordinador (lo suyo)
  username: string | null;
  name: string | null;
  gone: boolean;
}

// Junta por persona lo que vino por usuario: las cuentas del coordinador van
// juntas como «suyo» (username null). sheetName: el nombre de su planilla más nueva.
export function typistRows(
  rows: Array<{ username: string; sheetName: string | null } & Partial<TypistCounts>>,
  me: string,
  current: ReadonlySet<string>,
): TypistRow[] {
  const out = new Map<string, TypistRow>();
  for (const r of rows) {
    const who = typedByOf(r.username, r.sheetName, me, current);
    const key = who?.username ?? '';
    const row = out.get(key) ?? { username: who?.username ?? null, name: who?.name ?? null, gone: who?.gone ?? false, sent: 0, toVerify: 0, returned: 0, notIn: 0, inBase: 0 };
    row.sent += r.sent ?? 0;
    row.toVerify += r.toVerify ?? 0;
    row.returned += r.returned ?? 0;
    row.notIn += r.notIn ?? 0;
    row.inBase += r.inBase ?? 0;
    out.set(key, row);
  }
  // Él primero; después sus ayudantes (los que siguen, antes que los que ya no están), por nombre
  return [...out.values()].sort((a, b) => {
    if (!a.username || !b.username) return a.username ? 1 : b.username ? -1 : 0;
    if (a.gone !== b.gone) return a.gone ? 1 : -1;
    return (a.name ?? '').localeCompare(b.name ?? '', 'es');
  });
}
