import { describe, it, expect } from 'vitest'
import { combinedBody, personRow, rosterHead, ROSTER_COLUMNS, firstRosterRows, countRosterRows, renderRoster } from './rosterPdf.js'

const person = (over) => ({
  cedula: '123',
  name: 'ANA PÉREZ',
  phone: '3001234567',
  address: 'CALLE 45 #23-10',
  neighborhood: 'CENTRO',
  census: {
    department: 'ATLÁNTICO',
    municipality: 'BARRANQUILLA',
    zone: '01',
    locality: 'NORTE',
    place: 'IE SAN JOSÉ',
    placeAddress: 'CL 70 #20-10',
    table: '7',
  },
  ...over,
})

describe('PDF del Detallado de Planillas', () => {
  it('sin ciudad de residencia; con departamento y municipio de votación', () => {
    const heads = rosterHead()[1]
    expect(heads).not.toContain('Ciudad (residencia)')
    expect(heads).toEqual(expect.arrayContaining(['Departamento', 'Municipio', 'Puesto', 'Mesa']))
    expect(rosterHead()[0].reduce((s, c) => s + c.colSpan, 0)).toBe(ROSTER_COLUMNS.length)
  })

  it('en censo: una celda por columna', () => {
    const row = personRow(person(), 4)
    expect(row).toHaveLength(ROSTER_COLUMNS.length)
    expect(row[0]).toBe('4')
    expect(row.slice(-7)).toEqual(['ATLÁNTICO', 'BARRANQUILLA', '01', 'NORTE', 'IE SAN JOSÉ', 'CL 70 #20-10', '7'])
  })

  it('sin censo: "No encontrado" una sola vez, ocupando las columnas de votación', () => {
    const row = personRow(person({ census: null, censusNote: 'Todavía sin cruzar con el censo' }), 1)
    expect(row).toHaveLength(7)
    expect(row[6]).toMatchObject({ content: 'Todavía sin cruzar con el censo', colSpan: 7 })
  })

  it('todo junto: una franja por líder y numeración seguida', () => {
    const body = combinedBody([
      { leaderName: 'LUIS', leaderCedula: '9', coordName: 'EVA', people: [person(), person()] },
      { leaderName: 'JUAN', leaderCedula: '8', coordName: 'EVA', people: [person()] },
    ])
    expect(body).toHaveLength(5)
    expect(body[0][0].content).toMatch(/^LÍDER: LUIS \(CC 9\).*2 afiliados$/)
    expect(body[3][0].content).toMatch(/1 afiliado$/)
    expect(body[4][0]).toBe('3')
  })
})

describe('anchos', () => {
  it('las columnas llenan justo el ancho útil de la hoja carta horizontal', () => {
    expect(ROSTER_COLUMNS.reduce((s, c) => s + c.width, 0)).toBe(792 - 2 * 28)
  })
})

describe('Planillas grandes: vista previa con las primeras personas', () => {
  const person = (i) => ({ cedula: String(i), name: `P${i}`, census: null })
  const params = {
    groups: [
      { leaderName: 'A', leaderCedula: '1', coordName: 'C', people: [1, 2, 3].map(person) },
      { leaderName: 'B', leaderCedula: '2', coordName: 'C', people: [4, 5, 6, 7].map(person) },
    ],
    combined: false,
    filterLine: '',
    sortLine: '',
  }

  it('cuenta personas y recorta: líderes completos que quepan y el siguiente a medias', () => {
    expect(countRosterRows(params)).toBe(7)
    const cut = firstRosterRows(params, 5)
    expect(cut.preview).toBe(true)
    expect(cut.groups.map((g) => [g.leaderName, g.people.length, g.fullCount])).toEqual([
      ['A', 3, undefined],
      ['B', 2, 4],
    ])
    // El total del informe no sale recortado
    expect(cut.totalPeople).toBe(7)
  })

  it('va avisando el avance hasta la última persona', () => {
    const seen = []
    renderRoster(params, undefined, (done, total) => seen.push([done, total]))
    expect(seen.at(-1)).toEqual([7, 7])
  })
})
