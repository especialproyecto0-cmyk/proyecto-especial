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
const GLOBAL = 'look.global' // el modo discreto, como lo dijo el servidor la última vez: { discreet, name, bare, icon, phrase, color, background }
const HOST = 'look.host' // ¿esta dirección es la neutra? { host, neutral }
const OLD_DEVICE = 'look.device' // de cuando era por campaña (ADR 0011): se borra

// Solo el Super Admin sigue viendo EVE, dentro de su panel
const ALWAYS_EVE = ['superadmin']

// phrase: la frase debajo del nombre en la entrada; color y background: el color y el fondo de la app
// (null = los de siempre). Ver el punto 94 y docs/adr/0023.
const PLAIN = { phrase: null, color: null, background: null }
export const EVE_LOOK = Object.freeze({ eve: true, name: 'EVE', bare: false, icon: null, ...PLAIN })
// Neutra sin nombre: la entrada antes de saber nada («Ingresa»), o mientras se pregunta
export const UNNAMED_LOOK = Object.freeze({ eve: false, name: null, bare: false, icon: null, ...PLAIN })

// Los colores de la app con el modo prendido (punto 94): los tonos 50 a 950, como --brand-* en
// index.css. «Azul de siempre» no cambia nada. El servidor guarda solo el nombre (tenancy/look.ts).
const TONES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
export const APP_COLORS = [
  { id: 'azul', label: 'Azul de siempre', swatch: '#0066cc', tones: null },
  {
    id: 'verde',
    label: 'Verde',
    swatch: '#1f7a4d',
    tones: ['#eff6f3', '#ddebe4', '#bcd7ca', '#8fbca6', '#579b7a', '#31855b', '#1f7a4d', '#1a6841', '#165536', '#11432a', '#0c2e1d'],
  },
  {
    id: 'morado',
    label: 'Morado',
    swatch: '#6b46c1',
    tones: ['#f5f2fb', '#e9e3f6', '#d3c8ec', '#b5a2e0', '#9074d0', '#7755c6', '#6b46c1', '#5b3ca4', '#4b3187', '#3b266a', '#291b49'],
  },
  {
    id: 'naranja',
    label: 'Naranja',
    swatch: '#b45309',
    tones: ['#faf3ee', '#f4e5da', '#e8cbb5', '#daa984', '#c77e46', '#ba611d', '#b45309', '#994708', '#7e3a06', '#632e05', '#442003'],
  },
  {
    id: 'vino',
    label: 'Vino',
    swatch: '#9b2c3f',
    tones: ['#f8f0f2', '#f0dfe2', '#e1c0c5', '#cd969f', '#b4616f', '#a33d4e', '#9b2c3f', '#842536', '#6c1f2c', '#551823', '#3b1118'],
  },
  {
    id: 'gris',
    label: 'Gris',
    swatch: '#4a5568',
    tones: ['#f2f3f4', '#e4e6e8', '#c9ccd2', '#a4aab4', '#77808e', '#586374', '#4a5568', '#3f4858', '#343b49', '#292f39', '#1c2028'],
  },
]
// Los fondos: tonos claros para que todo se siga leyendo; las tarjetas siguen blancas
export const APP_BACKGROUNDS = [
  { id: 'gris', label: 'Gris de siempre', swatch: '#f5f5f7', canvas: null },
  { id: 'crema', label: 'Crema', swatch: '#f6f1e7', canvas: '#f6f1e7' },
  { id: 'verde', label: 'Verde claro', swatch: '#eaf3ee', canvas: '#eaf3ee' },
  { id: 'azul', label: 'Azul claro', swatch: '#eaf1f8', canvas: '#eaf1f8' },
  { id: 'lila', label: 'Lila', swatch: '#f1eef8', canvas: '#f1eef8' },
  { id: 'durazno', label: 'Durazno', swatch: '#fbefe6', canvas: '#fbefe6' },
]
const EVE_THEME = '#0066cc'
const colorOf = (id) => APP_COLORS.find((c) => c.id === id && c.tones) ?? null
const backgroundOf = (id) => APP_BACKGROUNDS.find((b) => b.id === id && b.canvas) ?? null
// Lo que vino del servidor o de lo guardado: solo uno de la lista; el de siempre queda en null
const cleanColor = (id) => (colorOf(id) ? id : null)
const cleanBackground = (id) => (backgroundOf(id) ? id : null)
const cleanPhrase = (phrase) => (typeof phrase === 'string' && phrase.trim() ? phrase.trim() : null)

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
// Con «sin nada» no va frase (solo el formulario para entrar).
const named = (name, bare = false, icon = null, { phrase = null, color = null, background = null } = {}) => ({
  eve: false,
  name: name || DEFAULT_NEUTRAL_NAME,
  bare: bare === true,
  icon: Number.isInteger(icon) ? icon : null,
  phrase: bare === true ? null : cleanPhrase(phrase),
  color: cleanColor(color),
  background: cleanBackground(background),
})
// Lo guardado del modo discreto (look.global) como se pinta
const namedFromKnown = (k) => named(k.name, k.bare, k.icon, k)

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
  if (known?.discreet) return namedFromKnown(known)
  if (known && sure) return EVE_LOOK
  if (!isDiscreetFor(user)) return UNNAMED_LOOK
  const c = user.campaign
  return named(c.discreetName, c.discreetBare, c.discreetIcon, { phrase: c.discreetPhrase, color: c.discreetColor, background: c.discreetBackground })
}

// La entrada, antes de saber quién entra: con el modo prendido, su nombre. Apagado (ya dicho por
// el servidor en esta visita), EVE en la dirección de siempre y neutra sin nombre en la neutra.
export function lookBeforeLogin(storage = safeStorage(), host = currentHost(), sure = confirmed) {
  const known = knownLook(storage)
  if (known?.discreet) return namedFromKnown(known)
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
    phrase: on ? cleanPhrase(campaign.discreetPhrase) : null,
    color: on ? cleanColor(campaign.discreetColor) : null,
    background: on ? cleanBackground(campaign.discreetBackground) : null,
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
    phrase: discreet ? cleanPhrase(data?.phrase) : null,
    color: discreet ? cleanColor(data?.color) : null,
    background: discreet ? cleanBackground(data?.background) : null,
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
      ...colorsFor(look),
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
    ...colorsFor(look),
  }
}

// El color y el fondo (punto 94): los tonos de --brand-*, el fondo (--apple-canvas) y el color de la barra del
// celular. null = los de index.css. EVE (el Super Admin) siempre con los de siempre.
export function colorsFor(look) {
  const color = look.eve ? null : colorOf(look.color)
  const background = look.eve ? null : backgroundOf(look.background)
  return { brand: color ? color.tones : null, canvas: background ? background.canvas : null, theme: color ? color.swatch : EVE_THEME }
}

// Pone (o quita) el color y el fondo en la página. Lo mismo hace index.html antes de que cargue la app.
export function paintColors(painted, doc = globalThis.document) {
  const style = doc?.documentElement?.style
  if (!style) return
  TONES.forEach((tone, i) => {
    if (painted.brand) style.setProperty(`--brand-${tone}`, painted.brand[i])
    else style.removeProperty(`--brand-${tone}`)
  })
  if (painted.canvas) style.setProperty('--apple-canvas', painted.canvas)
  else style.removeProperty('--apple-canvas')
}

let current = null
const listeners = new Set()
const LOOK_KEYS = ['eve', 'name', 'bare', 'icon', 'phrase', 'color', 'background']
const sameLook = (a, b) => Boolean(a) && LOOK_KEYS.every((key) => (a[key] ?? null) === (b[key] ?? null))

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
  setById(doc, 'look-theme', 'content', painted.theme)
  paintColors(painted, doc)
  write(storage, PAINTED, painted)
  if (sameLook(current, look)) return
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

// ¿Cambió lo de la campaña que decide cómo se ve o qué palabras usa? (lo trae el «sigo aquí»)
export function sameCampaignLook(a, b) {
  return (
    (a?.discreet === true) === (b?.discreet === true) &&
    (a?.discreetName ?? null) === (b?.discreetName ?? null) &&
    (a?.neutralHost ?? null) === (b?.neutralHost ?? null) &&
    (a?.discreetBare === true) === (b?.discreetBare === true) &&
    (a?.discreetIcon ?? null) === (b?.discreetIcon ?? null) &&
    (a?.discreetPhrase ?? null) === (b?.discreetPhrase ?? null) &&
    (a?.discreetColor ?? null) === (b?.discreetColor ?? null) &&
    (a?.discreetBackground ?? null) === (b?.discreetBackground ?? null) &&
    (a?.neutralWordsOn === true) === (b?.neutralWordsOn === true) &&
    JSON.stringify(a?.neutralWords ?? null) === JSON.stringify(b?.neutralWords ?? null) &&
    JSON.stringify(a?.neutralWordsPlan ?? null) === JSON.stringify(b?.neutralWordsPlan ?? null)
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
