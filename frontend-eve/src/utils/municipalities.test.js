import { describe, it, expect } from 'vitest'
import {
  excelMunicipalities,
  matchMunicipalities,
  municipalityProblem,
  officialMunicipality,
  recentMunicipalities,
  rememberMunicipality,
  suggestMunicipality,
} from './municipalities.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) }
}

describe('Ciudad: siempre una de la lista', () => {
  it('reconoce la ciudad sin importar tildes, mayúsculas ni variantes comunes (igual que el servidor)', () => {
    expect(officialMunicipality('bogota')).toBe('BOGOTÁ')
    expect(officialMunicipality('Bogotá D.C.')).toBe('BOGOTÁ')
    expect(officialMunicipality('B/QUILLA')).toBe('BARRANQUILLA')
    expect(officialMunicipality('Cartagena')).toBe('CARTAGENA DE INDIAS')
    expect(officialMunicipality('Pto Colombia')).toBe('PUERTO COLOMBIA')
    expect(officialMunicipality('Soledad, Atlántico')).toBe('SOLEDAD')
    expect(officialMunicipality('CHIMA')).toBe('CHIMA')
    expect(officialMunicipality('chimá')).toBe('CHIMÁ')
    expect(officialMunicipality('una ciudad cualquiera')).toBeNull()
  })

  it('no deja guardar una que no es de la lista; vacía sí', () => {
    expect(municipalityProblem('una ciudad cualquiera')).toBe('Escoge la ciudad de la lista')
    expect(municipalityProblem('BARANQUILLA')).toBe('Escoge la ciudad de la lista')
    expect(municipalityProblem('barranquilla')).toBeNull()
    expect(municipalityProblem('')).toBeNull()
    expect(municipalityProblem(undefined)).toBeNull()
  })

  it('«¿Quisiste decir…?» con la más parecida', () => {
    expect(suggestMunicipality('BARANQUILLA')).toBe('BARRANQUILLA')
    expect(suggestMunicipality('Soleda')).toBe('SOLEDAD')
    expect(suggestMunicipality('una ciudad cualquiera')).toBeNull()
  })

  it('mientras se escribe: por el comienzo de cada palabra, sin tildes, y las preferidas primero', () => {
    expect(matchMunicipalities('bogo')).toEqual(['BOGOTÁ'])
    expect(matchMunicipalities('colom', [], 3)).toContain('PUERTO COLOMBIA')
    expect(matchMunicipalities('cartagena')[0]).toBe('CARTAGENA DE INDIAS')
    expect(matchMunicipalities('b/quilla')[0]).toBe('BARRANQUILLA')
    // Sin escribir: solo las preferidas (la de la campaña y las recientes)
    expect(matchMunicipalities('', ['BARRANQUILLA', 'soledad', 'no existe'])).toEqual(['BARRANQUILLA', 'SOLEDAD'])
    // Las preferidas van antes entre las que coinciden igual de bien
    const sa = matchMunicipalities('sa', ['SABANALARGA'], 3)
    expect(sa[0]).toBe('SABANALARGA')
    expect(matchMunicipalities('zzz')).toEqual([])
  })

  it('recuerda las últimas ciudades escogidas en el equipo (las 5 últimas, sin repetir)', () => {
    const storage = memoryStorage()
    expect(recentMunicipalities(storage)).toEqual([])
    for (const name of ['SOLEDAD', 'MALAMBO', 'SOLEDAD', 'NO EXISTE', 'GALAPA', 'BARANOA', 'SABANALARGA', 'BARRANQUILLA'])
      rememberMunicipality(name, storage)
    expect(recentMunicipalities(storage)).toEqual(['BARRANQUILLA', 'SABANALARGA', 'BARANOA', 'GALAPA', 'SOLEDAD'])
    expect(recentMunicipalities({ getItem: () => 'basura' })).toEqual([])
  })

  it('las ciudades de un Excel antes de subirlo', () => {
    const rows = [
      { CIUDAD: 'Barranquilla' },
      { CIUDAD: 'B/QUILLA' },
      { MUNICIPIO: 'baranquilla' },
      { CIUDAD: 'BARANQUILLA ' },
      { CIUDAD: '' },
      {},
    ]
    expect(excelMunicipalities(rows)).toEqual({ listed: 2, unknown: [{ name: 'BARANQUILLA', count: 2 }], unknownRows: 2 })
  })
})
