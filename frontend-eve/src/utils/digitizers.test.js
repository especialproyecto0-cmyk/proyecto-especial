import { describe, it, expect } from 'vitest'
import {
  scopeList,
  quotaText,
  teamStatus,
  credentialsText,
  initials,
  groupByCoordinator,
  matchesPerson,
  checkNotice,
  whenText,
  alertText,
  coordinatorSummaries,
  shareText,
  coordinatorMeta,
  recentCoordinators,
  leaderLine,
  isStarted,
  lastWorked,
  correctionPayload,
  cardKey,
  repeatStreak,
  streakNotice,
} from './digitizers.js'

describe('digitadores — textos', () => {
  it('qué puede digitar', () => {
    expect(scopeList({ affiliates: true, leaders: true, coordinators: false })).toEqual(['Afiliados', 'Líderes'])
    expect(scopeList(null)).toEqual([])
  })
  it('el cupo', () => {
    expect(quotaText(3, 2)).toBe('3 permitidos · 2 creados · te queda 1')
    expect(quotaText(1, 1)).toBe('1 permitido · 1 creado · no te quedan')
    expect(quotaText(5, 0)).toBe('5 permitidos · 0 creados · te quedan 5')
  })
  it('las credenciales para copiar', () => {
    expect(credentialsText({ name: 'Ana Rojas', username: 'ana.digitador', password: 'Kx7mpa42' })).toBe(
      'EVE · Ana Rojas\nUsuario: ana.digitador\nContraseña: Kx7mpa42',
    )
    // Campaña discreta: sin EVE, con la dirección neutra si ya hay una
    expect(credentialsText({ name: 'Ana Rojas', username: 'u', password: 'p' }, { discreet: true, address: 'https://registro.com' })).toBe(
      'Ana Rojas\nEntra a https://registro.com\nUsuario: u\nContraseña: p',
    )
    expect(credentialsText({ name: 'Ana Rojas', username: 'u', password: 'p' }, { discreet: true })).toBe('Ana Rojas\nUsuario: u\nContraseña: p')
    expect(initials('ANA MARÍA ROJAS')).toBe('AM')
  })
})

describe('digitadores — la tarjeta de Manual', () => {
  it('pedir, esperando, no aprobado, equipo', () => {
    expect(teamStatus({ quota: 0, used: 0, request: null })).toEqual({ kind: 'ask' })
    expect(teamStatus({ quota: 0, used: 0, request: { status: 'pending', count: 3 } })).toEqual({ kind: 'pending', count: 3 })
    expect(teamStatus({ quota: 0, used: 0, request: { status: 'rejected', decisionNote: 'Carga el Excel' } })).toEqual({
      kind: 'rejected',
      note: 'Carga el Excel',
    })
    expect(teamStatus({ quota: 3, used: 1, request: { status: 'approved' } })).toMatchObject({ kind: 'team', left: 2 })
    // Con equipo, pedir más y que esté esperando: se ve que espera
    expect(teamStatus({ quota: 3, used: 3, request: { status: 'pending', count: 2 } })).toEqual({ kind: 'pending', count: 2 })
  })
})

describe('digitadores — la pantalla del digitador', () => {
  const leaders = [
    { cedula: '1', name: 'MARÍA GÓMEZ', coordinatorCedula: 'c1', coordinatorName: 'JUAN PÉREZ' },
    { cedula: '2', name: 'CARLOS RUEDA', coordinatorCedula: 'c1', coordinatorName: 'JUAN PÉREZ' },
    { cedula: '3', name: 'LUZ ARIAS', coordinatorCedula: 'c2', coordinatorName: 'ROSA PAZ' },
  ]
  it('agrupa sus líderes por coordinador', () => {
    expect(groupByCoordinator(leaders).map((g) => [g.coordinatorName, g.leaders.length])).toEqual([
      ['JUAN PÉREZ', 2],
      ['ROSA PAZ', 1],
    ])
  })
  it('busca sin tildes o por cédula', () => {
    expect(leaders.filter((l) => matchesPerson(l, 'maria')).map((l) => l.cedula)).toEqual(['1'])
    expect(leaders.filter((l) => matchesPerson(l, '3')).map((l) => l.cedula)).toEqual(['3'])
    expect(leaders.filter((l) => matchesPerson(l, '')).length).toBe(3)
  })
  it('qué dice al escribir la cédula: nada si es nueva', () => {
    expect(checkNotice({ status: 'new' })).toBeNull()
    // Ya está en la base con otro rol: se avisa antes de escribir que sus datos no cambian
    expect(checkNotice({ status: 'new', existingAs: 'coordinador' })).toMatchObject({
      tone: 'warn',
      title: 'Ya está en la base como coordinador',
    })
    expect(checkNotice({ status: 'new', existingAs: 'líder y afiliado' }, 'coordinator').text).toContain('Sus nombres y datos no cambian')
    expect(checkNotice({ status: 'same', mine: true })).toMatchObject({ tone: 'warn', title: 'Ya está en esta planilla', mine: true })
    expect(checkNotice({ status: 'same', mine: false, by: 'ANA ROJAS' }).text).toBe('La digitó ANA ROJAS.')
    expect(checkNotice({ status: 'other', parentName: 'LUZ ARIAS' })).toMatchObject({
      tone: 'bad',
      title: 'Ya es afiliada de otro líder: LUZ ARIAS',
    })
    expect(checkNotice({ status: 'other', parentName: 'ROSA PAZ' }, 'leader').title).toBe('Ya es líder de otro coordinador: ROSA PAZ')
    expect(checkNotice({ status: 'invalid', message: 'Cédula inválida' })).toMatchObject({ tone: 'bad', title: 'Cédula inválida' })
  })
  it('afiliada de otro líder: no se repite, pero se puede anotar como cruce', () => {
    const other = checkNotice({ status: 'other', parentName: 'LUZ ARIAS' })
    expect(other.cross).toBe(true)
    expect(other.text).toContain('anótala como cruce')
    expect(checkNotice({ status: 'pending-other', mine: false, by: 'ANA RUIZ', parentName: 'LUZ ARIAS' }).cross).toBe(true)
    // Un líder de otro coordinador, o repetida en la misma planilla, no es un cruce
    expect(checkNotice({ status: 'other', parentName: 'ROSA PAZ' }, 'leader').cross).toBeUndefined()
    expect(checkNotice({ status: 'same', mine: true }).cross).toBeUndefined()
    expect(checkNotice({ status: 'pending-same', mine: false, by: 'ANA RUIZ' }).cross).toBeUndefined()
  })
  it('modo planilla: en otra planilla pendiente, o ya en la base', () => {
    expect(checkNotice({ status: 'pending-same', mine: false, by: 'ANA RUIZ' })).toMatchObject({
      tone: 'bad',
      title: 'Ana Ruiz ya la digitó en su planilla de este líder',
    })
    expect(checkNotice({ status: 'pending-same', mine: true })).toMatchObject({ tone: 'warn', mine: true })
    expect(checkNotice({ status: 'pending-other', mine: false, by: 'ANA RUIZ', parentName: 'LUZ ARIAS' }).title).toBe(
      'Ya la digitó Ana Ruiz para otro líder: LUZ ARIAS',
    )
    expect(checkNotice({ status: 'same', mine: true }, 'affiliate', 'sheets')).toEqual({
      tone: 'warn',
      title: 'Ya está en la base con este líder',
      text: 'No hace falta digitarla otra vez.',
    })
  })
  it('varias seguidas que ya digitó otro: les tocó la misma planilla', () => {
    const dup = { status: 'pending-same', mine: false, by: 'ANA RUIZ' }
    let s = repeatStreak(null, '1', dup)
    s = repeatStreak(s, '2', dup)
    expect(streakNotice(s)).toBeNull()
    expect(repeatStreak(s, '2', dup)).toBe(s) // la misma cédula otra vez no cuenta
    s = repeatStreak(s, '3', { status: 'same', mine: false, by: 'ANA RUIZ' })
    expect(streakNotice(s)).toEqual({
      title: 'Parece que Ana Ruiz ya está digitando esta misma planilla',
      text: 'Las últimas 3 cédulas ya las había digitado. Confirma con el admin antes de seguir.',
    })
    expect(repeatStreak(s, '4', { status: 'new' }).count).toBe(0)
    expect(repeatStreak(s, '4', { ...dup, by: 'LUIS PAZ' }).count).toBe(1)
    expect(repeatStreak(s, '4', { ...dup, mine: true }).count).toBe(0)
  })
  it('cuándo', () => {
    const now = new Date(2026, 9, 16, 15, 0)
    expect(whenText(new Date(2026, 9, 16, 9, 41), now)).toMatch(/^hoy 9:41/)
    expect(whenText(new Date(2026, 9, 15, 9, 0), now)).toBe('ayer')
    expect(whenText(new Date(2026, 9, 13, 9, 0), now)).toBe('hace 3 días')
    expect(whenText(null, now)).toBe('')
  })
})

describe('digitadores — lista de líderes y corregir', () => {
  it('por coordinador: cuántos le tocan, si completo o algunos, y en cuántos empezó', () => {
    const leaders = [
      { cedula: '1', coordinatorCedula: 'c1', coordinatorName: 'JUAN', loose: false, coordinatorLeaders: 2, mine: 4 },
      { cedula: '2', coordinatorCedula: 'c1', coordinatorName: 'JUAN', loose: false, coordinatorLeaders: 2, mine: 0 },
      { cedula: '3', coordinatorCedula: 'c2', coordinatorName: 'ROSA', loose: true, coordinatorLeaders: 18, mine: 0 },
    ]
    const [juan, rosa] = coordinatorSummaries(leaders)
    expect(juan).toEqual({ coordinatorCedula: 'c1', coordinatorName: 'JUAN', count: 2, whole: true, total: 2, started: 1 })
    expect(shareText(juan)).toBe('todos sus líderes')
    expect(shareText(rosa)).toBe('1 de sus 18 líderes')
    // Si le asignaron uno a uno todos los del coordinador, también son todos
    expect(shareText({ whole: false, count: 3, total: 3 })).toBe('todos sus líderes')
  })

  it('cuántos afiliados, cuántos lleva y cuándo, o que no hay nada', () => {
    const now = new Date(2026, 9, 16, 12, 0)
    expect(leaderLine({ mine: 5, affiliates: 9, lastAt: new Date(2026, 9, 15, 10, 0) }, now)).toBe('9 afiliados · tú: 5 · ayer')
    expect(leaderLine({ mine: 0, affiliates: 1, lastAt: null }, now)).toBe('1 afiliado')
    expect(leaderLine({ mine: 0, affiliates: 0, lastAt: null }, now)).toBe('sin afiliados aún')
    expect(isStarted({ mine: 2 })).toBe(true)
    expect(isStarted({ mine: 0 })).toBe(false)
  })

  it('al lado del coordinador: cuántos y en cuántos empezó', () => {
    expect(coordinatorMeta({ whole: true, count: 11, total: 11, started: 2 })).toBe('11 líderes · empezaste 2')
    expect(coordinatorMeta({ whole: true, count: 1, total: 1, started: 0 })).toBe('1 líder · empezaste 0')
    expect(coordinatorMeta({ whole: false, count: 10, total: 18, started: 4 })).toBe('10 de sus 18 líderes · empezaste 4')
  })

  it('donde trabajó hace poco: los coordinadores del más reciente al más viejo', () => {
    const leaders = [
      { coordinatorCedula: 'c1', lastAt: '2026-10-10T10:00:00Z' },
      { coordinatorCedula: 'c2', lastAt: '2026-10-16T09:00:00Z' },
      { coordinatorCedula: 'c1', lastAt: '2026-10-12T10:00:00Z' },
      { coordinatorCedula: 'c3', lastAt: null },
      { coordinatorCedula: 'c4', lastAt: '2026-10-01T10:00:00Z' },
      { coordinatorCedula: 'c5', lastAt: '2026-09-01T10:00:00Z' },
    ]
    expect(recentCoordinators(leaders)).toEqual(['c2', 'c1', 'c4'])
    expect(recentCoordinators([{ coordinatorCedula: 'c3', lastAt: null }])).toEqual([])
  })

  it('seguir donde quedó: el último donde digitó', () => {
    const leaders = [
      { cedula: '1', lastAt: '2026-10-15T10:00:00Z' },
      { cedula: '2', lastAt: null },
      { cedula: '3', lastAt: '2026-10-16T09:00:00Z' },
    ]
    expect(lastWorked(leaders).cedula).toBe('3')
    expect(lastWorked([{ cedula: '2', lastAt: null }])).toBeNull()
  })

  it('al corregir manda lo que se ve, vacío incluido, sin la cédula', () => {
    const data = { cedula: '9', firstName: 'ANA', lastName: 'RUA', phone: '', address: 'CALLE 1 #2-3', addressProblem: null }
    const out = correctionPayload(data, ['phone2', 'email', 'sex', 'birthDate'])
    expect(out).toEqual({ firstName: 'ANA', lastName: 'RUA', phone: '', address: 'CALLE 1 #2-3', neighborhood: '', municipality: '' })
  })
})

describe('digitadores — la × de la tarjeta de Manual', () => {
  it('la clave cambia solo cuando hay noticias', () => {
    const ask = { quota: 0, used: 0, request: null }
    const pending = { quota: 0, used: 0, request: { id: 7, status: 'pending', count: 2 } }
    const approved = { quota: 2, used: 0, request: { id: 7, status: 'approved' } }
    const oneCreated = { ...approved, used: 1 }
    const rejected = { quota: 0, used: 0, request: { id: 8, status: 'rejected' } }
    expect(cardKey(ask)).toBe('ask')
    expect(cardKey(pending)).toBe('pending:7')
    expect(cardKey(approved)).toBe('team:2:7:approved')
    expect(cardKey(oneCreated)).toBe(cardKey(approved)) // crear a alguien no es noticia
    expect(cardKey({ ...approved, quota: 3 })).not.toBe(cardKey(approved)) // otro cupo sí
    expect(cardKey(rejected)).toBe('rejected:8')
    expect(cardKey(null)).toBeNull()
  })
})

describe('digitadores — apagado por el Super Admin', () => {
  it('sin invitación ni «solicitar de nuevo», pero su equipo sigue', () => {
    expect(teamStatus({ quota: 0, used: 0, request: null, requestsEnabled: false })).toBeNull()
    expect(teamStatus({ quota: 0, used: 0, request: { id: 3, status: 'rejected' }, requestsEnabled: false })).toBeNull()
    expect(teamStatus({ quota: 2, used: 1, request: null, requestsEnabled: false }).kind).toBe('team')
    expect(cardKey({ quota: 0, used: 0, request: null, requestsEnabled: false })).toBeNull()
  })
})

describe('el freno a las consultas, en la tarjeta del digitador', () => {
  const now = new Date(2026, 9, 28, 16, 30)
  it('cuántas veces esta semana y la última', () => {
    expect(alertText({ count: 0 }, now)).toBe('')
    expect(alertText(null, now)).toBe('')
    expect(alertText({ count: 1, lastAt: new Date(2026, 9, 28, 16, 10) }, now)).toMatch(/^1 vez esta semana · la última hoy 4:10/)
    expect(alertText({ count: 3, lastAt: new Date(2026, 9, 27, 9, 0) }, now)).toBe('3 veces esta semana · la última ayer')
  })
})
