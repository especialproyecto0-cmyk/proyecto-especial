import { describe, expect, it } from 'vitest'
import {
  chipsWithCounts,
  COORD_HISTORY_CHIPS,
  coordinatorSummary,
  historyParams,
  historyState,
  pageText,
  pdfName,
  plazoRows,
  rangeOf,
  rangeText,
} from './activityHistory.js'

const plazos = [
  { id: 1, from: '2026-10-01', to: '2026-10-15', open: false },
  { id: 2, from: '2026-10-20', to: null, open: true },
]

describe('el historial y la descarga de la actividad', () => {
  it('las fechas: todo, un plazo o desde/hasta (al revés, se voltean)', () => {
    expect(rangeOf('all', plazos, '', '')).toEqual({ from: null, to: null })
    expect(rangeOf('1', plazos, '', '')).toEqual({ from: '2026-10-01', to: '2026-10-15' })
    expect(rangeOf('2', plazos, '', '')).toEqual({ from: '2026-10-20', to: null })
    expect(rangeOf('range', plazos, '2026-11-05', '2026-10-01')).toEqual({ from: '2026-10-01', to: '2026-11-05' })
    expect(rangeText({ from: null, to: null }, '2026-10-01', '2026-11-05')).toBe('Todo: del 1 oct 2026 al 5 nov 2026')
    expect(rangeText({ from: '2026-10-20', to: null }, '2026-10-01', '2026-11-05')).toBe('Del 20 oct 2026 al 5 nov 2026')
  })

  it('los botones con su número, lo que va al servidor y la página', () => {
    expect(chipsWithCounts(COORD_HISTORY_CHIPS, { all: 1284, 'to-verify': 78 })[1]).toEqual(['to-verify', 'Por verificar · 78'])
    expect(chipsWithCounts(COORD_HISTORY_CHIPS, { all: 1284 })[0]).toEqual(['', 'Todos · 1.284'])
    expect(historyParams({ q: '', state: 'not-in', from: '2026-10-01', to: '' }, 50)).toEqual({ state: 'not-in', from: '2026-10-01', offset: 50 })
    expect(pageText(50, 50, 1284)).toBe('51–100 de 1.284')
    expect(pageText(0, 0, 0)).toBe('Nada con esos filtros')
  })

  it('el estado de cada fila: el del coordinador, lo que digitó y lo que verificó el digitador', () => {
    expect(historyState('coordinator', { state: 'not-in' }).label).toBe('✗ No entró')
    expect(historyState('digitizer', { kind: 'verified', state: 'returned' }).label).toBe('↩ Devolvió')
    expect(historyState('digitizer', { kind: 'typed', state: 'waiting' }).label).toBe('En planilla')
  })

  it('el resumen del PDF: solo los días con algo, dentro de las fechas, y los plazos que las tocan', () => {
    const data = {
      days: [
        { day: '2026-10-14', typed: 86, approved: 70, notIn: 1, returned: 3, integrated: 60, helpers: [{ name: 'AYUDANTE JUAN', typed: 34 }] },
        { day: '2026-10-16', typed: 0, approved: 0, notIn: 0, returned: 0, integrated: 0, helpers: [] },
        { day: '2026-10-21', typed: 10, approved: 0, notIn: 0, returned: 0, integrated: 0, helpers: [], leaders: [{ name: 'PEDRO GÓMEZ, LÍDER', typed: 4 }] },
      ],
    }
    const all = coordinatorSummary(data, { from: null, to: null })
    // Él · Ayudantes · Líderes (los que digitan su propia gente, punto 91)
    expect(all.body).toEqual([
      ['14 oct 2026', '86', '52', '34', '0', '70', '1', '3', '60'],
      ['21 oct 2026', '10', '6', '0', '4', '0', '0', '0', '0'],
    ])
    expect(all.tiles[0]).toEqual(['días digitó', '2'])
    expect(coordinatorSummary(data, { from: '2026-10-20', to: null }).body).toHaveLength(1)
    expect(plazoRows(plazos, { from: '2026-10-16', to: null }, '2026-11-05')).toEqual([['20 oct 2026 – 5 nov 2026', 'Abierto']])
    expect(pdfName('Carlos Ruíz')).toBe('actividad-carlos-ruiz.pdf')
  })
})
