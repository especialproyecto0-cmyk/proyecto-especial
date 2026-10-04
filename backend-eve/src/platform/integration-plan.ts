// "Integrar campaña": copiar la estructura de una campaña (origen) dentro de
// otra (destino). Aquí solo se DECIDE qué pasa con cada fila — funciones puras,
// sin base de datos, para poder probar las reglas solas (ver
// campaign-ops.service.ts para la parte que escribe).
//
// Reglas (copia: el origen no se toca, y repetirla solo agrega lo nuevo):
// - Coordinador/Líder que ya existe en el destino: se queda como está (en su
//   grupo / con su coordinador). A diferencia de una carga de Excel, integrar
//   nunca reorganiza la estructura del destino.
// - Coordinador nuevo: entra al grupo de la integración (uno por campaña de
//   origen). Líder nuevo: con su mismo coordinador (que ya existe en el
//   destino, o entra en esta misma integración).
// - Afiliado: gana quien lo tenía primero, como en cualquier carga. Si ya es
//   afiliado de OTRO líder en el destino, no se mueve y queda como intento
//   perdido ("Cruzado no ingresado" en el reporte de cruces) — salvo el propio
//   líder como su afiliado, que en las cargas tampoco se reporta.
// - Persona que ya existe en el destino: se conservan sus datos; solo se
//   rellenan los campos que el destino tiene vacíos.

export interface IntegrationSource {
  coordinators: Array<{ cedula: string }>;
  leaders: Array<{ cedula: string; coordinatorCedula: string }>;
  affiliates: Array<{ cedula: string; leaderCedula: string }>;
}

export interface IntegrationDestination {
  coordinators: Set<string>;
  leaders: Set<string>;
  affiliateLeader: Map<string, string>; // cédula del afiliado -> su líder en el destino
  persons: Set<string>;
  claims: Set<string>; // `${cédula}|${líder que lo intentó}` ya registrados
}

export interface IntegrationPlan {
  newCoordinators: string[];
  keptCoordinators: string[];
  newLeaders: string[];
  keptLeaders: string[];
  newAffiliates: string[];
  // Líderes nuevos que el origen no traía como su propio afiliado: el
  // destino los agrega, igual que cualquier alta de líder.
  selfAffiliates: string[];
  sameLeaderAffiliates: number;
  conflicts: Array<{ cedula: string; attemptedLeaderCedula: string; ownerLeaderCedula: string }>;
  newClaims: Array<{ cedula: string; attemptedLeaderCedula: string }>;
  newPersons: string[];
  existingPersons: string[];
  skipped: number; // filas del origen sin su padre (no debería pasar)
}

export function planIntegration(src: IntegrationSource, dst: IntegrationDestination): IntegrationPlan {
  const newCoordinators: string[] = [];
  const keptCoordinators: string[] = [];
  for (const c of src.coordinators) (dst.coordinators.has(c.cedula) ? keptCoordinators : newCoordinators).push(c.cedula);
  const coordinatorsAfter = new Set([...dst.coordinators, ...newCoordinators]);

  let skipped = 0;
  const newLeaders: string[] = [];
  const keptLeaders: string[] = [];
  for (const l of src.leaders) {
    if (dst.leaders.has(l.cedula)) keptLeaders.push(l.cedula);
    else if (coordinatorsAfter.has(l.coordinatorCedula)) newLeaders.push(l.cedula);
    else skipped++;
  }
  const leadersAfter = new Set([...dst.leaders, ...newLeaders]);

  const newAffiliates: string[] = [];
  const conflicts: IntegrationPlan['conflicts'] = [];
  const newClaims: IntegrationPlan['newClaims'] = [];
  let sameLeaderAffiliates = 0;
  for (const a of src.affiliates) {
    const owner = dst.affiliateLeader.get(a.cedula);
    if (owner === undefined) {
      if (leadersAfter.has(a.leaderCedula)) newAffiliates.push(a.cedula);
      else skipped++;
    } else if (owner === a.leaderCedula) {
      sameLeaderAffiliates++;
    } else {
      conflicts.push({ cedula: a.cedula, attemptedLeaderCedula: a.leaderCedula, ownerLeaderCedula: owner });
      const isSelf = a.cedula === a.leaderCedula;
      if (!isSelf && !dst.claims.has(`${a.cedula}|${a.leaderCedula}`)) newClaims.push({ cedula: a.cedula, attemptedLeaderCedula: a.leaderCedula });
    }
  }

  const willBeAffiliate = new Set([...dst.affiliateLeader.keys(), ...newAffiliates]);
  const selfAffiliates = newLeaders.filter((l) => !willBeAffiliate.has(l));

  const involved = new Set<string>([
    ...src.coordinators.map((c) => c.cedula),
    ...src.leaders.map((l) => l.cedula),
    ...src.affiliates.map((a) => a.cedula),
  ]);
  const created = new Set([...newCoordinators, ...newLeaders, ...newAffiliates]);
  const newPersons = [...created].filter((c) => !dst.persons.has(c));
  const existingPersons = [...involved].filter((c) => dst.persons.has(c));

  return {
    newCoordinators,
    keptCoordinators,
    newLeaders,
    keptLeaders,
    newAffiliates,
    selfAffiliates,
    sameLeaderAffiliates,
    conflicts,
    newClaims,
    newPersons,
    existingPersons,
    skipped,
  };
}

// Código del grupo donde entran los coordinadores nuevos de una campaña de
// origen — el mismo cada vez, así integrarla de nuevo usa el mismo grupo.
export function integrationGroupCode(sourceCampaignId: number): string {
  return `INT-${sourceCampaignId}`;
}

// Lo que se le muestra al Super Admin antes de confirmar (y después).
export function summarizePlan(plan: IntegrationPlan) {
  return {
    newCoordinators: plan.newCoordinators.length,
    keptCoordinators: plan.keptCoordinators.length,
    newLeaders: plan.newLeaders.length,
    keptLeaders: plan.keptLeaders.length,
    newAffiliates: plan.newAffiliates.length + plan.selfAffiliates.length,
    sameLeaderAffiliates: plan.sameLeaderAffiliates,
    conflicts: plan.conflicts.length,
    newPersons: plan.newPersons.length,
    existingPersons: plan.existingPersons.length,
    skipped: plan.skipped,
  };
}
