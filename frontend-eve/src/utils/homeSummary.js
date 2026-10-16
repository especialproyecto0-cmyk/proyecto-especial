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

// "MARÍA FERNANDA GÓMEZ DE LA HOZ" → "María Fernanda Gómez de la Hoz"
const LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'los', 'y'])
export function titleCaseName(name) {
  return String(name ?? '')
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => (i > 0 && LOWER_WORDS.has(word) ? word : word[0].toLocaleUpperCase('es') + word.slice(1)))
    .join(' ')
}

// Aviso de Inicio: "Hoy cumplen 3" y "María Gómez, José Pérez y 1 más"
export function birthdayHeadline(list) {
  const n = list?.length ?? 0
  if (n === 0) return null
  const names = list.slice(0, 2).map((b) => titleCaseName(b.name))
  const rest = n - names.length
  const who = rest > 0 ? `${names.join(', ')} y ${rest} más` : names.join(' y ')
  return { title: n === 1 ? 'Hoy cumple 1' : `Hoy cumplen ${n}`, who }
}
