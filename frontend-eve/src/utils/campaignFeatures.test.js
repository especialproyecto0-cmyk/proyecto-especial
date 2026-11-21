import { describe, it, expect } from 'vitest'
import { campaignHas } from './campaignFeatures.js'

describe('campaignHas', () => {
  it('Concejal (o sin tipo, como las sesiones de antes) tiene todo', () => {
    for (const f of ['photos', 'credentials', 'pedagogy', 'calls', 'transport', 'census', 'settingsToggles']) {
      expect(campaignHas('concejal', f)).toBe(true)
      expect(campaignHas(undefined, f)).toBe(true)
    }
  })
  it('Edil: sin fotos, credenciales, pedagogía, llamadas, transporte, censo ni interruptores', () => {
    for (const f of ['photos', 'credentials', 'pedagogy', 'calls', 'transport', 'census', 'externalCross', 'settingsToggles', 'mapColorModes', 'activities'])
      expect(campaignHas('edil', f)).toBe(false)
  })
  it('lo que no tiene marca de módulo lo tienen todos', () => {
    expect(campaignHas('edil', undefined)).toBe(true)
  })
})
