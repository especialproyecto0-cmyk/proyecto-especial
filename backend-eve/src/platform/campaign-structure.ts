// La estructura de UNA campaña (quién es coordinador, líder o afiliado de
// quién) en memoria, y lo que se calcula sobre ella para cruzar campañas por
// partes: "el coordinador X de esta contra el líder Y de aquella". Funciones
// puras, sin base de datos (ver campaign-ops.service.ts para la carga).

export interface CampaignStructure {
  coordinators: Map<string, string | null>; // cédula -> código de su grupo
  leaders: Map<string, string>; // cédula -> cédula de su coordinador
  affiliates: Map<string, string>; // cédula -> cédula de su líder
}

// Qué parte de una campaña se cruza: toda, un coordinador (él, sus líderes y
// los afiliados de esos líderes) o un líder (él y sus afiliados).
export type CampaignScope = { kind: 'campaign' } | { kind: 'coordinator'; cedula: string } | { kind: 'leader'; cedula: string };

// 'coordinator:123', 'leader:456' o vacío (toda la campaña). null = inválido.
export function parseScope(value: unknown): CampaignScope | null {
  if (value === undefined || value === null || value === '' || value === 'campaign') return { kind: 'campaign' };
  const match = /^(coordinator|leader):(\S+)$/.exec(String(value).trim());
  if (!match) return null;
  return { kind: match[1] as 'coordinator' | 'leader', cedula: match[2] };
}

export function scopeExists(st: CampaignStructure, scope: CampaignScope): boolean {
  if (scope.kind === 'coordinator') return st.coordinators.has(scope.cedula);
  if (scope.kind === 'leader') return st.leaders.has(scope.cedula);
  return true;
}

// Las personas que caen dentro de esa parte de la campaña.
export function peopleInScope(st: CampaignStructure, scope: CampaignScope): Set<string> {
  if (scope.kind === 'campaign') return new Set([...st.coordinators.keys(), ...st.leaders.keys(), ...st.affiliates.keys()]);
  const leaders = new Set<string>();
  const people = new Set<string>([scope.cedula]);
  if (scope.kind === 'leader') leaders.add(scope.cedula);
  else for (const [leader, coordinator] of st.leaders) if (coordinator === scope.cedula) leaders.add(leader);
  for (const leader of leaders) people.add(leader);
  for (const [affiliate, leader] of st.affiliates) if (leaders.has(leader)) people.add(affiliate);
  return people;
}

export type StructureRole = 'coordinator' | 'leader' | 'affiliate';

// El papel más alto de una persona en la campaña y de quién depende. Un
// líder que además es afiliado de otro conserva ese dato en leaderCedula.
export function roleOf(
  st: CampaignStructure,
  cedula: string,
): { role: StructureRole; leaderCedula: string | null; coordinatorCedula: string | null; groupCode: string | null } | null {
  const ownLeader = st.affiliates.get(cedula);
  const leaderCedula = ownLeader !== undefined && ownLeader !== cedula ? ownLeader : null;
  if (st.coordinators.has(cedula)) return { role: 'coordinator', leaderCedula, coordinatorCedula: cedula, groupCode: st.coordinators.get(cedula) ?? null };
  if (st.leaders.has(cedula)) {
    const coordinatorCedula = st.leaders.get(cedula)!;
    return { role: 'leader', leaderCedula, coordinatorCedula, groupCode: st.coordinators.get(coordinatorCedula) ?? null };
  }
  if (ownLeader !== undefined) {
    const coordinatorCedula = st.leaders.get(ownLeader) ?? null;
    return { role: 'affiliate', leaderCedula: ownLeader, coordinatorCedula, groupCode: coordinatorCedula ? (st.coordinators.get(coordinatorCedula) ?? null) : null };
  }
  return null;
}
