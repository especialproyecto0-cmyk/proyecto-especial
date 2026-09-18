// Traduce las filas SQL de affiliate_claim_attempts a las 2 listas del reporte
// de Organización: quién SÍ se quedó con un afiliado disputado ("ingresados")
// y quién lo intentó y no se quedó con él ("no ingresados", con el motivo).
//
// Regla de fondo (ver AffiliatesService): el primer Líder en registrar una
// cédula se la queda; los que llegan después quedan como intento, sin tocar
// al dueño. Funciones puras y aparte de la vista para poder probarlas solas.

export interface NoIngresadoRow {
  cedula: string;
  firstName: string;
  lastName: string;
  attemptedAt: string;
  ownerCedula: string | null;
  ownerFirstName: string | null;
  ownerLastName: string | null;
  ownerCoordinatorFirstName?: string | null;
  ownerCoordinatorLastName?: string | null;
}

export interface IngresadoRow {
  cedula: string;
  firstName: string;
  lastName: string;
  leaderCedula?: string | null;
  leaderFirstName?: string | null;
  leaderLastName?: string | null;
  otherLeaderCedula: string;
  otherLeaderFirstName: string | null;
  otherLeaderLastName: string | null;
  attemptedAt: string;
}

export interface NoIngresadoEntry {
  cedula: string;
  name: string;
  attemptedAt: string;
  owner: { cedula: string | null; name: string; coordinatorName: string | null };
}

export interface IngresadoEntry {
  cedula: string;
  name: string;
  leader: { cedula: string; name: string } | null;
  otherLeaders: { cedula: string; name: string; attemptedAt: string }[];
}

const fullName = (first?: string | null, last?: string | null) => `${first ?? ''} ${last ?? ''}`.trim();

export function toNoIngresados(rows: NoIngresadoRow[]): NoIngresadoEntry[] {
  return rows.map((r) => ({
    cedula: r.cedula,
    name: fullName(r.firstName, r.lastName),
    attemptedAt: r.attemptedAt,
    owner: {
      cedula: r.ownerCedula,
      name: fullName(r.ownerFirstName, r.ownerLastName),
      coordinatorName: r.ownerCoordinatorFirstName ? fullName(r.ownerCoordinatorFirstName, r.ownerCoordinatorLastName) : null,
    },
  }));
}

// Un afiliado disputado puede tener más de un intento perdido en su contra
// (varios líderes lo subieron); se agrupan bajo una sola entrada por cédula.
export function toIngresados(rows: IngresadoRow[]): IngresadoEntry[] {
  const byCedula = new Map<string, IngresadoEntry>();
  for (const r of rows) {
    let entry = byCedula.get(r.cedula);
    if (!entry) {
      entry = {
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName),
        leader: r.leaderCedula ? { cedula: r.leaderCedula, name: fullName(r.leaderFirstName, r.leaderLastName) } : null,
        otherLeaders: [],
      };
      byCedula.set(r.cedula, entry);
    }
    entry.otherLeaders.push({
      cedula: r.otherLeaderCedula,
      name: fullName(r.otherLeaderFirstName, r.otherLeaderLastName),
      attemptedAt: r.attemptedAt,
    });
  }
  return Array.from(byCedula.values());
}

// ---- Reporte del sistema completo (Informes → Cruces): una fila por intento,
// con los dos lados a la vez (quién ganó y quién perdió), lista para exportar. ----

export interface ClaimConflictRow {
  cedula: string;
  firstName: string;
  lastName: string;
  attemptedAt: string;
  winnerCedula: string | null;
  winnerFirstName: string | null;
  winnerLastName: string | null;
  winnerCoordinatorCedula: string | null;
  winnerCoordinatorFirstName: string | null;
  winnerCoordinatorLastName: string | null;
  loserCedula: string;
  loserFirstName: string | null;
  loserLastName: string | null;
  loserCoordinatorCedula: string | null;
  loserCoordinatorFirstName: string | null;
  loserCoordinatorLastName: string | null;
}

export interface ClaimConflict {
  cedula: string;
  name: string;
  attemptedAt: string;
  winner: { cedula: string | null; name: string; coordinatorCedula: string | null; coordinatorName: string };
  loser: { cedula: string; name: string; coordinatorCedula: string | null; coordinatorName: string };
}

export function toClaimConflicts(rows: ClaimConflictRow[]): ClaimConflict[] {
  return rows.map((r) => ({
    cedula: r.cedula,
    name: fullName(r.firstName, r.lastName),
    attemptedAt: r.attemptedAt,
    winner: {
      cedula: r.winnerCedula,
      name: fullName(r.winnerFirstName, r.winnerLastName),
      coordinatorCedula: r.winnerCoordinatorCedula,
      coordinatorName: fullName(r.winnerCoordinatorFirstName, r.winnerCoordinatorLastName),
    },
    loser: {
      cedula: r.loserCedula,
      name: fullName(r.loserFirstName, r.loserLastName),
      coordinatorCedula: r.loserCoordinatorCedula,
      coordinatorName: fullName(r.loserCoordinatorFirstName, r.loserCoordinatorLastName),
    },
  }));
}
