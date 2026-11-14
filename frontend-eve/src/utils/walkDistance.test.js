import { describe, expect, it } from 'vitest'
import { calcOutlook, googleLine, metersText, minutesText, reasonOf, routeUrl, searchUrl, usdText, walkText } from './walkDistance.js'

describe('la distancia a pie', () => {
  it('metros, minutos y los dos juntos', () => {
    expect(metersText(800)).toBe('800 m')
    expect(metersText(1400)).toBe('1,4 km')
    expect(metersText(2000)).toBe('2 km')
    expect(metersText(null)).toBe('—')
    expect(minutesText(720)).toBe('12 min')
    expect(minutesText(20)).toBe('1 min')
    expect(minutesText(3900)).toBe('1 h 5 min')
    expect(minutesText(7200)).toBe('2 h')
    expect(walkText(800, 720)).toBe('800 m · 12 min')
    expect(walkText(800, null)).toBe('800 m')
    expect(walkText(null, null)).toBe('—')
  })
  it('dólares', () => {
    expect(usdText(0)).toBe('US$0')
    expect(usdText(1040)).toBe('US$1.040')
    expect(usdText(0.4)).toBe('US$0,40')
  })
  it('ver la ruta en Google Maps, a pie', () => {
    expect(routeUrl({ lat: 10.9, lng: -74.8 }, { lat: 10.95, lng: -74.79 })).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=10.9,-74.8&destination=10.95,-74.79&travelmode=walking',
    )
    expect(routeUrl(null, { lat: 1, lng: 2 })).toBeNull()
  })
  it('buscar un puesto o una casa en Google Maps, con lo que se sepa', () => {
    expect(searchUrl(['IE San José', 'Calle 45 # 12-30', 'BARRANQUILLA', 'Colombia'])).toBe(
      'https://www.google.com/maps/search/?api=1&query=IE%20San%20Jos%C3%A9%2C%20Calle%2045%20%23%2012-30%2C%20BARRANQUILLA%2C%20Colombia',
    )
    expect(searchUrl(['Colegio', null, ' ', 'SOLEDAD'])).toBe('https://www.google.com/maps/search/?api=1&query=Colegio%2C%20SOLEDAD')
    expect(searchUrl([null, ''])).toBeNull()
  })
  it('por qué hay que revisar la dirección', () => {
    expect(reasonOf({ home: { lat: 1, lng: 2 }, precision: 'street' })).toBe('street')
    expect(reasonOf({ home: null, precision: null })).toBe('none')
  })
})

describe('lo gratis y el tope', () => {
  const google = { enabled: true, mode: 'free', freeLeft: { geocode: 9344, route: 7850 }, budgetUsd: 0, spentUsd: 0 }
  it('la línea de arriba', () => {
    expect(googleLine(google)).toBe('Solo lo gratis: te quedan 7.850 caminos y 9.344 casas gratis este mes')
    expect(googleLine({ ...google, mode: 'budget', budgetUsd: 1200, spentUsd: 212 })).toBe(
      'Con tope de US$1.200 al mes (llevan US$212): te quedan 7.850 caminos y 9.344 casas gratis este mes',
    )
    expect(googleLine({ ...google, enabled: false })).toBe('El Super Admin tiene apagado Google Maps para esta campaña.')
  })
  it('antes de calcular: si alcanza', () => {
    const summary = { toLocate: 640, toMeasure: 5500, google: { ...google, costUsd: 0, can: { geocode: 640, route: 5500 } } }
    expect(calcOutlook(summary)).toMatchObject({ toLocate: 640, toMeasure: 5500, cost: 0, fits: true, nothing: false })
    expect(calcOutlook({ ...summary, google: { ...summary.google, can: { geocode: 640, route: 2000 } } }).fits).toBe(false)
    expect(calcOutlook({ toLocate: 0, toMeasure: 0, google }).nothing).toBe(true)
  })
})
