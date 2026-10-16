import { describe, it, expect } from 'vitest'
import { countsAsWork, leavesApp, createWorkTracker, LEFT_APP_MS } from './workInProgress.js'

// ¿Hay algo a medias? Si lo hay, EVE no se actualiza sola (ver appUpdate.js).

const field = (tagName, attrs = {}, value = '') => ({
  tagName,
  value,
  isConnected: true,
  getAttribute: (name) => attrs[name] ?? null,
})
const link = (href) => field('A', { href })

describe('qué cuenta como trabajo', () => {
  it('escribir en un campo o un texto largo, elegir una foto, marcar una casilla', () => {
    expect(countsAsWork(field('INPUT'))).toBe(true)
    expect(countsAsWork(field('INPUT', { type: 'tel' }))).toBe(true)
    expect(countsAsWork(field('TEXTAREA'))).toBe(true)
    expect(countsAsWork(field('INPUT', { type: 'file' }))).toBe(true)
    expect(countsAsWork(field('INPUT', { type: 'checkbox' }))).toBe(true)
  })

  it('el buscador, los filtros y las listas de opciones no cuentan', () => {
    expect(countsAsWork(field('INPUT', { type: 'search' }))).toBe(false)
    expect(countsAsWork(field('INPUT', { placeholder: 'Buscar por nombre o cédula' }))).toBe(false)
    expect(countsAsWork(field('INPUT', { 'aria-label': 'Filtrar líderes' }))).toBe(false)
    expect(countsAsWork(field('SELECT'))).toBe(false)
    expect(countsAsWork(field('BUTTON'))).toBe(false)
    expect(countsAsWork(null)).toBe(false)
  })

  it('salir a llamar, a WhatsApp o a la cámara', () => {
    expect(leavesApp(link('tel:3001234567'))).toBe(true)
    expect(leavesApp(link('https://wa.me/573001234567?text=Hola'))).toBe(true)
    expect(leavesApp(field('INPUT', { type: 'file' }))).toBe(true)
    expect(leavesApp(link('#/buscar'))).toBe(false)
    expect(leavesApp(link('https://www.google.com/maps'))).toBe(false)
    expect(leavesApp(null)).toBe(false)
  })
})

describe('¿hay algo a medias?', () => {
  const setup = (opts = {}) => {
    let t = 1_000_000
    const tracker = createWorkTracker({ now: () => t, ...opts })
    return { tracker, later: (ms) => (t += ms) }
  }

  it('nada a medias al empezar', () => {
    expect(setup().tracker.isBusy()).toBe(false)
  })

  it('un campo escrito que sigue en pantalla; si se borra o se cierra, ya no', () => {
    const { tracker } = setup()
    const address = field('INPUT', {}, 'Calle 45')
    tracker.typed(address)
    expect(tracker.isBusy()).toBe(true)
    address.value = ''
    expect(tracker.isBusy()).toBe(false)
    address.value = 'Calle 45'
    address.isConnected = false // se cerró ese formulario
    expect(tracker.isBusy()).toBe(false)
  })

  it('el buscador no cuenta aunque tenga texto', () => {
    const { tracker } = setup()
    tracker.typed(field('INPUT', { type: 'search' }, 'maría'))
    expect(tracker.isBusy()).toBe(false)
  })

  it('al guardar, lo marcado ya se usó; un texto que sigue escrito sigue contando', () => {
    const { tracker } = setup()
    const box = field('INPUT', { type: 'checkbox' })
    const note = field('TEXTAREA', {}, 'no estaba en casa')
    tracker.typed(box)
    expect(tracker.isBusy()).toBe(true)
    tracker.saveStarted()
    tracker.saveEnded(true)
    expect(tracker.isBusy()).toBe(false)
    tracker.typed(note)
    tracker.saveStarted()
    tracker.saveEnded(true) // se guardó otra cosa; la nota sigue sin guardar
    expect(tracker.isBusy()).toBe(true)
  })

  it('mientras se guarda algo; si falla, lo escrito sigue contando', () => {
    const { tracker } = setup()
    tracker.saveStarted()
    expect(tracker.isBusy()).toBe(true)
    tracker.saveEnded(true)
    expect(tracker.isBusy()).toBe(false)

    const box = field('INPUT', { type: 'checkbox' })
    tracker.typed(box)
    tracker.saveStarted()
    tracker.saveEnded(false) // no se guardó: lo marcado sigue a medias
    expect(tracker.isBusy()).toBe(true)
  })

  it('una ventana abierta', () => {
    let open = true
    const { tracker } = setup({ hasOpenWindow: () => open })
    expect(tracker.isBusy()).toBe(true)
    open = false
    expect(tracker.isBusy()).toBe(false)
  })

  it('salió a llamar: hasta que guarde, cambie de pantalla o pasen 30 minutos', () => {
    const { tracker, later } = setup()
    tracker.clicked(link('tel:3001234567'))
    later(12 * 60_000)
    expect(tracker.isBusy()).toBe(true)
    tracker.saveStarted()
    tracker.saveEnded(true)
    expect(tracker.isBusy()).toBe(false)

    tracker.clicked(link('https://wa.me/573001234567'))
    tracker.screenChanged()
    expect(tracker.isBusy()).toBe(false)

    tracker.clicked(link('tel:3001234567'))
    later(LEFT_APP_MS - 1)
    expect(tracker.isBusy()).toBe(true)
    later(1)
    expect(tracker.isBusy()).toBe(false)
  })

  it('salió a la cámara: al volver con la foto cuenta la foto; si cancela, nada', () => {
    const { tracker } = setup()
    const picker = field('INPUT', { type: 'file' })
    tracker.clicked(picker)
    expect(tracker.isBusy()).toBe(true)
    picker.value = 'C:\\fakepath\\foto.jpg'
    tracker.typed(picker)
    expect(tracker.isBusy()).toBe(true)
    picker.value = '' // la pantalla limpia el campo después de subirla
    tracker.saveStarted()
    tracker.saveEnded(true)
    expect(tracker.isBusy()).toBe(false)

    tracker.clicked(picker)
    tracker.pickerCanceled()
    expect(tracker.isBusy()).toBe(false)
  })
})
