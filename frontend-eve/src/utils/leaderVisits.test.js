import { describe, it, expect } from 'vitest'
import {
  withCurrentStatus,
  filterVisits,
  statusCounts,
  visitFilterOptions,
  visitExcelRows,
  visitAsLeader,
  localDay,
  visitsLoadError,
} from './leaderVisits.js'

const visit = (over) => ({
  id: 1,
  leaderCedula: '100',
  leaderFirstName: 'ANA',
  leaderLastName: 'PÉREZ',
  status: 'ok',
  createdAt: new Date(2026, 9, 4, 15, 30).toISOString(),
  pedagogoCedula: 'P1',
  pedagogoFirstName: 'PEDRO',
  pedagogoLastName: 'GÓMEZ',
  coordinatorCedula: 'C1',
  coordinatorFirstName: 'AYMER',
  coordinatorLastName: 'PEREIRA',
  groupCode: 'R',
  groupName: 'GRUPO R',
  notes: 'casa cerrada',
  visitCount: 2,
  ...over,
})

const visits = [
  visit(),
  visit({
    id: 2,
    leaderCedula: '200',
    leaderFirstName: 'LUIS',
    status: 'flagged',
    pedagogoCedula: 'P2',
    pedagogoFirstName: 'MARTA',
    groupCode: 'E',
    groupName: 'EMPRESAS',
    notes: null,
  }),
  visit({ id: 3, leaderCedula: '300', leaderFirstName: 'SOFÍA', status: 'revisit', createdAt: new Date(2026, 9, 1, 9, 0).toISOString() }),
]

describe('visitas de Pedagogía de Líderes', () => {
  it('filtra por estado, pedagogo, grupo, coordinador y fechas', () => {
    expect(filterVisits(visits, { status: 'flagged' }).map((v) => v.id)).toEqual([2])
    expect(filterVisits(visits, { pedagogo: 'P1' }).map((v) => v.id)).toEqual([1, 3])
    expect(filterVisits(visits, { group: 'E' }).map((v) => v.id)).toEqual([2])
    expect(filterVisits(visits, { coordinator: 'C1' }).length).toBe(3)
    expect(filterVisits(visits, { from: '2026-10-02' }).map((v) => v.id)).toEqual([1, 2])
    expect(filterVisits(visits, { to: '2026-10-01' }).map((v) => v.id)).toEqual([3])
    expect(filterVisits(visits, {}).length).toBe(3)
  })

  it('busca por nombre sin tildes, cédula o comentario', () => {
    expect(filterVisits(visits, { q: 'sofia' }).map((v) => v.id)).toEqual([3])
    expect(filterVisits(visits, { q: '200' }).map((v) => v.id)).toEqual([2])
    expect(filterVisits(visits, { q: 'CERRADA' }).map((v) => v.id)).toEqual([1, 3])
  })

  it('marcados / volver a ver: según el estado de hoy del líder', () => {
    const rows = [visit({ id: 1, status: 'flagged', currentStatus: 'flagged' }), visit({ id: 2, status: 'flagged', currentStatus: 'ok' })]
    expect(withCurrentStatus(rows, 'flagged').map((v) => v.id)).toEqual([1])
  })

  it('cuenta cada estado', () => {
    expect(statusCounts(visits)).toEqual({ all: 3, ok: 1, revisit: 1, flagged: 1 })
  })

  it('arma las opciones de los filtros', () => {
    const o = visitFilterOptions(visits)
    expect(o.pedagogos).toEqual([
      { value: 'P2', label: 'MARTA GÓMEZ' },
      { value: 'P1', label: 'PEDRO GÓMEZ' },
    ])
    expect(o.groups.map((g) => g.label)).toEqual(['EMPRESAS', 'GRUPO R'])
    expect(o.coordinators).toEqual([{ value: 'C1', label: 'AYMER PEREIRA' }])
  })

  it('el Excel trae toda la relación', () => {
    const [row] = visitExcelRows([
      visit({
        hasPublicity: true,
        addressCorrect: false,
        suggestedAddress: 'CL 1 # 2-3',
        suggestedNeighborhood: 'CENTRO',
        phoneCorrect: null,
      }),
    ])
    expect(row).toMatchObject({
      'Cédula líder': '100',
      Líder: 'ANA PÉREZ',
      Coordinador: 'AYMER PEREIRA',
      Grupo: 'GRUPO R',
      Estado: 'Todo bien',
      Pedagogo: 'PEDRO GÓMEZ',
      'Fecha de la visita': '2026-10-04 15:30',
      'Visitas al líder': 2,
      '¿Tiene publicidad?': 'Sí',
      '¿Dirección correcta?': 'No',
      'Dirección sugerida': 'CL 1 # 2-3',
      'Barrio sugerido': 'CENTRO',
      '¿Teléfono correcto?': '',
      Comentario: 'casa cerrada',
      'Foto del líder': 'No',
    })
    expect(Object.keys(row).length).toBe(24)
  })

  it('el Excel dice cuando el líder no vive en esa dirección', () => {
    const [row] = visitExcelRows([visit({ addressCorrect: false, addressUnknown: true, suggestedAddress: null })])
    expect(row['Dirección sugerida']).toBe('NO VIVE AHÍ (no se sabe la nueva)')
    expect(row['Barrio sugerido']).toBe('')
  })

  it('el Excel dice cuando el pedagogo no sabe el teléfono correcto', () => {
    const [row] = visitExcelRows([visit({ phoneCorrect: false, phoneUnknown: true, suggestedPhone: null })])
    expect(row['¿Teléfono correcto?']).toBe('No')
    expect(row['Teléfono sugerido']).toBe('NO SE SABE EL CORRECTO')
  })

  it('una visita abre la misma ficha de siempre', () => {
    expect(visitAsLeader(visit({ currentStatus: 'flagged' }))).toEqual({
      personCedula: '100',
      person: { firstName: 'ANA', lastName: 'PÉREZ' },
      pedagogyStatus: 'flagged',
      coordinatorCedula: 'C1',
      coordinator: { person: { firstName: 'AYMER', lastName: 'PEREIRA' } },
    })
    expect(localDay(new Date(2026, 0, 5, 23, 59).toISOString())).toBe('2026-01-05')
  })
})

describe('cuando las visitas no cargan', () => {
  it('dice qué respondió el servidor', () => {
    expect(visitsLoadError({ response: { status: 404 } })).toContain('todavía no tiene esta versión')
    expect(visitsLoadError({ message: 'Network Error' })).toContain('No hubo respuesta del servidor')
    expect(visitsLoadError({ response: { status: 500, data: { message: 'Internal server error' } } })).toBe(
      'No se pudieron cargar las visitas (el servidor respondió 500: Internal server error).',
    )
  })
})
