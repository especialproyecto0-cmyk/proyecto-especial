import api from '../api/axios.js'

// Modo discreto (ver docs/adr/0011 y 0015): uno solo para toda la app, lo prende
// el Super Admin. Prendido, nadie (menos el Super Admin) ve el nombre EVE: ve un
// nombre neutro («Registro» o el que puso el Super Admin) con un ícono sin letras,
// en la pestaña, en la entrada, en el panel y en la app instalada.
// Cada vez que la app abre pregunta cómo está (GET /look) y, hasta que el servidor
// lo diga, no muestra EVE: si la última vez estaba prendido, sale con su nombre; si
// no, neutra sin nombre. Lo pintado queda guardado para que index.html lo ponga
// antes de que cargue la app (y sin internet).

export const DEFAULT_NEUTRAL_NAME = 'Registro'
// Lo manda el «sigo aquí» (useHeartBeat) con lo de la campaña: App.jsx lo escucha
export const CAMPAIGN_EVENT = 'eve:campaign'

const PAINTED = 'look.painted' // lo último que se pintó (lo lee index.html)
const GLOBAL = 'look.global' // el modo discreto, como lo dijo el servidor la última vez: { discreet, name, bare, icon }
const HOST = 'look.host' // ¿esta dirección es la neutra? { host, neutral }
const OLD_DEVICE = 'look.device' // de cuando era por campaña (ADR 0011): se borra

// Solo el Super Admin sigue viendo EVE, dentro de su panel
const ALWAYS_EVE = ['superadmin']

export const EVE_LOOK = Object.freeze({ eve: true, name: 'EVE', bare: false, icon: null })
// Neutra sin nombre: la entrada antes de saber nada («Ingresa»), o mientras se pregunta
export const UNNAMED_LOOK = Object.freeze({ eve: false, name: null, bare: false, icon: null })

// ¿El servidor ya dijo, en esta visita, cómo está el modo discreto? Hasta entonces, nada de EVE
let confirmed = false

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
// Con el modo prendido: su nombre, «sin nada» (solo el formulario para entrar) y la versión del ícono
// que escogió el Super Admin (null: el de siempre). Ver docs/contexto.md, puntos 62 y 63.
const named = (name, bare = false, icon = null) => ({
  eve: false,
  name: name || DEFAULT_NEUTRAL_NAME,
  bare: bare === true,
  icon: Number.isInteger(icon) ? icon : null,
})

// Lo último que dijo el servidor del modo discreto (null si nunca lo ha dicho en este equipo)
export function knownLook(storage = safeStorage()) {
  const known = read(storage, GLOBAL)
  return typeof known?.discreet === 'boolean' ? known : null
}

// ¿Esta persona ve la app discreta? (por lo que trae su campaña)
export function isDiscreetFor(user) {
  return user?.campaign?.discreet === true && !ALWAYS_EVE.includes(user?.role)
}

// Quien está adentro: con el modo prendido, el nombre neutro; EVE solo el Super Admin, o con el
// modo apagado y ya dicho por el servidor en esta visita
export function lookForUser(user, storage = safeStorage(), sure = confirmed) {
  if (ALWAYS_EVE.includes(user?.role)) return EVE_LOOK
  const known = knownLook(storage)
  if (known?.discreet) return named(known.name, known.bare, known.icon)
  if (known && sure) return EVE_LOOK
  return isDiscreetFor(user) ? named(user.campaign.discreetName, user.campaign.discreetBare, user.campaign.discreetIcon) : UNNAMED_LOOK
}

// La entrada, antes de saber quién entra: con el modo prendido, su nombre. Apagado (ya dicho por
// el servidor en esta visita), EVE en la dirección de siempre y neutra sin nombre en la neutra.
export function lookBeforeLogin(storage = safeStorage(), host = currentHost(), sure = confirmed) {
  const known = knownLook(storage)
  if (known?.discreet) return named(known.name, known.bare, known.icon)
  const place = read(storage, HOST)
  if (known && sure && place?.host === host && place.neutral === false) return EVE_LOOK
  return UNNAMED_LOOK
}

// Lo que dijo el servidor del modo discreto (al entrar y con cada «sigo aquí»): la campaña de
// quien entra lo trae. Lo de una cuenta sin campaña (el Super Admin) no cuenta.
export function rememberLook(campaign, storage = safeStorage()) {
  if (!campaign || typeof campaign.discreet !== 'boolean') return
  const on = campaign.discreet
  write(storage, GLOBAL, {
    discreet: on,
    name: on ? (campaign.discreetName ?? null) : null,
    bare: on && campaign.discreetBare === true,
    icon: on && Number.isInteger(campaign.discreetIcon) ? campaign.discreetIcon : null,
  })
  confirmed = true
}

// Cada vez que abre (y al entrar o salir): cómo está el modo discreto y si esta dirección es la
// neutra (el servidor solo dice sí o no). Queda guardado para la próxima vez.
export async function checkLook({ get = (url, options) => api.get(url, options), storage = safeStorage(), host = currentHost() } = {}) {
  const { data } = await get('/look', { params: { host } })
  const discreet = data?.discreet === true
  write(storage, GLOBAL, {
    discreet,
    name: discreet ? (data?.name ?? null) : null,
    bare: discreet && data?.bare === true,
    icon: discreet && Number.isInteger(data?.icon) ? data.icon : null,
  })
  // Con el modo prendido todo sale neutro: no se sabe si esta dirección es la neutra
  if (!discreet) write(storage, HOST, { host, neutral: data?.neutral === true })
  confirmed = true
  return data
}

// Sin internet: se queda con lo último que dijo el servidor, si alguna vez lo dijo
export function trustKnownLook(storage = safeStorage()) {
  if (knownLook(storage)) confirmed = true
}

// Una imagen del ícono que escogió el Super Admin (la sirve el servidor, con su versión)
export const iconUrl = (look, file, apiBase = api.defaults.baseURL) => `${apiBase}/look/icon/${file}.png?v=${look.icon}`

// El ícono que va dentro de la app (la entrada, el menú, el aviso del Admin). «Sin nada»: ninguno
export function logoFor(look, apiBase = api.defaults.baseURL) {
  if (look.eve || look.bare) return null
  return look.icon ? iconUrl(look, '192', apiBase) : '/neutral/favicon.svg'
}

// Título, íconos, manifiesto (la app instalada) y nombre en el iPhone. «Sin nada»: la pestaña sin título
// (el navegador muestra la dirección) y con un ícono en blanco; la app instalada sí necesita nombre e ícono.
// origin: la dirección de estas pantallas. El servidor arma el manifiesto solo para una dirección de la app (ver
// backend look.controller.ts, hallazgo n.º 39); el navegador a veces no dice desde dónde lo pide, por eso va aquí.
export function paintFor(look, apiBase = api.defaults.baseURL, origin = globalThis.location?.origin ?? '') {
  if (look.eve)
    return {
      title: 'EVE',
      icon: '/favicon.svg',
      iconType: 'image/svg+xml',
      touch: '/apple-touch-icon.png',
      manifest: '/manifest.webmanifest',
      appTitle: 'EVE',
    }
  const name = look.name || DEFAULT_NEUTRAL_NAME
  // «Registro» con las rayas es un archivo fijo; un nombre o un ícono propio lo arma el servidor
  const manifest =
    name === DEFAULT_NEUTRAL_NAME && !look.icon
      ? '/neutral.webmanifest'
      : `${apiBase}/look/manifest.webmanifest?name=${encodeURIComponent(name)}${look.icon ? `&v=${look.icon}` : ''}${origin ? `&from=${encodeURIComponent(origin)}` : ''}`
  const tab = look.bare
    ? { icon: '/neutral/blank.png', iconType: 'image/png' }
    : look.icon
      ? { icon: iconUrl(look, '64', apiBase), iconType: 'image/png' }
      : { icon: '/neutral/favicon.svg', iconType: 'image/svg+xml' }
  return {
    title: look.bare ? '' : look.name || 'Ingresar',
    ...tab,
    touch: look.icon ? iconUrl(look, '180', apiBase) : '/neutral/apple-touch-icon.png',
    manifest,
    appTitle: name,
  }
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
  setById(doc, 'look-icon', 'type', painted.iconType)
  setById(doc, 'look-touch', 'href', painted.touch)
  setById(doc, 'look-manifest', 'href', painted.manifest)
  setById(doc, 'look-app-title', 'content', painted.appTitle)
  write(storage, PAINTED, painted)
  if (current?.eve === look.eve && current?.name === look.name && current?.bare === look.bare && current?.icon === look.icon) return
  current = look
  for (const listener of listeners) listener()
}

// Al abrir la app, antes de pintar nada: con quien quedó adentro, o la entrada. Todavía sin
// preguntar: EVE solo para el Super Admin (ver lookForUser)
export function startLook(storage = safeStorage()) {
  write(storage, OLD_DEVICE, null)
  const user = read(storage, 'user')
  applyLook(user ? lookForUser(user, storage) : lookBeforeLogin(storage), { storage })
}

// ¿Cambió lo de la campaña que decide cómo se ve? (lo trae el «sigo aquí»)
export function sameCampaignLook(a, b) {
  return (
    (a?.discreet === true) === (b?.discreet === true) &&
    (a?.discreetName ?? null) === (b?.discreetName ?? null) &&
    (a?.neutralHost ?? null) === (b?.neutralHost ?? null) &&
    (a?.discreetBare === true) === (b?.discreetBare === true) &&
    (a?.discreetIcon ?? null) === (b?.discreetIcon ?? null)
  )
}

function storedUser() {
  return read(safeStorage(), 'user')
}

// ¿El modo discreto está prendido para quien está adentro? Para lo que se le
// entrega a otros (mensajes, credenciales): vale también cuando lo arma el Admin.
export function campaignIsDiscreet(user = storedUser()) {
  return user?.campaign?.discreet === true
}

// La dirección neutra con el modo prendido, si el Super Admin ya puso una ('' si no)
export function neutralAddress(user = storedUser()) {
  const host = campaignIsDiscreet(user) ? user.campaign.neutralHost : null
  return host ? `https://${host}` : ''
}

// La dirección que va en los mensajes que se reparten: con el modo discreto,
// la neutra (cuando el Super Admin ya puso una); si no, esta
export function shareAddress(user = storedUser(), origin = globalThis.location?.origin ?? '') {
  return neutralAddress(user) || origin
}
