import { describe, expect, it } from 'vitest'
import { monthCells, periodList, weekRows } from './coordinatorActivity.js'
import { digitizerDayDetail, digitizerKind, digitizerLine, digitizerTiles, scopeLine, usesSheets } from './digitizerActivity.js'

const day = (d, extra = {}) => ({
  day: d,
  typed: 0,
  affiliates: 0,
  leaders: 0,
  coordinators: 0,
  firstAt: null,
  lastAt: null,
  inBase: 0,
  integrated: 0,
  crossed: 0,
  approved: 0,
  notIn: 0,
  returned: 0,
  byCoordinator: [],
  alerts: 0,
  login: false,
  ...extra,
})

// Laura: digita afiliados y líderes (en planillas) y desde octubre verifica a Carlos y a Marta
const data = {
  digitizer: {
    cedula: 'DIG-1',
    username: 'laura',
    name: 'LAURA MEJIA RUIZ',
    scope: { affiliates: true, leaders: true, coordinators: false, verify: true },
    suspended: false,
    accessUntil: '2026-12-01T04:59:59.000Z',
    verifying: [
      { cedula: '1040000001', name: 'CARLOS RUIZ ORTIZ' },
      { cedula: '1040000002', name: 'MARTA DIAZ DIAZ' },
    ],
    waiting: 18,
  },
  plazos: [
    { id: 1, from: '2026-09-01', to: '2026-09-30', open: false, inferred: false },
    { id: 2, from: '2026-10-01', to: '2026-11-30', open: true, inferred: false },
  ],
  days: [
    day('2026-09-17', { typed: 84, affiliates: 84, login: true, alerts: 1 }),
    day('2026-09-19', { typed: 12, affiliates: 12, login: true, integrated: 270, inBase: 270, crossed: 7 }),
    day('2026-10-14', {
      typed: 84,
      affiliates: 81,
      leaders: 3,
      inBase: 3,
      firstAt: '2026-10-14T13:20:00.000Z',
      lastAt: '2026-10-14T18:45:00.000Z',
      approved: 9,
      byCoordinator: [{ cedula: '1040000002', name: 'MARTA DIAZ DIAZ', approved: 9, notIn: 0, returned: 0 }],
      alerts: 2,
      login: true,
    }),
    day('2026-10-15', {
      approved: 19,
      notIn: 2,
      returned: 8,
      login: true,
      byCoordinator: [
        { cedula: '1040000001', name: 'CARLOS RUIZ ORTIZ', approved: 16, notIn: 0, returned: 4 },
        { cedula: '1040000002', name: 'MARTA DIAZ DIAZ', approved: 3, notIn: 2, returned: 4 },
      ],
    }),
    day('2026-10-22', { login: true }),
  ],
  since: '2026-10-10T15:00:00.000Z',
  today: '2026-10-31',
}

describe('qué hace y quién es', () => {
  it('digita y verifica; con planillas', () => {
    expect(digitizerKind(data)).toEqual({ types: true, verifies: true })
    expect(usesSheets(data)).toBe(true)
    expect(scopeLine(data.digitizer)).toBe(
      'Digita afiliados y líderes · Verifica a Carlos Ruiz Ortiz y Marta Diaz Diaz · Entra hasta el 30 nov',
    )
  })

  it('solo verifica, suspendido o sin fecha límite', () => {
    const only = { ...data.digitizer, scope: { verify: true }, verifying: [{ cedula: '1', name: 'CARLOS RUIZ' }], suspended: true }
    expect(scopeLine(only)).toBe('Solo verifica a Carlos Ruiz · Suspendido')
    expect(scopeLine({ ...data.digitizer, accessUntil: null })).toMatch(/Sin fecha límite para entrar$/)
    expect(digitizerKind({ ...data, digitizer: only, days: [] })).toEqual({ types: false, verifies: true })
    // Sin planillas (modo directo): no hay bloque del admin
    expect(usesSheets({ ...data, digitizer: { ...data.digitizer, waiting: 0 }, days: [data.days[2]] })).toBe(false)
  })
})

describe('los números de un plazo', () => {
  it('lo que digitó, lo que quedó en la base, los cruces y lo que verificó', () => {
    const [, sep, oct] = periodList(data)
    const kind = digitizerKind(data)
    expect(digitizerTiles(sep, kind).map((t) => `${t.value} ${t.label}`)).toEqual([
      '2 de 30 días digitó',
      '96 digitados',
      '270 ya en la base',
      '7 cruces (eran de otro líder)',
      '– verificados',
      '0 devolvió para corregir',
    ])
    expect(digitizerTiles(oct, kind).map((t) => t.value)).toEqual(['1 de 31', '84', '3', '0', '38', '8'])
    expect(digitizerLine(oct, kind, 18)).toBe(
      '81 afiliados y 3 líderes · Entró a la app 3 días · 18 esperan que el admin integre · 2 veces consultó cédulas más rápido de lo normal',
    )
  })

  it('quien solo verifica: lo suyo', () => {
    const [, , oct] = periodList(data)
    expect(digitizerTiles(oct, { types: false, verifies: true }).map((t) => `${t.value} ${t.label}`)).toEqual([
      '2 de 31 días verificó',
      '38 verificados',
      '28 aprobados',
      '2 no entran',
      '8 devueltos para corregir',
    ])
  })
})

describe('el calendario y el día', () => {
  it('en «Lo que digitó», el día que solo verificó dice cuánto; el freno se marca', () => {
    const { cells } = monthCells('2026-10', data, 'coordinator', 84, { verifies: true })
    expect(cells.find((c) => c?.day === '2026-10-15')).toMatchObject({ value: '–', sub: 'verificó 29' })
    expect(cells.find((c) => c?.day === '2026-10-14')).toMatchObject({ value: '84', alert: true })
    expect(weekRows('2026-10', data, '2026-10-14').find((r) => r.current)).toMatchObject({
      typed: '84',
      inBase: '3',
      verified: '38',
      returned: '8',
    })
  })

  it('lo que digitó, lo que verificó de cada coordinador y lo que integró el admin', () => {
    const detail = digitizerDayDetail('2026-10-14', data, digitizerKind(data), true)
    expect(detail.title).toBe('Miércoles 14 de octubre')
    expect(detail.blocks.map((b) => b.who)).toEqual(['Laura · lo que digitó', 'Laura · lo que verificó', 'El admin'])
    expect(detail.blocks[0].lines.map((l) => l.text)).toEqual([
      'Digitó 84',
      '81 afiliados · 3 líderes',
      'Consultó cédulas más rápido de lo normal (2 veces)',
    ])
    expect(detail.blocks[0].lines[0]).toMatchObject({ sub: 'de 8:20 a. m. a 1:45 p. m.', list: 'typed', count: 84 })
    expect(detail.blocks[1].lines[0].text).toBe('De Marta Diaz Diaz: 9 aprobados')
    expect(detail.blocks[2].lines[0].text).toBe('No integró planillas de Laura este día')
    expect(digitizerDayDetail('2026-10-15', data, digitizerKind(data), true).blocks[1].lines.map((l) => l.text)).toEqual([
      'De Carlos Ruiz Ortiz: 16 aprobados · 4 devueltos',
      'De Marta Diaz Diaz: 3 aprobados · 2 no entran · 4 devueltos',
    ])
    expect(digitizerDayDetail('2026-09-19', data, digitizerKind(data), true).blocks[2].lines[0]).toMatchObject({
      text: 'Integró sus planillas: 270 en la base',
      sub: '7 cruces',
    })
  })

  it('lo que verificó de otra campaña antes de integrarla: aparte, con «Ver los N», y en la línea de abajo', () => {
    const withCampaign = {
      ...data,
      days: [
        ...data.days,
        day('2026-10-28', {
          approved: 350,
          notIn: 14,
          returned: 8,
          otherCampaign: 330,
          login: true,
          byCoordinator: [
            { cedula: '1040000001', name: 'CARLOS RUIZ ORTIZ', approved: 40, notIn: 2, returned: 0 },
            { cedula: 'campaign:3', name: 'Edil · Localidad Norte', approved: 310, notIn: 12, returned: 8, campaign: true, sourceId: 3 },
          ],
        }),
      ],
    }
    const lines = digitizerDayDetail('2026-10-28', withCampaign, digitizerKind(withCampaign), true).blocks[1].lines
    expect(lines.map((l) => l.text)).toEqual([
      'De Carlos Ruiz Ortiz: 40 aprobados · 2 no entran',
      'De la campaña Edil · Localidad Norte: 310 aprobados · 12 no entran · 8 devueltos',
    ])
    expect(lines[0].list).toBeUndefined()
    expect(lines[1]).toMatchObject({ list: 'campaign:3', count: 330 })
    expect(digitizerLine({ daysLogin: 1, otherCampaign: 330 }, { types: false })).toBe('Entró a la app 1 día · 330 verificados de otra campaña')
  })

  it('entró sin digitar, no entró, y antes de anotarse no se sabe si entró', () => {
    const kind = digitizerKind(data)
    expect(digitizerDayDetail('2026-10-22', data, kind, false).blocks[0].lines[0].text).toBe('Entró a la app, pero no digitó')
    expect(digitizerDayDetail('2026-10-23', data, kind, false).blocks[0].lines[0].text).toBe('No entró a la app')
    expect(digitizerDayDetail('2026-10-02', data, kind, false).blocks[0].lines[0].text).toBe('No digitó')
    // Sin planillas: dos bloques
    expect(digitizerDayDetail('2026-10-14', data, kind, false).blocks).toHaveLength(2)
  })
})
