import { foldText } from './affiliateSearch.js'

// Comparar con otra base de datos (ver ExternalCrossPanel): buscar, filtrar y
// paginar el resultado en la pantalla. El resultado ya está entero en el
// navegador (puede ser de cientos de miles de cédulas): se busca sobre todo y
// se pintan solo 50 por página.

export const PAGE_SIZE = 50

// Cómo está en la campaña una cédula que no es afiliado (ver ExternalCrossService.inCampaign).
// «person»: está en la campaña sin ser coordinador, líder ni afiliado (alguien del equipo, por ejemplo)
const ROLE_TEXT = {
  coordinator: 'Está en tu campaña como Coordinador',
  leader: 'Está en tu campaña como Líder',
  person: 'Está en tu campaña, pero no es afiliado',
}
export const inCampaignText = (rol) => ROLE_TEXT[rol] ?? ROLE_TEXT.person
export const ROLE_NAME = { coordinator: 'Coordinador', leader: 'Líder', person: 'Persona, no afiliado' }

// Las palabras buscadas: cada una tiene que estar en el nombre o en la cédula.
// Una cédula escrita con puntos o espacios ("1.098 765") también se encuentra.
function matcher(query) {
  const q = foldText(query).trim()
  if (!q) return null
  const words = q.split(/\s+/)
  const digits = q.replace(/[.\s-]/g, '')
  const byDigits = /^\d+$/.test(digits) ? digits : null
  return (text, cedula) => (byDigits && cedula.includes(byDigits)) || words.every((w) => text.includes(w))
}

// Una vez por resultado: el texto de cada fila ya sin tildes ni mayúsculas
export function indexMatches(coincidencias = []) {
  return coincidencias.map((m) => ({ ...m, key: foldText(`${m.nombre} ${m.cedula}`) }))
}

export function filterMatches(rows, { query = '', coordinator = '', leader = '' } = {}) {
  const match = matcher(query)
  return rows.filter(
    (r) =>
      (!coordinator || r.coordinatorCedula === coordinator) && (!leader || r.leaderCedula === leader) && (!match || match(r.key, r.cedula)),
  )
}

// Los coordinadores y los líderes que hay en el resultado, para los filtros
const byName = (a, b) => a.nombre.localeCompare(b.nombre, 'es')
export function coordinatorOptions(rows) {
  const seen = new Map()
  for (const r of rows) if (r.coordinatorCedula && !seen.has(r.coordinatorCedula)) seen.set(r.coordinatorCedula, r.coordinatorNombre)
  return [...seen].map(([cedula, nombre]) => ({ cedula, nombre })).sort(byName)
}
export function leaderOptions(rows, coordinator = '') {
  const seen = new Map()
  for (const r of rows) {
    if (coordinator && r.coordinatorCedula !== coordinator) continue
    if (!seen.has(r.leaderCedula)) seen.set(r.leaderCedula, r.leaderNombre)
  }
  return [...seen].map(([cedula, nombre]) => ({ cedula, nombre })).sort(byName)
}

// Las que no coinciden, cada una con cómo está en la campaña (o null si no está)
export function indexMisses(noCoincidencias = [], enCampana = []) {
  const known = new Map(enCampana.map((p) => [p.cedula, p]))
  return noCoincidencias.map((cedula) => {
    const inCampaign = known.get(cedula) ?? null
    return { cedula, inCampaign, key: foldText(`${inCampaign?.nombre ?? ''} ${cedula}`) }
  })
}

export function filterMisses(rows, { query = '', onlyInCampaign = false } = {}) {
  const match = matcher(query)
  return rows.filter((r) => (!onlyInCampaign || r.inCampaign) && (!match || match(r.key, r.cedula)))
}

// Una página de la lista: page empieza en 0 y se ajusta si quedó fuera
export function pageOf(list, page = 0, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(list.length / size))
  const current = Math.min(Math.max(0, page), pages - 1)
  const start = current * size
  return {
    items: list.slice(start, start + size),
    page: current,
    pages,
    from: list.length ? start + 1 : 0,
    to: Math.min(start + size, list.length),
    total: list.length,
  }
}

// «1–50 de 1.240» (o «Ninguno» si no hay)
export function pageText({ from, to, total }) {
  const n = (x) => x.toLocaleString('es-CO')
  return total === 0 ? 'Ninguno' : `${n(from)}–${n(to)} de ${n(total)}`
}
