import { describe, it, expect } from 'vitest'
import {
  activityText,
  chartPoints,
  closingText,
  dayMarks,
  dayNumbers,
  dayTitle,
  exportRange,
  monthCalendar,
  monthDays,
  monthRange,
  monthSummaryText,
  movementsFileName,
  whoText,
  dayCounts,
} from './movements.js'

const kinds = {
  carga: { n: 1, added: 1200, removed: 0 },
  borrado: { n: 2, added: 0, removed: 300 },
  digitacion: { added: 40, removed: 2 },
  reconstruido: { added: 50, removed: 0 },
}

describe('Movimientos: lo que cuenta cada botón', () => {
  it('todo, solo cargas, solo borrados, solo lo uno por uno', () => {
    expect(dayNumbers(kinds)).toEqual({ added: 1290, removed: 302 })
    expect(dayNumbers(kinds, 'carga')).toEqual({ added: 1200, removed: 0 })
    expect(dayNumbers(kinds, 'borrado')).toEqual({ added: 0, removed: 300 })
    expect(dayNumbers(kinds, 'digitacion')).toEqual({ added: 90, removed: 2 })
    expect(dayNumbers(undefined)).toEqual({ added: 0, removed: 0 })
  })

  it('los puntos del día dicen qué se hizo de una vez', () => {
    expect(dayMarks(kinds).map((m) => m.text)).toEqual(['1 carga de Excel', '2 borrados'])
    expect(dayMarks(kinds, 'carga').map((m) => m.kind)).toEqual(['carga'])
    expect(dayMarks(kinds, 'digitacion')).toEqual([])
  })
})

describe('Movimientos: el calendario', () => {
  const data = {
    month: '2026-11',
    today: '2026-11-05',
    days: [
      { day: '2026-11-01', kinds: { reconstruido: { added: 50, removed: 0 } }, totals: null },
      { day: '2026-11-03', kinds, totals: null },
      { day: '2026-11-04', kinds: {}, totals: { affiliates: 10 } },
    ],
  }

  it('empieza el lunes, marca lo reconstruido y lo que todavía no llega', () => {
    const cells = monthCalendar(data)
    // 1 nov 2026 es domingo: seis casillas vacías antes
    expect(cells.slice(0, 6)).toEqual([null, null, null, null, null, null])
    const first = cells[6]
    expect(first).toMatchObject({ day: '2026-11-01', added: 50, rebuilt: true, future: false })
    expect(first.label).toBe('Domingo 1 de noviembre, entraron 50, reconstruido')
    expect(cells[8]).toMatchObject({ day: '2026-11-03', added: 1290, removed: 302 })
    expect(cells[10]).toMatchObject({ day: '2026-11-05', empty: true, future: false })
    expect(cells[11]).toMatchObject({ day: '2026-11-06', future: true })
    expect(cells.length).toBe(6 + 30)
  })

  it('en el celular, solo los días con algo, del más nuevo al más viejo', () => {
    expect(monthDays(data).map((c) => c.day)).toEqual(['2026-11-03', '2026-11-01'])
    expect(monthDays(data, 'borrado').map((c) => c.day)).toEqual(['2026-11-03'])
  })

  it('el título del día y el resumen del mes', () => {
    expect(dayTitle('2026-11-10', '2026-11-10')).toBe('Martes 10 de noviembre · hoy')
    expect(monthSummaryText({ added: 1290, removed: 302, uploads: 1, deletions: 2, integrations: 0, restores: 1 })).toBe(
      'Entraron 1.290 · Salieron 302 · 1 carga de Excel · 2 borrados · 1 restauración',
    )
  })

  it('los meses que se pueden ver', () => {
    expect(monthRange('2026-09-20', '2026-11-10')).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(monthRange(null, '2026-11-10')).toEqual(['2026-11'])
  })
})

describe('Movimientos: la curva y el día', () => {
  it('un punto por día; el día sin medir lleva el total anterior', () => {
    const points = chartPoints(
      [
        { day: '2026-11-01', affiliates: 100, reconstructed: true },
        { day: '2026-11-03', affiliates: 140, reconstructed: false },
      ],
      '2026-11-04',
    )
    expect(points.map((p) => `${p.label}:${p.value}`)).toEqual(['1 nov:100', '2 nov:100', '3 nov:140', '4 nov:140'])
    expect(points[0].rebuilt).toBe(true)
    expect(chartPoints([], '2026-11-04')).toEqual([])
  })

  it('cuántos hay de cada cosa en el día, para sus botones', () => {
    const detail = {
      movements: [{ kind: 'carga' }, { kind: 'carga' }, { kind: 'borrado' }, { kind: 'restauracion' }],
      activity: [{ actorName: 'ANA' }, { actorName: 'PEDRO' }],
      reconstructed: [{ actorName: 'LUIS' }],
    }
    expect(dayCounts(detail)).toEqual({ all: 7, carga: 2, borrado: 1, digitacion: 3, integracion: 1 })
    expect(dayCounts({ movements: [] })).toEqual({ all: 0, carga: 0, borrado: 0, digitacion: 0, integracion: 0 })
  })

  it('quién, lo uno por uno y el total al cierre', () => {
    expect(whoText({ actorName: 'ANA GÓMEZ', actorRole: 'Admin' })).toBe('Ana Gómez (Admin)')
    expect(activityText({ actorName: 'PEDRO PÉREZ', text: 'PEDRO PÉREZ digitó 85 afiliados' })).toBe('Pedro Pérez digitó 85 afiliados')
    expect(closingText({ affiliates: 1488, leaders: 10, coordinators: 1 }, { affiliates: 1788 })).toBe(
      '1.488 afiliados (−300) · 10 líderes · 1 coordinador',
    )
    expect(closingText(null)).toBe('')
  })

  it('el Excel: el mes, todo o entre dos fechas', () => {
    expect(exportRange('month', '2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(exportRange('all', '2026-02')).toEqual({ from: null, to: null })
    expect(exportRange('range', '2026-02', '2026-03-10', '2026-03-01')).toEqual({ from: '2026-03-01', to: '2026-03-10' })
    expect(movementsFileName('Edil Carlos', '2026-11-01', '2026-11-30')).toBe('movimientos-edil-carlos-2026-11-01-a-2026-11-30.xlsx')
  })
})
