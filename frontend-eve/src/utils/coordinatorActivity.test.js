import { describe, expect, it } from 'vitest'
import {
  addMonths,
  dayDetail,
  defaultDay,
  firstWeekday,
  heatLevel,
  maxOf,
  monthCells,
  monthList,
  monthRows,
  monthStrip,
  periodList,
  plazoChip,
  statTiles,
  verifierText,
  weekRows,
} from './coordinatorActivity.js'

const day = (d, extra = {}) => ({
  day: d,
  typed: 0,
  corrected: 0,
  login: false,
  firstAt: null,
  lastAt: null,
  approved: 0,
  notIn: 0,
  returned: 0,
  integrated: 0,
  verifiers: [],
  admins: [],
  ...extra,
})

// Carlos con tres plazos: enero (armado con lo de antes), marzo y agosto
const data = {
  coordinator: { cedula: '1040000001', name: 'CARLOS RUIZ ORTIZ', groupName: 'Grupo Norte', verifierName: 'PEDRO MORA' },
  verifiers: ['PEDRO MORA', 'ANA GÓMEZ'],
  plazos: [
    { id: 3, from: '2026-08-01', to: '2026-08-31', open: false, inferred: false },
    { id: 1, from: '2026-01-05', to: '2026-01-31', open: false, inferred: true },
    { id: 2, from: '2026-03-01', to: '2026-03-20', open: false, inferred: false },
  ],
  days: [
    day('2026-01-15', {
      typed: 11,
      login: true,
      approved: 5,
      returned: 6,
      verifiers: [{ name: 'ANA GÓMEZ', approved: 5, notIn: 0, returned: 6 }],
    }),
    day('2026-01-16', {
      typed: 21,
      corrected: 6,
      login: true,
      approved: 27,
      verifiers: [{ name: 'ANA GÓMEZ', approved: 27, notIn: 0, returned: 0 }],
    }),
    day('2026-01-17', { integrated: 32, admins: [{ name: 'ADMIN PRUEBA', integrated: 32 }] }),
    day('2026-03-06', {
      typed: 18,
      login: true,
      approved: 13,
      returned: 5,
      verifiers: [{ name: 'ANA GÓMEZ', approved: 13, notIn: 0, returned: 5 }],
    }),
    // Ana siguió revisando ya sin plazo, y el admin integró
    day('2026-03-21', { approved: 28, returned: 3, verifiers: [{ name: 'ANA GÓMEZ', approved: 28, notIn: 0, returned: 3 }] }),
    day('2026-03-25', { integrated: 41, admins: [{ name: 'ADMIN PRUEBA', integrated: 41 }] }),
    day('2026-08-13', { login: true }),
    day('2026-08-20', {
      typed: 21,
      login: true,
      firstAt: '2026-08-20T13:05:00.000Z',
      lastAt: '2026-08-20T16:20:00.000Z',
      approved: 14,
      returned: 7,
      verifiers: [{ name: 'PEDRO MORA', approved: 14, notIn: 0, returned: 7 }],
    }),
    day('2026-09-01', { approved: 28, verifiers: [{ name: 'PEDRO MORA', approved: 28, notIn: 0, returned: 0 }] }),
  ],
  since: '2026-08-10T15:00:00.000Z',
  today: '2026-10-31',
}

describe('los plazos', () => {
  it('cómo se llaman', () => {
    expect(plazoChip({ from: '2026-01-05', to: '2026-01-31', open: false, inferred: true }, '2026-10-31')).toBe('≈ 5 al 31 ene')
    expect(plazoChip({ from: '2026-10-20', to: '2026-11-15', open: true, inferred: false }, '2026-10-31')).toBe(
      '20 oct al 15 nov · abierto',
    )
    expect(plazoChip({ from: '2026-10-01', to: null, open: true, inferred: false }, '2026-10-31')).toBe('Desde el 1 oct · abierto')
    expect(plazoChip({ from: '2025-12-01', to: '2025-12-20', open: false, inferred: false }, '2026-10-31')).toBe('1 al 20 dic 2025')
  })

  it('cada plazo cuenta hasta que empieza el siguiente (lo que se revisó e integró después también)', () => {
    const [all, ene, mar, ago] = periodList(data)
    expect(all).toMatchObject({
      id: 'all',
      chip: 'Toda la campaña',
      plazoDays: 27 + 20 + 31,
      typed: 71,
      approved: 115,
      returned: 21,
      integrated: 73,
      month: '2026-08',
    })
    expect(ene).toMatchObject({
      chip: '≈ 5 al 31 ene',
      plazoDays: 27,
      typed: 32,
      corrected: 6,
      returned: 6,
      integrated: 32,
      daysTyped: 2,
      month: '2026-01',
    })
    expect(mar).toMatchObject({ chip: '1 al 20 mar', plazoDays: 20, approved: 41, returned: 8, integrated: 41, month: '2026-03' })
    // Agosto llega hasta hoy: incluye lo que revisó Pedro el 1 de septiembre
    expect(ago).toMatchObject({ approved: 42, daysTyped: 1, daysLogin: 2, month: '2026-08' })
  })

  it('los seis números', () => {
    const [, ene, mar] = periodList(data)
    expect(statTiles(ene).map((t) => `${t.value} ${t.label}`)).toEqual([
      '2 de 27 días digitó',
      '32 enviados',
      '32 aprobados',
      '0 no entraron',
      '6 devueltos · todos corregidos',
      '32 ya en la base',
    ])
    expect(statTiles(mar)[4].label).toBe('devueltos · 0 corregidos')
  })

  it('quién lo verifica y quién antes', () => {
    expect(verifierText('PEDRO MORA', data.verifiers)).toBe('Lo verifica: Pedro Mora (antes Ana Gómez)')
    expect(verifierText(null, [])).toBe('Sin verificador')
  })
})

describe('los meses', () => {
  it('del primero con plazo o actividad hasta hoy', () => {
    expect(monthList(data)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
    ])
    expect(monthList({ plazos: [], days: [], today: '2026-10-31' })).toEqual(['2026-10'])
    expect(addMonths('2026-12', 1)).toBe('2027-01')
  })

  it('la tira: lo que digitó, «revisión» si solo revisaron, o nada', () => {
    const strip = monthStrip(['2026-01', '2026-02', '2026-09'], data)
    expect(strip.map((m) => [m.short, m.value, m.hasPlazo])).toEqual([
      ['ene', '32', true],
      ['feb', '–', false],
      ['sep', 'revisión', false],
    ])
    expect(strip.every((m) => !m.withYear)).toBe(true)
    expect(strip[0].label).toMatch(/^enero: /)
  })

  it('la tira de meses de más de un año dice el año (el primero y cada enero)', () => {
    const strip = monthStrip(['2026-11', '2026-12', '2027-01', '2027-02', '2027-11'], data)
    expect(strip.map((m) => m.short)).toEqual(['nov 2026', 'dic', 'ene 2027', 'feb', 'nov'])
    expect(strip.map((m) => m.withYear)).toEqual([true, false, true, false, false])
    expect(strip[4].label).toMatch(/^noviembre de 2027: /)
  })

  it('el mes en cuadritos: de lunes a domingo, gris sin plazo, punto si devolvieron', () => {
    expect(firstWeekday('2026-08')).toBe(5) // 1 ago 2026: sábado
    const max = maxOf(data.days, 'coordinator')
    const { cells, empty } = monthCells('2026-08', data, 'coordinator', max)
    expect(empty).toBe(false)
    expect(cells.slice(0, 5)).toEqual([null, null, null, null, null])
    const d20 = cells.find((c) => c?.day === '2026-08-20')
    expect(d20).toMatchObject({ value: '21', level: 5, inPlazo: true, dot: true })
    expect(cells.find((c) => c?.day === '2026-08-13')).toMatchObject({ value: '–', sub: 'entró' })
    // Marzo después del plazo: sin color, con lo que integró el admin
    const mar = monthCells('2026-03', data, 'coordinator', max).cells
    expect(mar.find((c) => c?.day === '2026-03-21')).toMatchObject({ inPlazo: false, value: '', sub: 'revisaron 31' })
    expect(mar.find((c) => c?.day === '2026-03-25')).toMatchObject({ inPlazo: false, level: 0, value: '', sub: 'integró 41' })
    // Lo que revisó el verificador
    expect(monthCells('2026-03', data, 'verifier', maxOf(data.days, 'verifier')).cells.find((c) => c?.day === '2026-03-21').value).toBe(
      '31',
    )
    expect(monthCells('2026-04', data, 'coordinator', max).empty).toBe(true)
    expect(heatLevel(0, 10)).toBe(0)
    expect(heatLevel(1, 100)).toBe(1)
  })

  it('el día que se ve al abrir un mes', () => {
    expect(defaultDay('2026-10', data)).toBe('2026-10-31')
    expect(defaultDay('2026-03', data)).toBe('2026-03-25')
    expect(defaultDay('2026-04', data)).toBe('2026-04-01')
  })
})

describe('el detalle de un día', () => {
  it('lo del coordinador, lo de cada verificador y lo del admin', () => {
    const detail = dayDetail('2026-08-20', data)
    expect(detail.title).toBe('Jueves 20 de agosto')
    expect(detail.blocks.map((b) => b.who)).toEqual(['Carlos · coordinador', 'Pedro Mora · verificador', 'El admin'])
    expect(detail.blocks[0].lines[0]).toMatchObject({ text: 'Digitó 21', sub: 'de 8:05 a. m. a 11:20 a. m.', list: 'typed', count: 21 })
    expect(detail.blocks[1].lines.map((l) => l.text)).toEqual(['14 aprobados', '7 devueltos para corregir'])
    expect(detail.blocks[2].lines[0].text).toBe('No integró nada de Carlos este día')
  })

  it('lo que verificó el admin él mismo sale a su nombre', () => {
    const withAdmin = {
      ...data,
      days: [
        ...data.days,
        {
          day: '2026-08-22',
          typed: 0,
          corrected: 0,
          login: false,
          approved: 3,
          verifiers: [
            { name: 'EL ADMIN', approved: 2, notIn: 0, returned: 0 },
            { name: 'PEDRO MORA', approved: 1, notIn: 0, returned: 0 },
          ],
        },
      ],
    }
    const blocks = dayDetail('2026-08-22', withAdmin).blocks
    expect(blocks[1]).toMatchObject({ who: 'El admin · verificó él mismo', role: 'admin', initials: 'AD' })
    expect(blocks[1].lines[0].text).toBe('2 aprobados')
    expect(blocks[2]).toMatchObject({ who: 'Pedro Mora · verificador', role: 'verifier' })
  })

  it('con ayudantes: cuánto fue de él y cuánto de cada uno', () => {
    const withHelpers = {
      ...data,
      days: [
        ...data.days,
        { day: '2026-08-21', typed: 76, corrected: 0, login: true, helpers: [{ name: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', typed: 24 }, { name: 'AYUDANTE 2 DE CARLOS RUIZ', typed: 12 }] },
      ],
    }
    const lines = dayDetail('2026-08-21', withHelpers).blocks[0].lines
    expect(lines[0]).toMatchObject({ text: 'Digitó 76', list: 'typed' })
    expect(lines[1]).toMatchObject({ key: 'byWho', text: 'Él 40 · María Pérez 24 · Ayudante 2 12', sub: 'Con sus ayudantes' })
  })

  it('sin plazo, entró sin digitar, y antes del calendario no se sabe si entró', () => {
    expect(dayDetail('2026-03-25', data).title).toBe('Miércoles 25 de marzo · sin plazo')
    expect(dayDetail('2026-03-25', data).blocks[0].lines[0].text).toBe('No tenía plazo para digitar')
    expect(dayDetail('2026-03-25', data).blocks.at(-1).lines[0].text).toBe('Integró 41 a la base')
    expect(dayDetail('2026-08-13', data).blocks[0].lines[0].text).toBe('Entró a la app, pero no digitó')
    expect(dayDetail('2026-08-14', data).blocks[0].lines[0].text).toBe('No entró a la app')
    expect(dayDetail('2026-01-20', data).blocks[0].lines[0].text).toBe('No digitó')
  })
})

describe('las tablas', () => {
  it('semana a semana, de lunes a domingo, con el total del mes', () => {
    const rows = weekRows('2026-08', data, '2026-08-20')
    expect(rows.map((r) => r.label)).toEqual([
      '1 al 2 ago',
      '3 al 9 ago',
      '10 al 16 ago',
      '17 al 23 ago',
      '24 al 30 ago',
      '31 ago',
      'Todo agosto',
    ])
    expect(rows.find((r) => r.current)).toMatchObject({
      label: '17 al 23 ago',
      typed: '21',
      approved: '14',
      returned: '7',
      integrated: '–',
    })
  })

  it('mes a mes, solo los que tuvieron algo', () => {
    const rows = monthRows(monthList(data), data, '2026-08')
    expect(rows.map((r) => r.label)).toEqual(['Enero', 'Marzo', 'Agosto', 'Septiembre (sin plazo)', 'Toda la campaña'])
    expect(rows.at(-1)).toMatchObject({ typed: '71', integrated: '73', total: true })
  })
})
