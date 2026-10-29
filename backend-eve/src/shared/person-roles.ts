import type { EntityManager } from 'typeorm';

// Los roles de una persona en la campaña: coordinador, líder, afiliado o una
// cuenta en la app (supervisor, digitador, pedagogo…). Sin ninguno sale
// «Sin rol en la campaña» (p. ej. un afiliado que se eliminó): ahí lo que
// digita un Digitador sí reemplaza sus datos, porque dejar los viejos no
// protege a nadie. Con alguno, no se tocan (ver EntryOptions).
export type PersonRole = 'coordinator' | 'leader' | 'affiliate' | 'account';

const ORDER: readonly PersonRole[] = ['coordinator', 'leader', 'affiliate', 'account'];
const LABEL: Record<PersonRole, string> = {
  coordinator: 'coordinador',
  leader: 'líder',
  affiliate: 'afiliado',
  account: 'usuario de la app',
};

// null: la cédula no está en la base. Una sola consulta (cada EXISTS va por
// la llave de su tabla).
export async function personRoles(manager: Pick<EntityManager, 'query'>, cedula: string): Promise<PersonRole[] | null> {
  const rows: Array<Partial<Record<PersonRole | 'person', boolean>>> = await manager.query(
    `SELECT EXISTS (SELECT 1 FROM persons WHERE cedula = $1) AS person,
            EXISTS (SELECT 1 FROM coordinators WHERE "personCedula" = $1) AS coordinator,
            EXISTS (SELECT 1 FROM leaders WHERE "personCedula" = $1) AS leader,
            EXISTS (SELECT 1 FROM affiliates WHERE "personCedula" = $1) AS affiliate,
            EXISTS (SELECT 1 FROM users WHERE "personCedula" = $1) AS account`,
    [cedula],
  );
  const row = rows?.[0];
  if (!row?.person) return null;
  return ORDER.filter((role) => row[role] === true);
}

// «líder» · «líder y afiliado» · «coordinador, líder y afiliado»
export function rolesText(roles: readonly PersonRole[]): string {
  const labels = roles.map((role) => LABEL[role]);
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} y ${labels[labels.length - 1]}` : (labels[0] ?? '');
}

// Lo que se le dice al Digitador al guardar a alguien que ya estaba en la
// base (role: con qué rol lo está digitando). null: era nueva.
export function existingPersonMessage(roles: readonly PersonRole[] | null, role: string, inSheets = false): string | null {
  if (!roles) return null;
  if (!roles.length) {
    return inSheets
      ? `Ya estaba en la base sin rol: al integrar la planilla queda como ${role} con los datos que escribiste.`
      : `Ya estaba en la base sin rol: quedó como ${role} con los datos que escribiste.`;
  }
  return inSheets
    ? `Ya está en la base como ${rolesText(roles)}: al integrar la planilla queda también como ${role}, sin cambiar sus nombres ni sus datos (lo que escribiste solo llena lo que le falte).`
    : `Ya está en la base como ${rolesText(roles)}: quedó también como ${role}, sin cambiar sus nombres ni sus datos (lo que escribiste solo llenó lo que le faltaba).`;
}
