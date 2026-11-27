import { describe, it, expect } from 'vitest'
import { menuFor } from './navigation.js'

const ids = (items) => items.map((i) => i.id)

describe('menuFor', () => {
  it('Admin ve 20 opciones: las 15 de antes + Inicio, con las dos Pedagogías juntas en una, Digitadores aparte, la Libreta del Visor, el Historial, Actividades y Afiliados eliminados', () => {
    expect(ids(menuFor('admin')).sort()).toEqual(
      [
        'home', 'review', 'organization', 'search', 'credentials', 'reports', 'graphs', 'census', 'externalCross', 'affiliateReturns',
        'pedagogy', 'activities', 'calls', 'map', 'transport', 'uploads', 'digitizers', 'settings', 'visorNotebook', 'history',
      ].sort(),
    )
    // Actividades (punto 64) va en Campo, justo después de Pedagogía
    const admin = ids(menuFor('admin'))
    expect(admin.indexOf('activities')).toBe(admin.indexOf('pedagogy') + 1)
    expect(menuFor('admin').find((i) => i.id === 'activities')).toMatchObject({ label: 'Actividades', section: 'Campo' })
  })

  // Transporte ya no se esconde: el día de elecciones es del cliente. Adentro se
  // esconde solo «Distancia al puesto», que calcula con Google (ver TransportHome).
  it('en modo cliente se esconden las 3 herramientas de antes', () => {
    const hidden = ids(menuFor('admin')).filter((id) => !ids(menuFor('admin', { clientMode: true })).includes(id))
    expect(hidden.sort()).toEqual(['census', 'credentials', 'review'])
  })

  it('Supervisor: lo mismo que tenía antes, más Inicio y Llamadas — nunca Fotos, Credenciales, Censo, Cargas ni Configuración', () => {
    expect(ids(menuFor('supervisor')).sort()).toEqual(
      ['home', 'organization', 'search', 'reports', 'graphs', 'externalCross', 'pedagogy', 'activities', 'calls', 'map'].sort(),
    )
  })

  it('Visor: lo mismo que tenía antes, más Inicio y «Mi libreta» (justo debajo de Inicio)', () => {
    expect(ids(menuFor('viewer')).sort()).toEqual(
      ['home', 'notebook', 'search', 'organization', 'reports', 'graphs', 'pedagogy', 'activities', 'map', 'transport'].sort(),
    )
    expect(ids(menuFor('viewer')).slice(0, 2)).toEqual(['home', 'notebook'])
    expect(ids(menuFor('admin'))).not.toContain('notebook')
    expect(ids(menuFor('supervisor'))).not.toContain('notebook')
    // El Historial (punto 11) solo lo ve el Admin
    expect(ids(menuFor('supervisor'))).not.toContain('history')
    expect(ids(menuFor('viewer'))).not.toContain('history')
  })

  it('las opciones de una misma sección quedan juntas (los títulos de sección se pintan una sola vez)', () => {
    const sections = menuFor('admin').map((i) => i.section ?? '')
    const firstSeen = new Map()
    sections.forEach((s, i) => {
      if (!firstSeen.has(s)) firstSeen.set(s, i)
      else expect(sections[i - 1]).toBe(s)
    })
  })

  it('lo que espera verificación de los coordinadores sale en Digitadores, no en Cargas y exportes', () => {
    const menu = menuFor('admin', { badges: { verify: 7 } })
    expect(menu.find((i) => i.id === 'digitizers')).toMatchObject({ label: 'Digitadores', section: 'Personas', badge: 7 })
    expect(menu.find((i) => i.id === 'uploads').badge).toBe(0)
  })

  it('«Verificar «X»» solo mientras esta campaña verifica a otra, con el nombre de esa campaña', () => {
    expect(menuFor('admin').some((i) => i.id === 'verifyCampaign')).toBe(false)
    const menu = menuFor('admin', { when: { verifyCampaign: true }, labels: { verifyCampaign: 'Verificar «Edil Juan»' } })
    expect(menu.find((i) => i.id === 'verifyCampaign')).toMatchObject({ label: 'Verificar «Edil Juan»', section: 'Validación' })
    expect(menuFor('supervisor', { when: { verifyCampaign: true } }).some((i) => i.id === 'verifyCampaign')).toBe(false)
  })

  it('los contadores salen en la opción que les toca', () => {
    const menu = menuFor('admin', { badges: { photos: 5, census: 2 } })
    expect(menu.find((i) => i.id === 'review').badge).toBe(5)
    expect(menu.find((i) => i.id === 'census').badge).toBe(2)
    expect(menu.find((i) => i.id === 'reports').badge).toBe(0)
  })

  it('campaña Edil: solo cargar su información y ver lo relacionado con el censo', () => {
    const ids = menuFor('admin', { campaignType: 'edil' }).map((i) => i.id)
    expect(ids).toEqual(['home', 'organization', 'search', 'uploads', 'digitizers', 'affiliateReturns', 'reports', 'graphs', 'map', 'settings', 'history'])
  })

  it('«Verificación» (con Por corregir) solo mientras otra campaña la verifica antes de integrarla (también una Edil), con cuántos hay', () => {
    expect(menuFor('admin').some((i) => i.id === 'verifyReturns')).toBe(false)
    const menu = menuFor('admin', { campaignType: 'edil', when: { verifyReturns: true }, badges: { verifyReturns: 150 } })
    expect(menu.find((i) => i.id === 'verifyReturns')).toMatchObject({ label: 'Verificación', section: 'Validación', badge: 150 })
    expect(menuFor('supervisor', { when: { verifyReturns: true } }).some((i) => i.id === 'verifyReturns')).toBe(false)
  })

  it('«Afiliados eliminados» (punto 77): siempre para el Admin, con cuántos hay por revisar; nadie más', () => {
    expect(menuFor('admin').find((i) => i.id === 'affiliateReturns')).toMatchObject({ label: 'Afiliados eliminados', section: 'Validación' })
    const menu = menuFor('admin', { badges: { affiliateReturns: 3 } })
    expect(menu.find((i) => i.id === 'affiliateReturns')).toMatchObject({ label: 'Afiliados eliminados', badge: 3 })
    expect(menuFor('admin', { campaignType: 'edil' }).some((i) => i.id === 'affiliateReturns')).toBe(true)
    expect(menuFor('supervisor').some((i) => i.id === 'affiliateReturns')).toBe(false)
  })

  it('campaña Concejal (o sesión sin tipo): el menú de siempre', () => {
    expect(menuFor('admin', { campaignType: 'concejal' })).toEqual(menuFor('admin'))
  })

  // Punto 67: el Super Admin le quitó el censo a la campaña
  it('sin censo: el Admin no ve «Censo electoral»; lo demás, igual', () => {
    const all = ids(menuFor('admin'))
    const noCensus = ids(menuFor('admin', { noCensus: true }))
    expect(all).toContain('census')
    expect(noCensus).not.toContain('census')
    expect(noCensus).toEqual(all.filter((id) => id !== 'census'))
    expect(ids(menuFor('admin', { noCensus: false }))).toEqual(all)
  })
})
