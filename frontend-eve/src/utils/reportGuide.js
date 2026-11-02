// Asistente "¿Qué informe necesito?" de Informes: dos preguntas (¿de quién?
// y ¿qué necesitas?) que llevan a los informes que ya existen. No reemplaza
// ninguno — cada informe sigue exportando exactamente sus mismas columnas —,
// solo ayuda a encontrar el correcto entre los 18 sin conocerlos de antemano.

export const GUIDE_SCOPES = [
  { id: 'campaign', label: 'Toda la campaña' },
  { id: 'coordinator', label: 'Por coordinador' },
  { id: 'leader', label: 'Por líder' },
]

export const GUIDE_NEEDS = [
  { id: 'totals', label: 'Cuántos hay' },
  { id: 'list', label: 'Quiénes son (listado)' },
  { id: 'where', label: 'En qué puestos votan' },
  { id: 'quality', label: 'Qué hay que corregir' },
]

// [alcance][necesidad] → informes sugeridos, el más directo primero.
const GUIDE = {
  campaign: {
    totals: ['campaignSummary', 'consolidated', 'summary'],
    list: ['affiliates', 'detailedRoster', 'directory', 'birthdays'],
    where: ['distribution', 'consolidated'],
    quality: ['notfound', 'claims'],
  },
  coordinator: {
    totals: ['coordinatorTotals', 'consolidated', 'summary', 'coordinators'],
    list: ['coordinators', 'fullCoordinator', 'directory', 'birthdays', 'personSheets'],
    where: ['byCoordinatorVoting', 'locality', 'consolidated'],
    quality: ['claims', 'fullCoordinator'],
  },
  leader: {
    totals: ['coordinators', 'summary'],
    list: ['leaders', 'detailedRoster', 'personSheets'],
    where: ['detailedRoster'],
    quality: ['claims', 'notfound'],
  },
}

// availableIds: los informes que este rol ve (ej. Supervisor no ve Credenciales).
export function guideResults(scope, need, availableIds) {
  if (!scope || !need) return []
  return (GUIDE[scope]?.[need] ?? []).filter((id) => availableIds.includes(id))
}

export function allGuideReportIds() {
  return [...new Set(Object.values(GUIDE).flatMap((byNeed) => Object.values(byNeed).flat()))]
}
