// Visitas de los Pedagogos a los Líderes (GET /pedagogy/visits): filtros,
// conteos y el Excel con toda la relación. Funciones puras, sin React, para
// probarlas solas (la pantalla está en pages/LeaderVisits.jsx).

export const VISIT_STATUS_LABEL = { ok: 'Todo bien', revisit: 'Volver a ver', flagged: 'Marcar para eliminar' }
export const VISIT_STATUSES = ['ok', 'revisit', 'flagged']

const name = (first, last) => `${first ?? ''} ${last ?? ''}`.trim()
export const leaderName = (v) => name(v.leaderFirstName, v.leaderLastName) || v.leaderCedula
export const coordinatorName = (v) => name(v.coordinatorFirstName, v.coordinatorLastName) || v.coordinatorCedula
export const pedagogoName = (v) => name(v.pedagogoFirstName, v.pedagogoLastName) || v.pedagogoCedula

// "2026-10-04" en la hora de quien mira (para filtrar por fecha).
export function localDay(value) {
  const d = new Date(value)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function localDateTime(value) {
  const d = new Date(value)
  const pad = (n) => String(n).padStart(2, '0')
  return `${localDay(value)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

// filters: { status, pedagogo, group, coordinator, from, to, q } — vacío = sin filtro.
export function filterVisits(visits, filters = {}) {
  const q = normalize(filters.q).trim()
  return visits.filter((v) => {
    if (filters.status && v.status !== filters.status) return false
    if (filters.pedagogo && v.pedagogoCedula !== filters.pedagogo) return false
    if (filters.group && v.groupCode !== filters.group) return false
    if (filters.coordinator && v.coordinatorCedula !== filters.coordinator) return false
    if (filters.from && localDay(v.createdAt) < filters.from) return false
    if (filters.to && localDay(v.createdAt) > filters.to) return false
    if (q && !(v.leaderCedula.includes(q) || normalize(leaderName(v)).includes(q) || normalize(v.notes).includes(q))) return false
    return true
  })
}

// "Marcados para eliminar" / "Volver a ver": los líderes cuyo estado de HOY es
// ese (el mismo que cuentan la pestaña e Inicio), no cualquier visita que lo
// haya dicho alguna vez.
export function withCurrentStatus(visits, status) {
  return visits.filter((v) => v.currentStatus === status)
}

// Cuántas hay de cada estado (con los demás filtros ya aplicados).
export function statusCounts(visits) {
  const counts = { all: visits.length, ok: 0, revisit: 0, flagged: 0 }
  for (const v of visits) if (counts[v.status] !== undefined) counts[v.status]++
  return counts
}

// Opciones de los filtros, sacadas de las mismas visitas, ordenadas por nombre.
export function visitFilterOptions(visits) {
  const collect = (key, label) => {
    const map = new Map()
    for (const v of visits) if (v[key] && !map.has(v[key])) map.set(v[key], label(v))
    return [...map].map(([value, text]) => ({ value, label: text })).sort((a, b) => a.label.localeCompare(b.label, 'es'))
  }
  return {
    pedagogos: collect('pedagogoCedula', pedagogoName),
    groups: collect('groupCode', (v) => v.groupName ?? v.groupCode),
    coordinators: collect('coordinatorCedula', coordinatorName),
  }
}

const yesNo = (value) => (value === true ? 'Sí' : value === false ? 'No' : '')

// Una fila de Excel por visita, con toda la relación.
export function visitExcelRows(visits) {
  return visits.map((v) => ({
    'Cédula líder': v.leaderCedula,
    Líder: leaderName(v),
    Teléfono: v.leaderPhone ?? '',
    'Teléfono 2': v.leaderPhone2 ?? '',
    Dirección: v.leaderAddress ?? '',
    Barrio: v.leaderNeighborhood ?? '',
    Municipio: v.leaderMunicipality ?? '',
    Coordinador: coordinatorName(v),
    'Cédula coordinador': v.coordinatorCedula ?? '',
    Grupo: v.groupName ?? v.groupCode ?? '',
    Estado: VISIT_STATUS_LABEL[v.status] ?? v.status,
    Pedagogo: pedagogoName(v),
    'Cédula pedagogo': v.pedagogoCedula ?? '',
    'Fecha de la visita': localDateTime(v.createdAt),
    'Visitas al líder': v.visitCount ?? '',
    '¿Tiene publicidad?': yesNo(v.hasPublicity),
    '¿Dirección correcta?': yesNo(v.addressCorrect),
    'Dirección sugerida': v.addressUnknown ? 'NO VIVE AHÍ (no se sabe la nueva)' : (v.suggestedAddress ?? ''),
    'Barrio sugerido': v.suggestedNeighborhood ?? '',
    '¿Teléfono correcto?': yesNo(v.phoneCorrect),
    'Teléfono sugerido': v.phoneUnknown ? 'NO SE SABE EL CORRECTO' : (v.suggestedPhone ?? ''),
    Comentario: v.notes ?? '',
    'Foto del líder': v.hasLeaderPhoto ? 'Sí' : 'No',
    'Foto de la casa': v.hasHousePhoto ? 'Sí' : 'No',
  }))
}

// La fila de una visita con la forma de líder que espera la ficha de notas
// (LeaderNotesView) — así tocar una visita abre la misma ficha de siempre.
export function visitAsLeader(v) {
  return {
    personCedula: v.leaderCedula,
    person: { firstName: v.leaderFirstName ?? '', lastName: v.leaderLastName ?? '' },
    pedagogyStatus: v.currentStatus,
    coordinatorCedula: v.coordinatorCedula,
    coordinator: { person: { firstName: v.coordinatorFirstName ?? '', lastName: v.coordinatorLastName ?? '' } },
  }
}

// Qué decir cuando no cargan: con el código del servidor, para saber si es que
// todavía no tiene esta versión (404, ej. mientras se publica) u otra cosa.
export function visitsLoadError(err) {
  const status = err?.response?.status
  if (!err?.response) return 'No hubo respuesta del servidor. Revisa la conexión y vuelve a intentar.'
  if (status === 404)
    return 'El servidor todavía no tiene esta versión (respondió 404). Espera a que termine de publicarse y vuelve a intentar.'
  const message = err.response.data?.message
  return `No se pudieron cargar las visitas (el servidor respondió ${status}${message ? `: ${message}` : ''}).`
}
