import { describe, expect, it } from 'vitest'
import { BIG_SELECTION, bigSelectionQuestion, coordinatorsOfLeaders, countsByCoordinator, selectionTotal } from './coordinatorScope.js'
import { SCOPE_PART, scopedPath } from './reportData.js'

// Punto 68: los listados, primero el coordinador
const leaders = [
  { personCedula: 'L1', coordinatorCedula: 'C1' },
  { personCedula: 'L2', coordinatorCedula: 'C1' },
  { personCedula: 'L3', coordinatorCedula: 'C2' },
  { personCedula: 'L4', coordinatorCedula: 'C3' },
]
const coordinators = ['C1', 'C2', 'C3'].map((personCedula) => ({ personCedula }))

describe('countsByCoordinator', () => {
  it('suma lo de sus líderes; un líder sin conteo cuenta 0', () => {
    const counts = countsByCoordinator(leaders, [
      { leaderCedula: 'L1', total: 10 },
      { leaderCedula: 'L2', total: 5 },
      { leaderCedula: 'L3', total: 7 },
    ])
    expect(Object.fromEntries(counts)).toEqual({ C1: 15, C2: 7, C3: 0 })
    expect(selectionTotal(new Set(['C1', 'C3']), counts)).toBe(15)
  })
})

describe('bigSelectionQuestion', () => {
  const countByCoordinator = new Map([
    ['C1', 30_000],
    ['C2', 25_000],
    ['C3', 1_000],
  ])
  const ask = (next, current = []) => bigSelectionQuestion(new Set(next), new Set(current), { coordinators, countByCoordinator })

  it('hasta 50 mil no pregunta', () => {
    expect(ask(['C1'])).toBeNull()
    expect(ask(['C1', 'C3'])).toBeNull()
    expect(BIG_SELECTION).toBe(50_000)
  })

  it('al pasar de 50 mil pregunta con cuántos son', () => {
    const q = ask(['C1', 'C2'], ['C1'])
    expect(q.title).toBe('¿Traer 55.000 afiliados?')
    expect(q.confirmLabel).toBe('Sí, traerlos')
    expect(q.message).toContain('Son 55.000 afiliados')
    expect(q.message).not.toMatch(/Cargas y exportes/)
  })

  it('toda la campaña lo dice así', () => {
    const q = ask(['C1', 'C2', 'C3'])
    expect(q.title).toBe('¿Traer toda la campaña?')
    expect(q.confirmLabel).toBe('Sí, traer toda la campaña')
  })

  it('si ya era mucho (ya dijo que sí), no vuelve a preguntar', () => {
    expect(ask(['C1', 'C2', 'C3'], ['C1', 'C2'])).toBeNull()
  })
})

describe('coordinatorsOfLeaders', () => {
  it('los coordinadores de los líderes marcados, sin repetir', () => {
    expect([...coordinatorsOfLeaders(new Set(['L1', 'L2', 'L4']), leaders)].sort()).toEqual(['C1', 'C3'])
    expect(coordinatorsOfLeaders(new Set(), leaders).size).toBe(0)
  })
})

describe('scopedPath', () => {
  it('los coordinadores, el estado y el grupo de columnas van en la dirección', () => {
    expect(scopedPath({ coordinators: ['101', '102'] })).toBe('/affiliates/report-data?v=2&coordinators=101,102')
    expect(scopedPath({ status: 'not_found' })).toBe('/affiliates/report-data?v=2&status=not_found')
    expect(scopedPath({ coordinators: ['7'], set: 'cumpleanos' })).toBe('/affiliates/report-data?v=2&coordinators=7&set=cumpleanos')
    // Un grupo que el servidor no conoce no se manda
    expect(scopedPath({ status: 'not_found', set: 'otro' })).toBe('/affiliates/report-data?v=2&status=not_found')
    expect(SCOPE_PART).toBe(100)
  })
})
