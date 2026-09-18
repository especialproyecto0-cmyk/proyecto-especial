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
