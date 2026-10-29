import { describe, it, expect } from 'vitest'
import {
  addedMunicipalities,
  chosenMunicipality,
  cityChoicesFor,
  cityDecision,
  excelMunicipalities,
  matchMunicipalities,
  municipalityProblem,
  officialMunicipality,
  recentMunicipalities,
  rememberMunicipality,
  setAddedMunicipalities,
  suggestMunicipality,
  undecidedCities,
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
    expect(excelMunicipalities(rows)).toEqual({
      listed: 2,
      unknown: [{ key: 'BARANQUILLA', name: 'BARANQUILLA', count: 2, suggestion: 'BARRANQUILLA' }],
      unknownRows: 2,
    })
    // El Excel del digitador: la ciudad viene en otro campo
    expect(excelMunicipalities([{ municipality: 'San Juan X' }], (r) => r.municipality).unknown).toEqual([
      { key: 'SAN JUAN X', name: 'SAN JUAN X', count: 1, suggestion: null },
    ])
  })

  it('en el Excel, cada ciudad que no es de la lista se decide antes de subir', () => {
    const { unknown } = excelMunicipalities([{ CIUDAD: 'baranquilla' }, { CIUDAD: 'San Juan X' }, { CIUDAD: 'BARANQUILLA' }])
    // Sin tocar nada: la más parecida ya escogida; la que no tiene, falta
    expect(unknown.map((u) => cityDecision(u, {}))).toEqual(['BARRANQUILLA', undefined])
    expect(undecidedCities(unknown, {})).toBe(1)
    // Escribir a medias no cuenta; escogida o «sin ciudad», sí
    expect(undecidedCities(unknown, { 'SAN JUAN X': 'SOLE' })).toBe(1)
    expect(cityChoicesFor(unknown, { 'SAN JUAN X': 'soledad' })).toEqual({ BARANQUILLA: 'BARRANQUILLA', 'SAN JUAN X': 'SOLEDAD' })
    const choices = cityChoicesFor(unknown, { BARANQUILLA: 'MALAMBO', 'SAN JUAN X': null })
    expect(choices).toEqual({ BARANQUILLA: 'MALAMBO', 'SAN JUAN X': null })
    // Y así queda cada fila
    expect(chosenMunicipality('Baranquilla', choices)).toBe('MALAMBO')
    expect(chosenMunicipality('san juan x', choices)).toBeUndefined()
    expect(chosenMunicipality('Soledad', choices)).toBe('Soledad')
    expect(chosenMunicipality('', choices)).toBe('')
  })

  it('las que agrega el Super Admin cuentan como de la lista', () => {
    expect(officialMunicipality('barrancominas nuevo')).toBeNull()
    setAddedMunicipalities(['BARRANCOMINAS NUEVO'])
    expect(officialMunicipality('Barrancominas Nuevo')).toBe('BARRANCOMINAS NUEVO')
    expect(municipalityProblem('barrancominas nuevo')).toBeNull()
    expect(matchMunicipalities('barrancom')).toContain('BARRANCOMINAS NUEVO')
    expect(suggestMunicipality('BARANCOMINAS NUEVO')).toBe('BARRANCOMINAS NUEVO')
    expect(addedMunicipalities()).toEqual(['BARRANCOMINAS NUEVO'])
    setAddedMunicipalities([])
    expect(officialMunicipality('barrancominas nuevo')).toBeNull()
  })
})
