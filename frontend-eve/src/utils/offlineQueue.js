// Digitar sin señal en la app (en el computador o en el celular): lo que el
// digitador guarda sin conexión queda en ESTE equipo (localStorage, por
// campaña y usuario) y se sube solo cuando vuelve, en el orden en que se
// digitó, con las mismas reglas del servidor (ver useOfflineQueue y
// DigitizerPlanilla). Aquí, sin tocar la pantalla: guardar sin repetir, qué
// pasó al subir cada uno y el resumen.
//
// estado: { pending: [entrada], results: [resultado] }
//   entrada:   { id, kind, post, parentKey, parent, parentName, data, name, cedula, savedAt }
//   resultado: { id, kind, cedula, name, parentName, status: 'saved'|'same'|'cross'|'error', message, entry?, at }

const EMPTY = { pending: [], results: [] }
export const MAX_PENDING = 3000
const MAX_RESULTS = 500
const KEEP_RESULTS_MS = 7 * 24 * 60 * 60 * 1000

// De quién es lo guardado: la campaña y el usuario (lo de una campaña nunca
// se sube a otra, aunque el usuario se llame igual)
export function ownerOf(user) {
  if (!user?.username) return ''
  return user.campaign?.id != null ? `${user.campaign.id}:${user.username}` : user.username
}

export const queueKey = (owner) => `eve:sinSenal:${owner}`

// Quién está adentro en este equipo (el usuario que se guarda al entrar), o null
export function signedInUser(storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage?.getItem('user') ?? 'null')
  } catch {
    return null
  }
}

// ¿Sigue adentro quien guardó lo que se está subiendo? Todas las colas sin señal lo revisan antes de cada pedido al
// servidor: si mientras subía salió y entró otra persona en este equipo, lo que falta espera a que vuelva quien lo
// guardó. Antes seguía subiendo con la cuenta del que entró, a su campaña (docs/contexto.md, punto 53, tema 12).
// ownerOfUser: cómo se nombra al dueño en esa cola (ownerOf; el punto de transporte usa solo el usuario).
export function signedInAs(owner, ownerOfUser = ownerOf, storage = globalThis.localStorage) {
  return Boolean(owner) && ownerOfUser(signedInUser(storage)) === owner
}

// Lo mismo, para cortar a mitad de una subida de varios pasos. El error no trae respuesta del servidor: cada cola lo
// toma como «sin señal» y deja lo que falta guardado para después.
export const OTHER_PERSON = 'Entró otra persona en este equipo: lo guardado se sube cuando vuelva a entrar quien lo guardó.'
export function mustBeSignedIn(owner, ownerOfUser = ownerOf, storage = globalThis.localStorage) {
  if (!signedInAs(owner, ownerOfUser, storage)) throw Object.assign(new Error(OTHER_PERSON), { otherPerson: true })
}

// Lo subido hace más de 7 días ya no se muestra; lo que no entró (error) se
// queda hasta que lo reintente o lo descarte.
export function pruneResults(results, now = new Date()) {
  return results.filter((r) => r.status === 'error' || now.getTime() - new Date(r.at).getTime() < KEEP_RESULTS_MS)
}

export function readQueue(owner, storage = globalThis.localStorage, now = new Date()) {
  if (!owner || !storage) return EMPTY
  try {
    const parsed = JSON.parse(storage.getItem(queueKey(owner)) ?? 'null')
    return {
      pending: Array.isArray(parsed?.pending) ? parsed.pending : [],
      results: Array.isArray(parsed?.results) ? pruneResults(parsed.results, now) : [],
    }
  } catch {
    return EMPTY
  }
}

// false = no se pudo (sin espacio o sin almacenamiento)
export function writeQueue(owner, state, storage = globalThis.localStorage) {
  if (!owner || !storage) return false
  try {
    if (state.pending.length === 0 && state.results.length === 0) storage.removeItem(queueKey(owner))
    else storage.setItem(queueKey(owner), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

// Guardar uno sin conexión. La misma cédula en la misma planilla ya guardada
// en el equipo no se repite (duplicate).
export function addPending(state, entry, now = new Date()) {
  const duplicate = state.pending.find((p) => p.kind === entry.kind && p.parent === entry.parent && p.cedula === entry.cedula)
  if (duplicate) return { state, duplicate }
  if (state.pending.length >= MAX_PENDING) return { state, full: true }
  const id = `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return { state: { ...state, pending: [...state.pending, { ...entry, id, savedAt: now.toISOString() }] } }
}

// Sin respuesta del servidor (sin conexión, o tardó demasiado)
export const isNetworkError = (err) => !!err && !err.response
// No se llegó al servidor, o está caído o reiniciándose (502/503/504): se
// guarda en el equipo y se intenta después. Un 500 no: sería esa persona.
export const isUnreachable = (err) => isNetworkError(err) || [502, 503, 504].includes(err?.response?.status)

// Qué pasó al subir una entrada guardada. stop: 'network' (se sigue después)
// o 'session' (la sesión venció: se sigue al volver a entrar); con stop, la
// entrada se queda en el equipo.
export function syncOutcome(err) {
  if (isUnreachable(err) || err.response.status === 429) return { stop: 'network' }
  const status = err.response.status
  if (status === 401) return { stop: 'session' }
  const raw = err.response.data?.message
  const message = Array.isArray(raw) ? raw.join(' · ') : String(raw || 'No se pudo guardar')
  // 409: ya estaba, o es afiliada de otro líder (no entra, y el servidor anotó el cruce)
  if (status === 409) return { status: err.response.data?.kind === 'cross' ? 'cross' : 'same', message }
  return { status: 'error', message }
}

const entryOf = ({ kind, post, parentKey, parent, parentName, data, name, cedula }) => ({
  kind,
  post,
  parentKey,
  parent,
  parentName,
  data,
  name,
  cedula,
})

// Quitar del equipo la que ya se subió y anotar qué pasó (las de error
// guardan todo, para reintentarlas)
export function settle(state, entry, outcome, now = new Date()) {
  const result = {
    id: entry.id,
    kind: entry.kind,
    cedula: entry.cedula,
    name: entry.name,
    parentName: entry.parentName ?? '',
    status: outcome.status,
    message: outcome.message ?? '',
    ...(outcome.status === 'error' ? { entry: entryOf(entry) } : {}),
    at: now.toISOString(),
  }
  return {
    pending: state.pending.filter((p) => p.id !== entry.id),
    results: [result, ...state.results.filter((r) => r.id !== entry.id)].slice(0, MAX_RESULTS),
  }
}

// Una que no entró: otra vez a la fila (al final), o descartarla
export function retryResult(state, id, now = new Date()) {
  const result = state.results.find((r) => r.id === id && r.entry)
  if (!result) return { state }
  const added = addPending({ ...state, results: state.results.filter((r) => r.id !== id) }, result.entry, now)
  return added.duplicate || added.full ? { ...added, state } : added
}
export const dropResult = (state, id) => ({ ...state, results: state.results.filter((r) => r.id !== id) })
// «Listo»: se borra lo que ya entró (o ya estaba); lo que no entró se queda
export const clearDone = (state) => ({ ...state, results: state.results.filter((r) => r.status === 'error') })

const n = (value) => Number(value ?? 0).toLocaleString('es-CO')

// «8 entraron · 1 ya estaba · 1 cruce anotado · 2 no entraron»
export function resultsSummary(results) {
  const count = (status) => results.filter((r) => r.status === status).length
  const parts = []
  if (count('saved')) parts.push(`${n(count('saved'))} ${count('saved') === 1 ? 'entró' : 'entraron'}`)
  if (count('same')) parts.push(`${n(count('same'))} ya ${count('same') === 1 ? 'estaba' : 'estaban'}`)
  if (count('cross')) parts.push(`${n(count('cross'))} ${count('cross') === 1 ? 'cruce anotado' : 'cruces anotados'}`)
  if (count('error')) parts.push(`${n(count('error'))} no ${count('error') === 1 ? 'entró' : 'entraron'}`)
  return parts.join(' · ')
}

// «12 guardados en este equipo»
export const pendingText = (count) => `${n(count)} ${count === 1 ? 'guardado' : 'guardados'} en este equipo`

// Los de una planilla, por subir (los últimos arriba)
export const pendingFor = (pending, kind, parent) => pending.filter((p) => p.kind === kind && p.parent === parent).reverse()
