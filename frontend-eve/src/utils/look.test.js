import { describe, expect, it, vi } from 'vitest'
import {
  EVE_LOOK,
  UNNAMED_LOOK,
  applyLook,
  checkHost,
  currentLook,
  isDiscreetFor,
  lookBeforeLogin,
  lookForUser,
  neutralAddress,
  paintFor,
  rememberDevice,
  sameCampaignLook,
  shareAddress,
  subscribeLook,
} from './look.js'

// Modo discreto (docs/adr/0011): la gente de fuera no ve el nombre EVE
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

describe('quién ve la app discreta', () => {
  it('todos los de la campaña discreta menos el Admin y el Super Admin', () => {
    expect(isDiscreetFor(coordinator)).toBe(true)
    expect(isDiscreetFor({ role: 'viewer', campaign })).toBe(true)
    expect(isDiscreetFor(admin)).toBe(false)
    expect(isDiscreetFor({ role: 'superadmin', campaign: null })).toBe(false)
    expect(isDiscreetFor({ role: 'coordinator', campaign: { ...campaign, discreet: false } })).toBe(false)
  })

  it('con el nombre que puso el Super Admin, o «Registro»', () => {
    expect(lookForUser(coordinator)).toEqual({ eve: false, name: 'Registro' })
    expect(lookForUser({ role: 'leader', campaign: { ...campaign, discreetName: 'Agenda Sur' } })).toEqual({
      eve: false,
      name: 'Agenda Sur',
    })
    expect(lookForUser({ role: 'leader', campaign: { ...campaign, discreetName: null } })).toEqual({ eve: false, name: 'Registro' })
    expect(lookForUser(admin)).toBe(EVE_LOOK)
  })
})

describe('la entrada, antes de saber quién entra', () => {
  it('sin nada guardado: neutra y sin nombre («Ingresa»)', () => {
    expect(lookBeforeLogin(memoryStorage(), 'eve.app')).toBe(UNNAMED_LOOK)
  })

  it('la dirección de siempre, ya preguntada: EVE; la neutra: sin nombre', () => {
    const storage = memoryStorage({ 'look.host': JSON.stringify({ host: 'eve.app', neutral: false }) })
    expect(lookBeforeLogin(storage, 'eve.app')).toBe(EVE_LOOK)
    // Lo guardado era de otra dirección: no cuenta
    expect(lookBeforeLogin(storage, 'registro.com')).toBe(UNNAMED_LOOK)
    const neutral = memoryStorage({ 'look.host': JSON.stringify({ host: 'registro.com', neutral: true }) })
    expect(lookBeforeLogin(neutral, 'registro.com')).toBe(UNNAMED_LOOK)
  })

  it('el equipo recuerda la campaña discreta que entró, también desde la dirección de siempre', () => {
    const storage = memoryStorage({ 'look.host': JSON.stringify({ host: 'eve.app', neutral: false }) })
    rememberDevice({ role: 'leader', campaign: { ...campaign, discreetName: 'Agenda Sur' } }, storage)
    expect(lookBeforeLogin(storage, 'eve.app')).toEqual({ eve: false, name: 'Agenda Sur' })
    // El Admin no lo cambia
    rememberDevice({ role: 'admin', campaign: { ...campaign, discreet: false } }, storage)
    expect(lookBeforeLogin(storage, 'eve.app')).toEqual({ eve: false, name: 'Agenda Sur' })
    // Alguien de una campaña que no es discreta, sí
    rememberDevice({ role: 'leader', campaign: { id: 4, discreet: false } }, storage)
    expect(lookBeforeLogin(storage, 'eve.app')).toBe(EVE_LOOK)
  })

  it('pregunta al servidor si es la dirección neutra y lo guarda', async () => {
    const storage = memoryStorage()
    const get = vi.fn().mockResolvedValue({ data: { neutral: false } })
    await checkHost({ get, storage, host: 'eve.app' })
    expect(get).toHaveBeenCalledWith('/look', { params: { host: 'eve.app' } })
    expect(lookBeforeLogin(storage, 'eve.app')).toBe(EVE_LOOK)
  })
})

describe('lo que se pinta', () => {
  it('EVE: lo de siempre; discreta: ícono sin letras, y el manifiesto fijo o el del servidor', () => {
    expect(paintFor(EVE_LOOK)).toMatchObject({ title: 'EVE', icon: '/favicon.svg', manifest: '/manifest.webmanifest', appTitle: 'EVE' })
    expect(paintFor({ eve: false, name: 'Registro' }, 'https://api.x')).toEqual({
      title: 'Registro',
      icon: '/neutral/favicon.svg',
      touch: '/neutral/apple-touch-icon.png',
      manifest: '/neutral.webmanifest',
      appTitle: 'Registro',
    })
    expect(paintFor({ eve: false, name: 'Agenda Sur' }, 'https://api.x').manifest).toBe(
      'https://api.x/look/manifest.webmanifest?name=Agenda%20Sur',
    )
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
  it('la dirección neutra solo en una campaña discreta que ya la tiene', () => {
    expect(neutralAddress(coordinator)).toBe('https://registro.com')
    // También cuando lo arma el Admin (él ve EVE, pero el mensaje es para alguien de fuera)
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
