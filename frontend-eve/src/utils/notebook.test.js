import { describe, it, expect } from 'vitest'
import {
  addDays,
  attendanceView,
  dayLabel,
  dropSentMarks,
  exportName,
  exportRows,
  fromLocalInput,
  longDay,
  meetingWhen,
  queueGuest,
  queueMark,
  readCachedMeeting,
  readPending,
  remindChoices,
  remindStatus,
  rolesLine,
  shortDate,
  summaryLine,
  timeLabel,
  toLocalInput,
  withPending,
  writeCachedMeeting,
  writePending,
} from './notebook.js'
import { forgetKept } from './offlineData.js'

// Sábado 8 nov 2026, 10 p. m. en Colombia (ya es domingo en UTC)
const NOW = new Date('2026-11-09T03:00:00Z')

const memory = () => {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    size: () => data.size,
  }
}

describe('Fechas de Colombia', () => {
  it('hoy, mañana, ayer y los demás días', () => {
    expect(dayLabel('2026-11-08', NOW)).toBe('hoy')
    expect(dayLabel('2026-11-09', NOW)).toBe('mañana')
    expect(dayLabel('2026-11-07', NOW)).toBe('ayer')
    expect(dayLabel('2026-11-15', NOW)).toBe('dom 15 nov')
    expect(dayLabel('2027-01-04', NOW)).toBe('lun 4 ene 2027')
    expect(longDay('2026-11-15')).toBe('el domingo 15 de noviembre')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('la hora y el día de una reunión', () => {
    expect(timeLabel('2026-11-08T20:00:00Z')).toBe('3:00 p. m.')
    expect(timeLabel('2026-11-08T17:05:00Z')).toBe('12:05 p. m.')
    expect(timeLabel('2026-11-08T05:30:00Z')).toBe('12:30 a. m.')
    expect(meetingWhen('2026-11-08T20:00:00Z', NOW)).toBe('hoy · 3:00 p. m.')
    expect(shortDate('2026-11-01T15:00:00Z', NOW)).toBe('1 nov')
    expect(shortDate('2026-11-09T02:00:00Z', NOW)).toBe('hoy')
  })

  it('una fecha vacía o mala no rompe la pantalla: sale vacía', () => {
    for (const bad of [undefined, null, '', 'no es fecha']) {
      expect(shortDate(bad, NOW)).toBe('')
      expect(timeLabel(bad)).toBe('')
      expect(meetingWhen(bad, NOW)).toBe('')
    }
    expect(dayLabel('2026-13-40', NOW)).toBe('')
  })

  it('el campo de fecha y hora va en hora de Colombia', () => {
    expect(toLocalInput('2026-11-08T20:00:00Z')).toBe('2026-11-08T15:00')
    expect(fromLocalInput('2026-11-08T15:00')).toBe('2026-11-08T20:00:00.000Z')
    expect(fromLocalInput('')).toBeNull()
  })
})

describe('¿Te lo recuerdo?', () => {
  it('mañana y en una semana, desde hoy en Colombia', () => {
    expect(remindChoices(NOW).map((c) => c.day)).toEqual([null, '2026-11-09', '2026-11-15'])
  })

  it('lo que dice la nota', () => {
    expect(remindStatus({ remindOn: '2026-11-08' }, NOW)).toEqual({ tone: 'due', text: 'Recordar: hoy' })
    expect(remindStatus({ remindOn: '2026-11-03' }, NOW)).toEqual({ tone: 'late', text: 'Atrasado: mar 3 nov' })
    expect(remindStatus({ remindOn: '2026-11-09' }, NOW)).toEqual({ tone: 'later', text: 'Te lo recuerdo mañana' })
    expect(remindStatus({ remindOn: '2026-11-15' }, NOW)).toEqual({ tone: 'later', text: 'Te lo recuerdo el dom 15 nov' })
    expect(remindStatus({ remindOn: '2026-11-08', remindDone: true }, NOW)).toBeNull()
    expect(remindStatus({ remindOn: null }, NOW)).toBeNull()
  })
})

const person = (cedula, name, role, groupCedula, groupName, arrivedAt = null) => ({
  cedula,
  name,
  role,
  groupCedula,
  groupName,
  arrivedAt,
  detail: '',
  phone: null,
  coordinatorName: groupName,
})
const T = '2026-11-08T20:10:00Z'
const LIST = [
  person('2', 'Carlos Ruiz', 'leader', '1', 'Ana Pérez', T),
  person('1', 'Ana Pérez', 'coordinator', '1', 'Ana Pérez', T),
  person('3', 'Beatriz Polo', 'leader', '1', 'Ana Pérez'),
  person('10', 'Sandra Ruiz', 'coordinator', '10', 'Sandra Ruiz', T),
  person('11', 'Héctor Padilla', 'leader', '10', 'Sandra Ruiz'),
  person('20', 'Jorge Escorcia', 'coordinator', null, null, T),
  person('30', 'Luis Gómez', 'affiliate', null, null),
]

describe('Pasar lista', () => {
  it('por grupos: el coordinador de primero y «Otros» al final', () => {
    const view = attendanceView(LIST)
    expect(view.sections.map((s) => s.title)).toEqual([
      'Ana Pérez y sus líderes',
      'Sandra Ruiz y sus líderes',
      'Otros coordinadores y sueltos',
    ])
    expect(view.sections[0].rows.map((r) => r.name)).toEqual(['Ana Pérez', 'Beatriz Polo', 'Carlos Ruiz'])
    expect(view).toMatchObject({ total: 7, here: 4, missing: 3 })
    expect(rolesLine(view.roles)).toBe('Coordinadores 3 de 3 · Líderes 1 de 3 · Afiliados 0 de 1')
  })

  it('los botones por coordinador con su conteo', () => {
    expect(attendanceView(LIST).chips.map((c) => `${c.label} ${c.here}/${c.total}`)).toEqual([
      'Todos 4/7',
      'Ana Pérez 2/3',
      'Sandra Ruiz 1/2',
      'Otros 1/2',
    ])
  })

  it('Faltan en un grupo, y la búsqueda sin tildes', () => {
    const view = attendanceView(LIST, { group: '1', tab: 'missing' })
    expect(view.sections.flatMap((s) => s.rows.map((r) => r.name))).toEqual(['Beatriz Polo'])
    expect(view.tabs).toEqual({ all: 3, missing: 1, here: 2 })
    expect(attendanceView(LIST, { query: 'hector' }).shown).toBe(1)
    expect(attendanceView(LIST, { query: 'xyz' }).shown).toBe(0)
  })

  it('dos coordinadores con las mismas dos primeras palabras: el nombre completo', () => {
    const twins = [
      person('1', 'Ana Pérez', 'coordinator', '1', 'Ana Pérez Gómez'),
      person('2', 'Ana Pérez', 'coordinator', '2', 'Ana Pérez Ruiz'),
      person('3', 'Carlos', 'leader', '3', 'Carlos Ruiz'),
    ]
    expect(attendanceView(twins).chips.map((c) => c.label)).toEqual(['Todos', 'Ana Pérez Gómez', 'Ana Pérez Ruiz', 'Carlos Ruiz'])
  })

  it('una lista de un solo grupo no muestra los botones', () => {
    const view = attendanceView(LIST.filter((a) => a.groupCedula === '1'))
    expect(view.chips).toEqual([])
    expect(view.sections[0].title).toBe('En la lista')
  })

  it('el resumen antes de crear la lista', () => {
    expect(summaryLine({ coordinators: 4, leaders: 22, affiliates: 1, others: 0 })).toBe('4 coordinadores, 22 líderes y 1 afiliado')
    expect(summaryLine({ coordinators: 0, leaders: 1, affiliates: 0, others: 0 })).toBe('1 líder')
    expect(summaryLine({ coordinators: 0, leaders: 0, affiliates: 0, others: 0 })).toBe('')
  })
})

describe('Sin señal', () => {
  it('lo marcado queda en el equipo; la misma persona otra vez deja la última marca', () => {
    const storage = memory()
    let state = readPending('1:visor', storage)
    state = queueMark(state, { meetingId: 5, cedula: '2', here: true, at: '2026-11-08T20:10:00.000Z' })
    state = queueMark(state, { meetingId: 5, cedula: '2', here: false, at: '2026-11-08T20:11:00.000Z' })
    state = queueGuest(state, { meetingId: 5, clientId: 'g1', name: 'María', at: '2026-11-08T20:12:00.000Z' })
    expect(writePending('1:visor', state, storage)).toBe(true)
    expect(readPending('1:visor', storage)).toEqual(state)
    expect(state.marks).toHaveLength(1)
    // Nada guardado: se borra la llave
    expect(writePending('1:visor', { marks: [], guests: [] }, storage)).toBe(true)
    expect(storage.size()).toBe(0)
  })

  it('al subir, sale lo enviado; si se marcó otra vez mientras subía, eso se queda', () => {
    let state = queueMark({ marks: [], guests: [] }, { meetingId: 5, cedula: '2', here: true, at: '2026-11-08T20:10:00.000Z' })
    const sent = [...state.marks]
    state = queueMark(state, { meetingId: 5, cedula: '2', here: false, at: '2026-11-08T20:11:00.000Z' })
    expect(dropSentMarks(state, 5, sent).marks).toHaveLength(1)
    expect(dropSentMarks(queueMark({ marks: [], guests: [] }, sent[0]), 5, sent).marks).toHaveLength(0)
  })

  it('la reunión se ve con lo que falta subir', () => {
    const detail = { meeting: { id: 5 }, attendees: [person('3', 'Beatriz Polo', 'leader', '1', 'Ana Pérez')], guests: [] }
    let state = queueMark({ marks: [], guests: [] }, { meetingId: 5, cedula: '3', here: true, at: '2026-11-08T20:10:00.000Z' })
    state = queueGuest(state, { meetingId: 5, clientId: 'g1', name: 'María', at: '2026-11-08T20:12:00.000Z' })
    const seen = withPending(detail, state)
    expect(seen.attendees[0]).toMatchObject({ arrivedAt: '2026-11-08T20:10:00.000Z', pending: true })
    expect(seen.guests).toEqual([expect.objectContaining({ name: 'María', pending: true })])
    // Una marca más nueva en el servidor gana
    const newer = { ...detail, attendees: [{ ...detail.attendees[0], markedAt: '2026-11-08T21:00:00.000Z' }] }
    expect(withPending(newer, state).attendees[0].pending).toBeUndefined()
  })

  it('la lista guardada en el equipo: las 3 reuniones más recientes', () => {
    const storage = memory()
    for (let id = 1; id <= 4; id++) {
      writeCachedMeeting(
        '1:visor',
        { meeting: { id }, attendees: [], guests: [], photos: [{ url: 'x' }] },
        storage,
        new Date(Date.UTC(2026, 10, id)),
      )
    }
    expect(readCachedMeeting('1:visor', 1, storage)).toBeNull()
    expect(readCachedMeeting('1:visor', 4, storage)).toMatchObject({ meeting: { id: 4 }, photos: [] })
  })

  // Hallazgo n.º 68: lo guardado de las reuniones (con cédulas y celulares) se borra al salir y cuando entra otra persona
  it('las reuniones guardadas se borran al salir y al entrar otra persona; lo que falta subir, no', () => {
    const data = new Map()
    const storage = {
      get length() {
        return data.size
      },
      key: (i) => [...data.keys()][i] ?? null,
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
    }
    const detail = { meeting: { id: 1 }, attendees: [{ cedula: '1000000001', name: 'ANA', phone: '3000000000' }], guests: [], photos: [] }
    const pending = { marks: [{ meetingId: 1, cedula: '1000000001', here: true, at: '2026-11-08T20:00:00.000Z' }], guests: [] }

    writeCachedMeeting('1:visor', detail, storage)
    writePending('1:visor', pending, storage)
    forgetKept(storage) // salir
    expect(readCachedMeeting('1:visor', 1, storage)).toBeNull()
    expect(readPending('1:visor', storage).marks).toHaveLength(1) // se sube cuando vuelva

    writeCachedMeeting('1:visor', detail, storage)
    forgetKept(storage, '2:digitador') // entra otra persona
    expect(readCachedMeeting('1:visor', 1, storage)).toBeNull()

    // Una copia guardada como antes (con la llave que no se borraba) también se borra
    storage.setItem('eve:libreta:reuniones:1:visor', JSON.stringify({ 1: { detail } }))
    forgetKept(storage)
    expect(storage.getItem('eve:libreta:reuniones:1:visor')).toBeNull()
    expect(readPending('1:visor', storage).marks).toHaveLength(1)
  })
})

describe('Excel de la reunión', () => {
  it('una fila por persona, con rol, coordinador, si llegó y a qué hora; y los de fuera de la campaña', () => {
    const rows = exportRows({
      attendees: LIST,
      guests: [{ name: 'María Ríos', phone: '301', note: 'Junta comunal', createdAt: '2026-11-08T20:30:00Z' }],
    })
    expect(rows).toHaveLength(8)
    expect(rows[0]).toEqual({
      Nombre: 'Ana Pérez',
      Cédula: '1',
      Celular: '',
      Rol: 'Coordinador',
      Detalle: '',
      Coordinador: '',
      Grupo: 'Ana Pérez y sus líderes',
      '¿Llegó?': 'Sí',
      Hora: '3:10 p. m.',
    })
    expect(rows[2]).toMatchObject({ Nombre: 'Carlos Ruiz', Coordinador: 'Ana Pérez' })
    expect(rows[7]).toMatchObject({ Nombre: 'María Ríos', Rol: 'No está en la campaña', Detalle: 'Junta comunal', Hora: '3:30 p. m.' })
    expect(exportName({ name: 'Reunión con líderes del sur', startsAt: '2026-11-08T20:00:00Z' })).toBe(
      'Reunion con lideres del sur - 2026-11-08',
    )
  })
})
