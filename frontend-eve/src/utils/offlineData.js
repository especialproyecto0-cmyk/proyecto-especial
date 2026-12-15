import { isUnreachable, ownerOf, queueKey, readQueue, signedInUser } from './offlineQueue.js'

// Lo que el digitador necesita para trabajar sin internet con la copia de EVE
// en el equipo (ver utils/appCopy.js): su cuenta, sus líderes o coordinadores,
// los grupos y los barrios. Se guarda en ESTE equipo cada vez que se pide con
// internet, y sin señal se usa lo guardado. Solo para el digitador y solo lo
// suyo (nunca los afiliados de las planillas); se borra al salir y cuando
// entra otra persona. Lo digitado sin subir NO se borra (ver offlineQueue.js).
// Con la misma llave (keptKey) va lo de cada persona que lleva datos de otras:
// lo del punto de transporte y a quién escogió en Distancia.

const PREFIX = 'eve:datos:'
const DRAFT_PREFIX = 'eve:borrador:'

// Lo que se guarda de una persona en este equipo: se borra con forgetKept
export const keptKey = (owner, name) => `${PREFIX}${owner}:${name}`

// De antes: se guardaba sin dueño y no se borraba al salir (Distancia y el punto de transporte; docs/contexto.md,
// punto 53, tema 12), o con dueño pero fuera de esta limpieza (las reuniones de la libreta, hallazgo n.º 68). Ya no
// se escribe; se borra donde haya quedado.
const OLD_KEYS = ['eve.walk']
const OLD_PREFIXES = ['eve-punto:', 'eve:libreta:reuniones:']
const isOld = (key) => OLD_KEYS.includes(key) || OLD_PREFIXES.some((prefix) => key?.startsWith(prefix))

// Avisa que no hay señal (lo escucha useOfflineQueue)
export const NO_SIGNAL_EVENT = 'eve:sin-senal'

// Quiénes digitan (y guardan en el equipo): el digitador y el coordinador que digita (y el líder
// que digita su propia gente, punto 91)
export const DIGITS_OFFLINE = ['digitador', 'coordinator', 'ayudante', 'encargado_punto', 'leader']

// De quién guardar: quien digita y está adentro ('' = nadie, no se guarda)
export function keptOwner(storage = globalThis.localStorage) {
  try {
    const user = JSON.parse(storage?.getItem('user') ?? 'null')
    return DIGITS_OFFLINE.includes(user?.role) ? ownerOf(user) : ''
  } catch {
    return ''
  }
}

export function keep(owner, name, data, storage = globalThis.localStorage, now = new Date()) {
  if (!owner || !storage) return
  try {
    storage.setItem(keptKey(owner, name), JSON.stringify({ at: now.toISOString(), data }))
  } catch {
    // sin espacio: se sigue con lo que se pudo guardar antes
  }
}

// { at, data } o null
export function kept(owner, name, storage = globalThis.localStorage) {
  if (!owner || !storage) return null
  try {
    const value = JSON.parse(storage.getItem(keptKey(owner, name)) ?? 'null')
    return value && 'data' in value ? value : null
  } catch {
    return null
  }
}

// Borrar lo guardado de todos (al salir), o de todos menos de quien entra
export function forgetKept(storage = globalThis.localStorage, keepOwner = '') {
  if (!storage) return
  try {
    const mine = keepOwner ? `${PREFIX}${keepOwner}:` : null
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
    for (const key of keys) if ((key?.startsWith(PREFIX) && !(mine && key.startsWith(mine))) || isOld(key)) storage.removeItem(key)
  } catch {
    // sin almacenamiento: no había nada guardado
  }
}

// Pedir algo al servidor y guardarlo; sin señal, lo guardado (y se avisa).
// request: () => api.get(...). Si no hay nada guardado, el error de siempre.
export async function getKept(request, name, { owner = keptOwner(), storage = globalThis.localStorage } = {}) {
  try {
    const res = await request()
    keep(owner, name, res.data, storage)
    return res.data
  } catch (err) {
    const copy = isUnreachable(err) ? kept(owner, name, storage) : null
    if (!copy) throw err
    globalThis.dispatchEvent?.(new Event(NO_SIGNAL_EVENT))
    return copy.data
  }
}

// ¿Está todo para abrir sin internet? Cuándo se guardó lo más viejo de lo que necesita
export function keptSince(owner, names, storage = globalThis.localStorage) {
  const copies = names.map((name) => kept(owner, name, storage))
  if (copies.some((c) => !c)) return null
  return copies.map((c) => c.at).sort()[0]
}

// ¿Venció la sesión? (las 8 horas del pase; sin señal se sigue digitando y
// al volver la señal se pide la contraseña para subir)
export function sessionExpired(token, now = Date.now()) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' && payload.exp * 1000 <= now
  } catch {
    return false
  }
}

// Lo que estaba escribiendo en el formulario, por si la página se recarga
// (ej. vuelve la señal con la sesión vencida). En esta pestaña nada más.
// Cada borrador lleva a su dueño (campaña:usuario): después de un 401 le vuelve a salir a la misma persona, nunca a
// otra que entre en esa pestaña, ni de otra campaña (hallazgo n.º 111). Sin nadie adentro no se lee ni se guarda.
const draftOwner = () => ownerOf(signedInUser())
const draftItem = (owner, key) => `${DRAFT_PREFIX}${owner}:${key}`

export function readDraft(key, storage = globalThis.sessionStorage, owner = draftOwner()) {
  if (!owner) return null
  try {
    return JSON.parse(storage?.getItem(draftItem(owner, key)) ?? 'null')
  } catch {
    return null
  }
}

export function writeDraft(key, data, storage = globalThis.sessionStorage, owner = draftOwner()) {
  if (!owner) return
  try {
    const empty = Object.entries(data).every(([k, v]) => k.endsWith('Problem') || v === '' || v == null)
    if (empty) storage?.removeItem(draftItem(owner, key))
    else storage?.setItem(draftItem(owner, key), JSON.stringify(data))
  } catch {
    // sin almacenamiento: se digita igual
  }
}

// Todos (al salir) o todos menos los de quien entra (también los de antes, sin dueño)
export function forgetDrafts(storage = globalThis.sessionStorage, keepOwner = '') {
  try {
    const mine = keepOwner ? `${DRAFT_PREFIX}${keepOwner}:` : null
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
    for (const key of keys) if (key?.startsWith(DRAFT_PREFIX) && !(mine && key.startsWith(mine))) storage.removeItem(key)
  } catch {
    // nada que borrar
  }
}

// En la pantalla de entrada: cuántos guardados sin subir hay en este equipo (de quien sea)
export function pendingOnDevice(storage = globalThis.localStorage) {
  try {
    const owners = Array.from({ length: storage.length }, (_, i) => storage.key(i))
      .filter((key) => key?.startsWith(queueKey('')))
      .map((key) => key.slice(queueKey('').length))
    return owners.reduce((sum, owner) => sum + readQueue(owner, storage).pending.length, 0)
  } catch {
    return 0
  }
}
