import { describe, expect, it, vi } from 'vitest'
import {
  EVE_LOOK,
  UNNAMED_LOOK,
  applyLook,
  checkLook,
  currentLook,
  isDiscreetFor,
  knownLook,
  logoFor,
  lookBeforeLogin,
  lookForUser,
  neutralAddress,
  paintFor,
  rememberLook,
  sameCampaignLook,
  shareAddress,
  startLook,
  subscribeLook,
  trustKnownLook,
} from './look.js'

// Modo discreto (docs/adr/0011 y 0015): uno solo para toda la app; prendido, nadie (menos el
// Super Admin) ve el nombre EVE, y hasta que el servidor diga que está apagado, tampoco
function memoryStorage(initial = {}) {
  const data = { ...initial }
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v)
    },
    removeItem: (k) => {
      delete data[k]
    },
    data,
  }
}

const campaign = { id: 3, name: 'Edil Carlos Ruiz', discreet: true, discreetName: 'Registro', neutralHost: 'registro.com' }
const coordinator = { role: 'coordinator', campaign }
const admin = { role: 'admin', campaign }

const on = (name = null, extra = {}) => JSON.stringify({ discreet: true, name, ...extra })
const n = (name, bare = false, icon = null) => ({ eve: false, name, bare, icon })
const off = JSON.stringify({ discreet: false, name: null })
const SURE = true
const NOT_YET = false

describe('quién ve la app discreta', () => {
  it('con el modo prendido, todos menos el Super Admin: también el Admin', () => {
    expect(isDiscreetFor(coordinator)).toBe(true)
    expect(isDiscreetFor({ role: 'viewer', campaign })).toBe(true)
    expect(isDiscreetFor(admin)).toBe(true)
    expect(isDiscreetFor({ role: 'superadmin', campaign: null })).toBe(false)
    expect(isDiscreetFor({ role: 'coordinator', campaign: { ...campaign, discreet: false } })).toBe(false)
  })

  it('con el nombre que puso el Super Admin, o «Registro»', () => {
    const storage = memoryStorage({ 'look.global': on('Agenda Sur') })
    expect(lookForUser(coordinator, storage, SURE)).toEqual(n('Agenda Sur'))
    expect(lookForUser(admin, storage, SURE)).toEqual(n('Agenda Sur'))
    expect(lookForUser(coordinator, memoryStorage({ 'look.global': on() }), SURE)).toEqual(n('Registro'))
    expect(lookForUser({ role: 'superadmin' }, storage, SURE)).toBe(EVE_LOOK)
  })

  it('EVE solo con el modo apagado y ya dicho por el servidor en esta visita', () => {
    const storage = memoryStorage({ 'look.global': off })
    expect(lookForUser(admin, storage, SURE)).toBe(EVE_LOOK)
    // Al abrir, antes de preguntar: nada de EVE (con lo que traía su campaña, neutra)
    expect(lookForUser({ role: 'leader', campaign: { ...campaign, discreet: false } }, storage, NOT_YET)).toBe(UNNAMED_LOOK)
    expect(lookForUser(coordinator, storage, NOT_YET)).toEqual(n('Registro'))
    // Nunca lo ha dicho en este equipo: neutra
    expect(lookForUser({ role: 'leader', campaign: { ...campaign, discreet: false } }, memoryStorage(), SURE)).toBe(UNNAMED_LOOK)
    // Lo que dijo el servidor gana a lo que traía la campaña guardada
    expect(lookForUser(coordinator, storage, SURE)).toBe(EVE_LOOK)
  })
})

describe('la entrada, antes de saber quién entra', () => {
  it('sin nada guardado: neutra y sin nombre («Ingresa»)', () => {
    expect(lookBeforeLogin(memoryStorage(), 'eve.app', SURE)).toBe(UNNAMED_LOOK)
  })

  it('con el modo prendido, su nombre desde cualquier dirección, aunque todavía no haya preguntado', () => {
    const storage = memoryStorage({ 'look.global': on('Agenda Sur'), 'look.host': JSON.stringify({ host: 'eve.app', neutral: false }) })
    expect(lookBeforeLogin(storage, 'eve.app', NOT_YET)).toEqual(n('Agenda Sur'))
    expect(lookBeforeLogin(storage, 'otra.app', SURE)).toEqual(n('Agenda Sur'))
  })

  it('apagado: EVE en la dirección de siempre ya preguntada; la neutra, sin nombre', () => {
    const storage = memoryStorage({ 'look.global': off, 'look.host': JSON.stringify({ host: 'eve.app', neutral: false }) })
    expect(lookBeforeLogin(storage, 'eve.app', SURE)).toBe(EVE_LOOK)
    // Antes de que el servidor lo diga en esta visita, no
    expect(lookBeforeLogin(storage, 'eve.app', NOT_YET)).toBe(UNNAMED_LOOK)
    // Lo guardado era de otra dirección: no cuenta
    expect(lookBeforeLogin(storage, 'registro.com', SURE)).toBe(UNNAMED_LOOK)
    const neutral = memoryStorage({ 'look.global': off, 'look.host': JSON.stringify({ host: 'registro.com', neutral: true }) })
    expect(lookBeforeLogin(neutral, 'registro.com', SURE)).toBe(UNNAMED_LOOK)
  })

  it('pregunta al servidor cómo está el modo y si es la dirección neutra, y lo guarda', async () => {
    const storage = memoryStorage()
    const get = vi.fn().mockResolvedValue({ data: { neutral: false, discreet: false, name: null } })
    await checkLook({ get, storage, host: 'eve.app' })
    expect(get).toHaveBeenCalledWith('/look', { params: { host: 'eve.app' } })
    expect(knownLook(storage)).toEqual({ discreet: false, name: null, bare: false, icon: null })
    expect(lookBeforeLogin(storage, 'eve.app')).toBe(EVE_LOOK)
    // Lo prendieron: con su nombre, y no cambia lo que se sabía de la dirección
    get.mockResolvedValue({ data: { neutral: true, discreet: true, name: 'Agenda Sur' } })
    await checkLook({ get, storage, host: 'eve.app' })
    expect(lookBeforeLogin(storage, 'eve.app')).toEqual(n('Agenda Sur'))
    expect(JSON.parse(storage.data['look.host'])).toEqual({ host: 'eve.app', neutral: false })
  })

  it('al entrar y con el «sigo aquí», la campaña trae cómo está; sin campaña (Super Admin) no cuenta', () => {
    const storage = memoryStorage({ 'look.global': off })
    rememberLook({ ...campaign, discreetName: 'Agenda Sur' }, storage)
    expect(knownLook(storage)).toEqual({ discreet: true, name: 'Agenda Sur', bare: false, icon: null })
    rememberLook(null, storage)
    rememberLook({ id: 1 }, storage)
    expect(knownLook(storage)).toEqual({ discreet: true, name: 'Agenda Sur', bare: false, icon: null })
    rememberLook({ ...campaign, discreet: false }, storage)
    expect(knownLook(storage)).toEqual({ discreet: false, name: null, bare: false, icon: null })
  })

  it('sin internet se queda con lo último que supo; al abrir borra lo de antes por campaña', () => {
    const storage = memoryStorage({ 'look.global': off, 'look.device': JSON.stringify({ name: 'Vieja' }) })
    trustKnownLook(storage)
    expect(lookBeforeLogin(storage, 'eve.app')).toBe(UNNAMED_LOOK) // sin la dirección guardada
    startLook(storage)
    expect(storage.data['look.device']).toBeUndefined()
  })
})

describe('lo que se pinta', () => {
  it('EVE: lo de siempre; discreta: ícono sin letras, y el manifiesto fijo o el del servidor', () => {
    expect(paintFor(EVE_LOOK)).toMatchObject({ title: 'EVE', icon: '/favicon.svg', manifest: '/manifest.webmanifest', appTitle: 'EVE' })
    expect(paintFor({ eve: false, name: 'Registro' }, 'https://api.x')).toEqual({
      title: 'Registro',
      icon: '/neutral/favicon.svg',
      iconType: 'image/svg+xml',
      touch: '/neutral/apple-touch-icon.png',
      manifest: '/neutral.webmanifest',
      appTitle: 'Registro',
    })
    // Con la dirección de las pantallas: el servidor solo arma el manifiesto para una dirección de la app (n.º 39)
    expect(paintFor({ eve: false, name: 'Agenda Sur' }, 'https://api.x', 'https://registro.example').manifest).toBe(
      'https://api.x/look/manifest.webmanifest?name=Agenda%20Sur&from=https%3A%2F%2Fregistro.example',
    )
    expect(paintFor({ eve: false, name: 'Agenda Sur' }, 'https://api.x', '').manifest).toBe('https://api.x/look/manifest.webmanifest?name=Agenda%20Sur')
    expect(paintFor(UNNAMED_LOOK)).toMatchObject({ title: 'Ingresar', appTitle: 'Registro', manifest: '/neutral.webmanifest' })
    // En lo discreto no aparece EVE por ningún lado
    expect(JSON.stringify(paintFor({ eve: false, name: 'Registro' }, 'https://api.x'))).not.toMatch(/EVE/)
  })

  it('cambia el título y los enlaces, lo guarda para index.html y avisa a la pantalla', () => {
    const elements = Object.fromEntries(
      ['look-icon', 'look-touch', 'look-manifest', 'look-app-title'].map((id) => {
        const attrs = {}
        return [id, { getAttribute: (a) => attrs[a] ?? null, setAttribute: (a, v) => (attrs[a] = v), attrs }]
      }),
    )
    const doc = { title: 'Ingresar', getElementById: (id) => elements[id] }
    const storage = memoryStorage()
    const listener = vi.fn()
    const stop = subscribeLook(listener)
    applyLook({ eve: false, name: 'Agenda Sur' }, { doc, storage, apiBase: 'https://api.x' })
    expect(doc.title).toBe('Agenda Sur')
    expect(elements['look-icon'].attrs.href).toBe('/neutral/favicon.svg')
    expect(elements['look-app-title'].attrs.content).toBe('Agenda Sur')
    expect(JSON.parse(storage.data['look.painted']).title).toBe('Agenda Sur')
    expect(currentLook()).toEqual({ eve: false, name: 'Agenda Sur' })
    expect(listener).toHaveBeenCalledTimes(1)
    // Lo mismo otra vez: no vuelve a avisar
    applyLook({ eve: false, name: 'Agenda Sur' }, { doc, storage, apiBase: 'https://api.x' })
    expect(listener).toHaveBeenCalledTimes(1)
    applyLook(EVE_LOOK, { doc, storage })
    expect(doc.title).toBe('EVE')
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
  })
})

describe('lo que se le entrega a otros', () => {
  it('la dirección neutra solo con el modo prendido y si ya hay una', () => {
    expect(neutralAddress(coordinator)).toBe('https://registro.com')
    // También cuando lo arma el Admin
    expect(shareAddress(admin, 'https://eve.app')).toBe('https://registro.com')
    expect(shareAddress({ role: 'coordinator', campaign: { ...campaign, neutralHost: null } }, 'https://eve.app')).toBe('https://eve.app')
    expect(shareAddress({ role: 'coordinator', campaign: { ...campaign, discreet: false } }, 'https://eve.app')).toBe('https://eve.app')
  })

  it('el «sigo aquí» solo cambia algo si cambió el modo, el nombre o la dirección', () => {
    expect(sameCampaignLook(campaign, { ...campaign })).toBe(true)
    expect(sameCampaignLook(campaign, { ...campaign, discreet: false })).toBe(false)
    expect(sameCampaignLook(campaign, { ...campaign, discreetName: 'Agenda' })).toBe(false)
    expect(sameCampaignLook({ discreet: false }, { discreet: false, discreetName: null, neutralHost: null })).toBe(true)
  })
})

describe('el ícono y «sin nada» (puntos 62 y 63)', () => {
  it('con el ícono propio: la pestaña, el iPhone y el manifiesto con sus imágenes del servidor', () => {
    const painted = paintFor({ eve: false, name: 'Registro', bare: false, icon: 4 }, 'https://api.x', 'https://registro.example')
    expect(painted).toMatchObject({
      title: 'Registro',
      icon: 'https://api.x/look/icon/64.png?v=4',
      iconType: 'image/png',
      touch: 'https://api.x/look/icon/180.png?v=4',
      manifest: 'https://api.x/look/manifest.webmanifest?name=Registro&v=4&from=https%3A%2F%2Fregistro.example',
    })
    expect(logoFor({ eve: false, name: 'Registro', icon: 4 }, 'https://api.x')).toBe('https://api.x/look/icon/192.png?v=4')
    expect(logoFor({ eve: false, name: 'Registro', icon: null })).toBe('/neutral/favicon.svg')
  })

  it('«sin nada»: la pestaña sin título y en blanco, sin logo; la app instalada sí lleva nombre', () => {
    const look = { eve: false, name: 'Agenda Sur', bare: true, icon: 2 }
    expect(paintFor(look, 'https://api.x')).toMatchObject({ title: '', icon: '/neutral/blank.png', appTitle: 'Agenda Sur' })
    expect(paintFor(look, 'https://api.x').touch).toBe('https://api.x/look/icon/180.png?v=2')
    expect(logoFor(look)).toBeNull()
    expect(logoFor(EVE_LOOK)).toBeNull()
  })

  it('lo que dice el servidor trae «sin nada» y el ícono; la campaña de quien entra también', async () => {
    const storage = memoryStorage()
    const get = vi.fn().mockResolvedValue({ data: { neutral: true, discreet: true, name: 'Agenda Sur', bare: true, icon: 3 } })
    await checkLook({ get, storage, host: 'eve.app' })
    expect(lookBeforeLogin(storage, 'eve.app')).toEqual(n('Agenda Sur', true, 3))
    rememberLook({ ...campaign, discreetName: 'Agenda', discreetBare: false, discreetIcon: 5 }, storage)
    expect(lookForUser(coordinator, storage)).toEqual(n('Agenda', false, 5))
    // Apagado: ni «sin nada» ni ícono
    rememberLook({ ...campaign, discreet: false, discreetBare: true, discreetIcon: 5 }, storage)
    expect(knownLook(storage)).toEqual({ discreet: false, name: null, bare: false, icon: null })
  })

  it('el «sigo aquí» también cambia si cambió el ícono o «sin nada»', () => {
    expect(sameCampaignLook(campaign, { ...campaign, discreetIcon: 2 })).toBe(false)
    expect(sameCampaignLook(campaign, { ...campaign, discreetBare: true })).toBe(false)
    expect(sameCampaignLook({ ...campaign, discreetIcon: 2 }, { ...campaign, discreetIcon: 2 })).toBe(true)
  })
})
