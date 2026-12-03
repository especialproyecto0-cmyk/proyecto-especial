import { describe, expect, it } from 'vitest'
import {
  blindPedagogos,
  byText,
  chipCounts,
  deadlineText,
  deliveryCaption,
  fieldText,
  filterLeaders,
  handoutsText,
  registeredByText,
  viewCounts,
  groupByCoordinator,
  isOverdue,
  leaderState,
  newMark,
  progressText,
  splitActivities,
  whenText,
} from './activities.js'
import { groupPersonPhotos } from './personPhotos.js'

// 12 dic 2026, 4:35 p. m. en Colombia
const NOW = new Date('2026-12-12T21:35:00Z')

describe('Actividades: fechas y textos', () => {
  it('la fecha límite, en días de Colombia', () => {
    expect(deadlineText(null, NOW)).toBe('sin fecha límite')
    expect(deadlineText('2026-12-20', NOW)).toBe('hasta el 20 dic')
    expect(deadlineText('2026-12-12', NOW)).toBe('hasta el 12 dic')
    expect(deadlineText('2026-12-11', NOW)).toBe('venció el 11 dic')
    expect(isOverdue('2026-12-11', NOW)).toBe(true)
    // A las 11 p. m. del 12 en Colombia ya es 13 en UTC: sigue siendo el 12
    expect(deadlineText('2026-12-12', new Date('2026-12-13T04:00:00Z'))).toBe('hasta el 12 dic')
  })

  it('cuándo se entregó: hoy, ayer o el día', () => {
    expect(whenText('2026-12-12T21:35:00Z', NOW)).toBe('hoy, 4:35 p. m.')
    expect(whenText('2026-12-11T14:05:00Z', NOW)).toBe('ayer, 9:05 a. m.')
    expect(whenText('2026-12-01T17:00:00Z', NOW)).toBe('1 dic, 12:00 p. m.')
    expect(whenText(null, NOW)).toBe('')
  })

  it('quién la entregó y cuánto va', () => {
    expect(byText('ANA RUIZ', 'pedagogo')).toBe('Ana Ruiz (pedagogo de líderes)')
    expect(byText(null, 'coordinator')).toBe('Otra persona (coordinador)')
    expect(progressText(1312, 2487)).toBe('1.312 de 2.487')
    expect(
      deliveryCaption({ activityName: 'Anchetas', byName: 'CARLOS PEREZ', byRole: 'coordinator', at: '2026-12-12T21:35:00Z' }, NOW),
    ).toBe('«Anchetas» · la entregó Carlos Perez (coordinador) · hoy, 4:35 p. m.')
  })

  it('primero las abiertas', () => {
    const { open, closed } = splitActivities([
      { id: 1, open: false },
      { id: 2, open: true },
    ])
    expect(open.map((a) => a.id)).toEqual([2])
    expect(closed.map((a) => a.id)).toEqual([1])
  })
})

describe('Actividades: la lista del celular', () => {
  const rows = [
    { cedula: '1', name: 'LUIS GÓMEZ', neighborhood: 'EL PRADO', coordinatorCedula: 'c1', coordinatorName: 'CARLOS', delivery: null },
    {
      cedula: '2',
      name: 'ROSA MARTÍNEZ',
      neighborhood: 'CENTRO',
      coordinatorCedula: 'c1',
      coordinatorName: 'CARLOS',
      delivery: { byMe: true },
    },
    {
      cedula: '3',
      name: 'JAIME TORRES',
      neighborhood: 'SAN JOSÉ',
      coordinatorCedula: 'c2',
      coordinatorName: 'MARTA',
      delivery: { byMe: false },
    },
    { cedula: '4', name: 'DIANA CASTRO', neighborhood: null, coordinatorCedula: 'c2', coordinatorName: 'MARTA', delivery: null },
  ]

  it('cada líder: falta, la entregó él, otra persona, o quedó en el celular por subir', () => {
    const pending = new Set(['4', '3'])
    expect(rows.map((r) => leaderState(r, pending))).toEqual(['missing', 'mine', 'other', 'pending'])
    expect(chipCounts(rows, pending)).toEqual({ missing: 1, delivered: 3, all: 4 })
  })

  it('Faltan, Entregadas y el buscador (sin tildes, por barrio o cédula)', () => {
    const pending = new Set()
    expect(filterLeaders(rows, { chip: 'missing' }, pending).map((r) => r.cedula)).toEqual(['1', '4'])
    expect(filterLeaders(rows, { chip: 'delivered' }, pending).map((r) => r.cedula)).toEqual(['2', '3'])
    expect(filterLeaders(rows, { chip: 'all', search: 'martinez' }, pending).map((r) => r.cedula)).toEqual(['2'])
    expect(filterLeaders(rows, { chip: 'all', search: 'san jose' }, pending).map((r) => r.cedula)).toEqual(['3'])
    expect(filterLeaders(rows, { chip: 'all', search: '4' }, pending).map((r) => r.cedula)).toEqual(['4'])
  })

  it('el pedagogo los ve por coordinador', () => {
    expect(groupByCoordinator(rows).map((g) => [g.name, g.rows.length])).toEqual([
      ['CARLOS', 2],
      ['MARTA', 2],
    ])
  })

  it('el id del celular sirve para el servidor (8 a 64 letras y números)', () => {
    const a = newMark()
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(newMark()).not.toBe(a)
  })
})

describe('La ficha: las fotos de las entregas', () => {
  it('van en su propio grupo, con la actividad y quién la entregó', () => {
    const groups = groupPersonPhotos([
      {
        key: 'activity-1',
        kind: 'activity',
        url: 'u',
        thumbUrl: 't',
        date: '2026-12-12T21:35:00Z',
        pedagogoName: 'ANA RUIZ',
        byRole: 'pedagogo',
        activityName: 'Anchetas diciembre',
        status: null,
        roundName: null,
      },
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].title).toBe('Actividades (entregas)')
    expect(groups[0].items[0].caption).toContain('«Anchetas diciembre» · la entregó Ana Ruiz (pedagogo de líderes)')
    expect(groups[0].items[0].label).toContain('Anchetas diciembre')
  })
})

describe('Actividades para coordinadores (punto 87)', () => {
  it('en el celular se «registra», no se «entrega»', () => {
    expect(fieldText('coordinators').give).toBe('Registrar')
    expect(fieldText('coordinators').progress).toBe('coordinadores que te tocan ya la tienen')
    expect(fieldText('leaders').give).toBe('Entregar')
    expect(fieldText(undefined).give).toBe('Entregar')
  })

  it('quién se la registró a un coordinador', () => {
    expect(registeredByText('JAIME ROJAS', 'coordinator')).toBe('el coordinador mismo')
    expect(registeredByText('SANDRA MOLINA', 'pedagogo')).toBe('Sandra Molina (pedagogo de líderes)')
    expect(registeredByText('ADMIN CAMPAÑA', 'admin')).toBe('la oficina (Admin Campaña)')
    expect(registeredByText(null, 'admin')).toBe('la oficina')
    expect(byText('ADMIN CAMPAÑA', 'admin')).toBe('Admin Campaña (desde la oficina)')
    expect(deliveryCaption({ activityName: 'Kit', byName: 'SANDRA MOLINA', byRole: 'pedagogo', at: '2026-12-12T15:00:00Z', target: 'coordinators' }, NOW)).toBe(
      '«Kit» · la registró Sandra Molina (pedagogo de líderes) · hoy, 10:00 a. m.',
    )
  })

  it('qué ve cada pedagogo: el conteo y a cuáles prenderles «Actividades»', () => {
    const rows = [
      { userId: 1, view: 'visits' },
      { userId: 2, view: 'visits', suspended: true },
      { userId: 3, view: 'both' },
      { userId: 4, view: 'activities' },
    ]
    expect(viewCounts(rows)).toEqual({ all: 4, visits: 2, both: 1, activities: 1 })
    const { active, blind } = blindPedagogos(rows)
    expect(active).toBe(3)
    expect(blind.map((r) => r.userId)).toEqual([1])
    expect(handoutsText([{ name: 'Kit diciembre', coordinators: 3 }])).toBe('Kit diciembre · 3 coordinadores')
    expect(handoutsText([])).toBe('—')
  })
})
