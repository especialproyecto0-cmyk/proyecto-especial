import { helperShortName } from './coordinator-helpers.rules.js';
import { isLeaderSheet } from './leader-digit.rules.js';

// El coordinador ve y maneja lo de sus ayudantes (docs/contexto.md, punto 39):
// su lista es lo suyo y lo de sus ayudantes, también lo de los que el admin ya
// quitó (sus planillas siguen con la cédula del coordinador, ver saveDraft y
// fromCoordinator). El ayudante sigue viendo solo lo suyo. Lo que digitó cada
// uno sigue a su nombre (planillas, verificador, calendario del admin).

export interface TeamUser {
  username: string;
  role: string;
}

// El ayudante y el líder que digita su propia gente (punto 91) ven solo lo suyo
export const ownOnly = (me: Pick<TeamUser, 'role'>): boolean => me.role === 'ayudante' || me.role === 'leader';

// La condición sobre «d» (el registro) y «s» (su planilla) para lo que ve
// quien entra; $n es el número de su dato en la consulta
export function teamScope(me: TeamUser, coordinatorCedula: string, n: number): { sql: string; value: string } {
  return ownOnly(me)
    ? { sql: `d."enteredBy" = $${n}`, value: me.username }
    : { sql: `s."fromCoordinator" = $${n}`, value: coordinatorCedula };
}

// Las planillas de un ayudante dicen «AYUDANTE» («MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ» o «AYUDANTE 2 DE …»)
export const isHelperSheet = (sheetName: string | null | undefined): boolean => !!sheetName && /\bAYUDANTE\b/i.test(sheetName);

// Lo de alguien que no es el coordinador: un ayudante o el líder que digita su propia gente («PEDRO GÓMEZ, LÍDER»)
export const isTeamSheet = (sheetName: string | null | undefined): boolean => isHelperSheet(sheetName) || isLeaderSheet(sheetName);

export interface TypedBy {
  username: string;
  // Corto: «MARÍA PÉREZ» o «AYUDANTE 2»
  name: string;
  // El admin ya lo quitó
  gone: boolean;
  // Su ayudante o el líder mismo (punto 91)
  kind: 'helper' | 'leader';
}

// Quién digitó un registro, para el coordinador: null si lo digitó él (o con
// otra cuenta suya); si no, su ayudante o el líder. current: los ayudantes que tiene hoy.
export function typedByOf(enteredBy: string, sheetName: string | null | undefined, me: string, current: ReadonlySet<string>): TypedBy | null {
  if (enteredBy === me || !isTeamSheet(sheetName)) return null;
  if (isLeaderSheet(sheetName)) return { username: enteredBy, name: helperShortName(sheetName!), gone: false, kind: 'leader' };
  return { username: enteredBy, name: helperShortName(sheetName!), gone: !current.has(enteredBy), kind: 'helper' };
}

export interface CorrectedBy {
  username: string | null;
  // «CARLOS RUIZ ORTIZ» o, si fue un ayudante, corto: «MARÍA PÉREZ»
  name: string;
  role: 'coordinator' | 'helper' | 'leader';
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
  const role = r.correctedByRole === 'helper' || r.correctedByRole === 'leader' ? r.correctedByRole : 'coordinator';
  return {
    username: r.correctedBy ?? null,
    name: role === 'coordinator' ? r.correctedByName : helperShortName(r.correctedByName),
    role,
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
  // null: el coordinador; si no, su ayudante o el líder (punto 91)
  kind: 'helper' | 'leader' | null;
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
    const row = out.get(key) ?? {
      username: who?.username ?? null,
      name: who?.name ?? null,
      gone: who?.gone ?? false,
      kind: who?.kind ?? null,
      sent: 0,
      toVerify: 0,
      returned: 0,
      notIn: 0,
      inBase: 0,
    };
    row.sent += r.sent ?? 0;
    row.toVerify += r.toVerify ?? 0;
    row.returned += r.returned ?? 0;
    row.notIn += r.notIn ?? 0;
    row.inBase += r.inBase ?? 0;
    out.set(key, row);
  }
  // Él primero; después sus ayudantes (los que siguen, antes que los que ya no están), por nombre;
  // al final el líder (si digita su propia gente)
  return [...out.values()].sort((a, b) => {
    if (!a.username || !b.username) return a.username ? 1 : b.username ? -1 : 0;
    if (a.kind !== b.kind) return a.kind === 'leader' ? 1 : -1;
    if (a.gone !== b.gone) return a.gone ? 1 : -1;
    return (a.name ?? '').localeCompare(b.name ?? '', 'es');
  });
}
