import api from '../api/axios.js'

// Modo discreto (ver docs/adr/0011): en una campaña discreta, la gente de fuera
// (todos menos el Admin) no ve el nombre EVE. Ve un nombre neutro («Registro»
// o el que puso el Super Admin) con un ícono sin letras: en la pestaña, en la
// entrada, en el panel y en la app instalada. Antes de entrar todavía no se
// sabe de qué campaña es quien entra: la entrada sale neutra si se abrió desde
// la dirección neutra, o si en este equipo ya entró alguien de una campaña
// discreta. Lo pintado queda guardado para que index.html lo ponga antes de
// que cargue la app (y sin internet).

export const DEFAULT_NEUTRAL_NAME = 'Registro'
// Lo manda el «sigo aquí» (useHeartBeat) con lo de la campaña: App.jsx lo escucha
export const CAMPAIGN_EVENT = 'eve:campaign'

const PAINTED = 'look.painted' // lo último que se pintó (lo lee index.html)
const DEVICE = 'look.device' // la campaña discreta que entró en este equipo: { name }
const HOST = 'look.host' // ¿esta dirección es la neutra? { host, neutral }

// El Admin (y el Super Admin) siempre ven EVE
const ALWAYS_EVE = ['admin', 'superadmin']

export const EVE_LOOK = Object.freeze({ eve: true, name: 'EVE' })
// Neutra sin nombre: la entrada antes de saber nada («Ingresa»)
export const UNNAMED_LOOK = Object.freeze({ eve: false, name: null })

function safeStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function read(storage, key) {
  try {
    return JSON.parse(storage?.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(storage, key, value) {
  try {
    if (value === null) storage?.removeItem(key)
    else storage?.setItem(key, JSON.stringify(value))
  } catch {
    // sin espacio o en privado: se pinta igual, solo no se recuerda
  }
}

const currentHost = () => globalThis.location?.hostname ?? ''

// ¿Esta persona ve la app discreta?
export function isDiscreetFor(user) {
  return user?.campaign?.discreet === true && !ALWAYS_EVE.includes(user?.role)
}

export function lookForUser(user) {
  if (!isDiscreetFor(user)) return EVE_LOOK
  return { eve: false, name: user.campaign.discreetName || DEFAULT_NEUTRAL_NAME }
}

// La entrada: el nombre de la última campaña discreta que entró en este equipo;
// si no, por la dirección. La de siempre (ya preguntada) dice EVE; la neutra, o
// una que todavía no se sabe, sale neutra y sin nombre.
export function lookBeforeLogin(storage = safeStorage(), host = currentHost()) {
  const device = read(storage, DEVICE)
  if (typeof device?.name === 'string' && device.name) return { eve: false, name: device.name }
  const known = read(storage, HOST)
  if (known?.host === host && known.neutral === false) return EVE_LOOK
  return UNNAMED_LOOK
}

// Al entrar (y con cada «sigo aquí»): este equipo recuerda si es de una campaña
// discreta. Lo que hagan el Admin o el Super Admin no lo cambia.
export function rememberDevice(user, storage = safeStorage()) {
  if (!user?.role || ALWAYS_EVE.includes(user.role)) return
  write(storage, DEVICE, isDiscreetFor(user) ? { name: lookForUser(user).name } : null)
}

// Pregunta si la app se abrió desde la dirección neutra (el servidor solo dice
// sí o no) y lo deja guardado para la próxima vez
export async function checkHost({ get = (url, options) => api.get(url, options), storage = safeStorage(), host = currentHost() } = {}) {
  const { data } = await get('/look', { params: { host } })
  write(storage, HOST, { host, neutral: data?.neutral === true })
}

// Título, íconos, manifiesto (la app instalada) y nombre en el iPhone
export function paintFor(look, apiBase = api.defaults.baseURL) {
  if (look.eve)
    return { title: 'EVE', icon: '/favicon.svg', touch: '/apple-touch-icon.png', manifest: '/manifest.webmanifest', appTitle: 'EVE' }
  const name = look.name || DEFAULT_NEUTRAL_NAME
  // «Registro» es un archivo fijo; un nombre propio lo arma el servidor
  const manifest =
    name === DEFAULT_NEUTRAL_NAME ? '/neutral.webmanifest' : `${apiBase}/look/manifest.webmanifest?name=${encodeURIComponent(name)}`
  return { title: look.name || 'Ingresar', icon: '/neutral/favicon.svg', touch: '/neutral/apple-touch-icon.png', manifest, appTitle: name }
}

let current = null
const listeners = new Set()

export function subscribeLook(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function currentLook() {
  return current ?? UNNAMED_LOOK
}

function setById(doc, id, attribute, value) {
  const element = doc?.getElementById?.(id)
  if (element && element.getAttribute(attribute) !== value) element.setAttribute(attribute, value)
}

export function applyLook(look, { doc = globalThis.document, storage = safeStorage(), apiBase } = {}) {
  const painted = paintFor(look, apiBase)
  if (doc) doc.title = painted.title
  setById(doc, 'look-icon', 'href', painted.icon)
  setById(doc, 'look-touch', 'href', painted.touch)
  setById(doc, 'look-manifest', 'href', painted.manifest)
  setById(doc, 'look-app-title', 'content', painted.appTitle)
  write(storage, PAINTED, painted)
  if (current?.eve === look.eve && current?.name === look.name) return
  current = look
  for (const listener of listeners) listener()
}

// Al abrir la app, antes de pintar nada: con quien quedó adentro, o la entrada
export function startLook(storage = safeStorage()) {
  const user = read(storage, 'user')
  applyLook(user ? lookForUser(user) : lookBeforeLogin(storage), { storage })
}

// ¿Cambió lo de la campaña que decide cómo se ve? (lo trae el «sigo aquí»)
export function sameCampaignLook(a, b) {
  return (
    (a?.discreet === true) === (b?.discreet === true) &&
    (a?.discreetName ?? null) === (b?.discreetName ?? null) &&
    (a?.neutralHost ?? null) === (b?.neutralHost ?? null)
  )
}

function storedUser() {
  return read(safeStorage(), 'user')
}

// ¿La campaña de quien está adentro es discreta? Para lo que se le entrega a
// otros (mensajes, credenciales): vale también cuando lo arma el Admin.
export function campaignIsDiscreet(user = storedUser()) {
  return user?.campaign?.discreet === true
}

// La dirección neutra de una campaña discreta, si el Super Admin ya puso una ('' si no)
export function neutralAddress(user = storedUser()) {
  const host = campaignIsDiscreet(user) ? user.campaign.neutralHost : null
  return host ? `https://${host}` : ''
}

// La dirección que va en los mensajes que se reparten: en una campaña
// discreta, la neutra (cuando el Super Admin ya puso una); si no, esta
export function shareAddress(user = storedUser(), origin = globalThis.location?.origin ?? '') {
  return neutralAddress(user) || origin
}
