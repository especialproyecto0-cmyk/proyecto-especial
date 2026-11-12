import { describe, expect, it } from 'vitest'
import {
  PAGE_SIZE,
  coordinatorOptions,
  filterMatches,
  filterMisses,
  inCampaignText,
  indexMatches,
  indexMisses,
  leaderOptions,
  pageOf,
  pageText,
} from './externalCross.js'

const match = (cedula, nombre, leaderCedula, leaderNombre, coordinatorCedula, coordinatorNombre) => ({
  cedula,
  nombre,
  leaderCedula,
  leaderNombre,
  coordinatorCedula,
  coordinatorNombre,
})
const rows = indexMatches([
  match('1098765432', 'MARÍA ROJAS PÉREZ', '2001', 'CARLOS RUIZ', '1001', 'ANA GÓMEZ'),
  match('91234567', 'JORGE DÍAZ GÓMEZ', '2001', 'CARLOS RUIZ', '1001', 'ANA GÓMEZ'),
  match('1140876543', 'DIANA HERRERA MEJÍA', '2002', 'SANDRA VEGA', '1002', 'LUIS PARRA'),
])

describe('Comparar base externa: buscar en lo que coincide', () => {
  it('por nombre sin tildes ni mayúsculas, por pedazos, o por cédula (también con puntos)', () => {
    expect(filterMatches(rows, { query: 'rojas' }).map((r) => r.cedula)).toEqual(['1098765432'])
    expect(filterMatches(rows, { query: 'gomez' }).map((r) => r.cedula)).toEqual(['91234567'])
    expect(filterMatches(rows, { query: 'maria perez' }).map((r) => r.cedula)).toEqual(['1098765432'])
    expect(filterMatches(rows, { query: '1.098.765' }).map((r) => r.cedula)).toEqual(['1098765432'])
    expect(filterMatches(rows, { query: '  ' })).toHaveLength(3)
    expect(filterMatches(rows, { query: 'nadie' })).toHaveLength(0)
  })

  it('el coordinador y el líder se suman al buscador', () => {
    expect(filterMatches(rows, { coordinator: '1001' })).toHaveLength(2)
    expect(filterMatches(rows, { leader: '2002' }).map((r) => r.cedula)).toEqual(['1140876543'])
    expect(filterMatches(rows, { coordinator: '1001', query: 'diana' })).toHaveLength(0)
  })

  it('los filtros ofrecen los coordinadores y líderes del resultado, sin repetir y en orden', () => {
    expect(coordinatorOptions(rows)).toEqual([
      { cedula: '1001', nombre: 'ANA GÓMEZ' },
      { cedula: '1002', nombre: 'LUIS PARRA' },
    ])
    expect(leaderOptions(rows)).toEqual([
      { cedula: '2001', nombre: 'CARLOS RUIZ' },
      { cedula: '2002', nombre: 'SANDRA VEGA' },
    ])
    expect(leaderOptions(rows, '1002')).toEqual([{ cedula: '2002', nombre: 'SANDRA VEGA' }])
  })
})

describe('Comparar base externa: las que no coinciden', () => {
  const misses = indexMisses(['1020304050', '79856321'], [{ cedula: '1020304050', nombre: 'LUIS PARRA', rol: 'coordinator' }])

  it('marca las que están en la campaña con otro rol y se buscan por nombre o cédula', () => {
    expect(misses.map((m) => m.inCampaign?.rol ?? null)).toEqual(['coordinator', null])
    expect(filterMisses(misses, { onlyInCampaign: true }).map((m) => m.cedula)).toEqual(['1020304050'])
    expect(filterMisses(misses, { query: 'parra' }).map((m) => m.cedula)).toEqual(['1020304050'])
    expect(filterMisses(misses, { query: '7985' }).map((m) => m.cedula)).toEqual(['79856321'])
    expect(inCampaignText('coordinator')).toBe('Está en tu campaña como Coordinador')
    expect(inCampaignText('person')).toBe('Está en tu campaña, pero no es afiliado')
  })

  it('sirve con un resultado viejo que no trae enCampana', () => {
    expect(indexMisses(['1'], undefined)[0].inCampaign).toBeNull()
  })
})

describe('Comparar base externa: de a 50', () => {
  const list = Array.from({ length: 120 }, (_, i) => i)

  it('parte en páginas y no se sale de los bordes', () => {
    expect(pageOf(list, 0)).toMatchObject({ page: 0, pages: 3, from: 1, to: PAGE_SIZE, total: 120 })
    expect(pageOf(list, 2).items).toHaveLength(20)
    expect(pageOf(list, 9).page).toBe(2)
    expect(pageOf([], 0)).toMatchObject({ page: 0, pages: 1, from: 0, to: 0, total: 0 })
  })

  it('dice dónde vas', () => {
    expect(pageText(pageOf(Array.from({ length: 1240 }), 0))).toBe('1–50 de 1.240')
    expect(pageText(pageOf([], 0))).toBe('Ninguno')
  })

  it('busca rápido en 300 mil', () => {
    const big = indexMatches(
      Array.from({ length: 300_000 }, (_, i) => match(String(10_000_000 + i), `PERSONA ${i} APELLIDO`, '2001', 'L', '1001', 'C')),
    )
    const started = performance.now()
    expect(filterMatches(big, { query: '10299999' })).toHaveLength(1)
    expect(performance.now() - started).toBeLessThan(500)
  })
})
