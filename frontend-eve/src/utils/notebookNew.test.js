import { describe, it, expect } from 'vitest'
import {
  EMPTY_GROUPS,
  addPreviewText,
  attendedLine,
  dayShort,
  groupsForServer,
  hasGroups,
  initials,
  leaderAttendanceText,
  meetingBadge,
  meetingStateText,
  rangeLabel,
} from './notebook.js'

describe('«+ Agregar» en la reunión', () => {
  it('los grupos van al servidor solo con las cédulas', () => {
    const g = {
      ...EMPTY_GROUPS,
      leadersOf: [{ cedula: '1', name: 'ANA', leaders: 3 }],
      allCoordinators: true,
      copyFrom: { id: 9, name: 'X' },
    }
    expect(groupsForServer(g)).toEqual({
      leadersOf: ['1'],
      withCoordinator: true,
      coordinators: [],
      allCoordinators: true,
      people: [],
      copyFrom: 9,
    })
    expect(hasGroups(EMPTY_GROUPS)).toBe(false)
    expect(hasGroups(g)).toBe(true)
  })

  it('cuántos entran, en palabras', () => {
    expect(addPreviewText({ total: 23, coordinators: 1, leaders: 22, affiliates: 0, others: 0, already: 4 })).toBe(
      'Se agregan 23: 1 coordinador y 22 líderes',
    )
    expect(addPreviewText({ total: 1, coordinators: 0, leaders: 1, affiliates: 0, others: 0, already: 0 })).toBe('Se agrega 1: 1 líder')
    expect(addPreviewText({ total: 0, coordinators: 0, leaders: 0, affiliates: 0, others: 0, already: 5 })).toBe(
      'Todos ya estaban en la lista.',
    )
  })

  it('las iniciales cuando no hay foto', () => {
    expect(initials('ana maría pérez')).toBe('AM')
    expect(initials('')).toBe('')
  })
})

describe('La ficha', () => {
  it('fue a cuántas (las próximas no cuentan)', () => {
    expect(attendedLine({ went: 14, missed: 6, upcoming: 1 })).toEqual({ went: 14, done: 20, pct: 70 })
    expect(attendedLine({ went: 0, missed: 0, upcoming: 2 })).toBeNull()
  })

  it('cómo le fue en cada reunión', () => {
    expect(meetingStateText({ state: 'missed' })).toEqual({ text: '× No llegó', tone: 'bad' })
    expect(meetingStateText({ state: 'went', arrivedAt: null })).toEqual({ text: '✓ Fue', tone: 'ok' })
    expect(meetingStateText({ state: 'next', startsAt: '2026-11-12T23:00:00Z' }).tone).toBe('next')
  })

  it('sus líderes: fue a 5 de 7, nunca ha ido o no ha estado en tus listas', () => {
    expect(leaderAttendanceText({ invited: 7, went: 5 })).toBe('Fue a 5 de 7')
    expect(leaderAttendanceText({ invited: 3, went: 0 })).toBe('Nunca ha ido · 0 de 3')
    expect(leaderAttendanceText({ invited: 0, went: 0 })).toBe('No ha estado en tus listas')
  })
})

describe('Los filtros', () => {
  it('las fechas en corto', () => {
    expect(dayShort('2026-11-03')).toBe('3 nov')
    expect(rangeLabel('2026-11-03', '2026-11-09')).toBe('Del 3 nov al 9 nov')
    expect(rangeLabel('2026-11-03', '')).toBe('Desde el 3 nov')
    expect(rangeLabel('', '2026-11-09')).toBe('Hasta el 9 nov')
    expect(rangeLabel('', '')).toBe('')
  })

  it('la marca de cada reunión: próxima, hoy o sin terminar', () => {
    const now = new Date('2026-11-09T15:00:00Z')
    expect(meetingBadge({ startsAt: '2026-11-12T23:00:00Z' }, now)).toEqual({ text: 'Próxima', tone: 'accent' })
    expect(meetingBadge({ startsAt: '2026-11-09T13:00:00Z', finishedAt: null }, now)).toEqual({ text: 'Hoy', tone: 'accent' })
    expect(meetingBadge({ startsAt: '2026-11-03T23:00:00Z', finishedAt: null }, now)).toEqual({ text: 'Sin terminar', tone: 'warn' })
    expect(meetingBadge({ startsAt: '2026-11-03T23:00:00Z', finishedAt: '2026-11-04T01:00:00Z' }, now)).toBeNull()
  })
})
