// Filtro por Grupo compartido por todos los informes y gráficas — un solo
// lugar que decide "qué cae dentro de este grupo", para que no haya un
// informe que lo calcule distinto a otro. groupCode vacío = todos los grupos.
//
// La pertenencia siempre sale del Coordinador: un Líder pertenece al grupo de
// su Coordinador, y un Afiliado al del Coordinador de su Líder.

export function coordinatorGroupCode(coordinator) {
  return coordinator?.groupCode ?? null
}

export function leaderGroupCode(leader, coordinatorsByCedula) {
  return leader?.coordinator?.groupCode ?? coordinatorGroupCode(coordinatorsByCedula?.get(leader?.coordinatorCedula)) ?? null
}

export function affiliateGroupCode(affiliate, coordinatorsByCedula) {
  const leader = affiliate?.leader
  return leader?.coordinator?.groupCode ?? coordinatorGroupCode(coordinatorsByCedula?.get(leader?.coordinatorCedula)) ?? null
}

// Recorta los tres conjuntos de una vez. Cualquiera puede venir vacío o no
// venir (ej. un informe que solo usa afiliados).
export function scopeByGroup({ coordinators = [], leaders = [], affiliates = [] }, groupCode) {
  if (!groupCode) return { coordinators, leaders, affiliates }
  const coordinatorsByCedula = new Map(coordinators.map((c) => [c.personCedula, c]))
  return {
    coordinators: coordinators.filter((c) => coordinatorGroupCode(c) === groupCode),
    leaders: leaders.filter((l) => leaderGroupCode(l, coordinatorsByCedula) === groupCode),
    affiliates: affiliates.filter((a) => affiliateGroupCode(a, coordinatorsByCedula) === groupCode),
  }
}

export function groupLabel(groups, groupCode) {
  if (!groupCode) return 'Todos los grupos'
  return groups.find((g) => g.code === groupCode)?.name ?? groupCode
}
