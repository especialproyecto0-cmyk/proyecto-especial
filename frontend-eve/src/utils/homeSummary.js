// Qué hay por hacer, sacado de las cifras de GET /lookup/summary — solo lo
// que tenga algo pendiente (> 0) y lleve a una pantalla que este rol tenga.
// view: la pestaña interna a abrir (?vista=, ver PedagogyAdminPanel/AffiliatePedagogyAdminPanel).
// Ordenado por urgencia: primero lo que bloquea a otros (fotos esperando
// validación, gente sin cruzar), después lo de campo.
export function pendingActions(summary, allowedIds) {
  if (!summary) return []
  const actions = [
    {
      id: 'photos',
      count: summary.photos.uploaded,
      label: (n) => `${n === 1 ? 'foto espera' : 'fotos esperan'} validación`,
      target: 'review',
      cta: 'Revisar fotos',
    },
    {
      id: 'notCrossed',
      count: summary.census.notCrossed,
      label: (n) => `${n === 1 ? 'afiliado sin cruzar' : 'afiliados sin cruzar'} con el censo`,
      target: 'census',
      cta: 'Cruzar censo',
    },
    {
      id: 'leadersFlagged',
      count: summary.leaderPedagogy.flagged,
      label: (n) => `${n === 1 ? 'líder marcado' : 'líderes marcados'} para eliminar en Pedagogía`,
      target: 'pedagogy',
      sub: 'leaders',
      view: 'marcados',
      cta: 'Ver marcados',
    },
    {
      id: 'leadersRevisit',
      count: summary.leaderPedagogy.revisit,
      label: (n) => `${n === 1 ? 'líder' : 'líderes'} para volver a ver en Pedagogía`,
      target: 'pedagogy',
      sub: 'leaders',
      view: 'volver-a-ver',
      cta: 'Ver pendientes',
    },
    {
      id: 'affiliatesFlagged',
      count: summary.affiliatePedagogy.flagged,
      label: (n) => `${n === 1 ? 'afiliado marcado' : 'afiliados marcados'} para eliminar en Pedagogía`,
      target: 'pedagogy',
      sub: 'affiliates',
      view: 'marcados',
      cta: 'Ver marcados',
    },
  ]
  return actions
    .filter((a) => a.count > 0 && allowedIds.includes(a.target))
    .map((a) => ({
      id: a.id,
      count: a.count,
      text: a.label(a.count),
      target: a.target,
      sub: a.sub ?? null,
      view: a.view ?? null,
      cta: a.cta,
    }))
}

export function percentOf(part, total) {
  return total > 0 ? Math.round((part / total) * 100) : 0
}
