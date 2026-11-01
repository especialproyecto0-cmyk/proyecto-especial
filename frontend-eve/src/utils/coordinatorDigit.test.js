import { describe, expect, it } from 'vitest'
import {
  accessCounts,
  attemptText,
  coordinatorNotice,
  digitState,
  digitText,
  filterAccess,
  longDay,
  noVerifierWarning,
  notInExcelRows,
  notInFilename,
  shortDay,
  verifierLoadText,
  verifyingText,
  accountEndsFirst,
  digitBanner,
  digitDeadline,
  mergePresence,
  photosText,
  presenceSummary,
  presenceText,
} from './coordinatorDigit.js'

const now = new Date('2026-11-10T15:00:00Z')
const row = (over) => ({
  cedula: '1',
  name: 'SONALIS PÉREZ',
  groupName: 'Grupo Sur',
  digitEnabled: false,
  digitUntil: null,
  showRejected: false,
  showLeaders: false,
  verifier: null,
  verifierName: null,
  sent: 0,
  toVerify: 0,
  notIn: 0,
  ...over,
})

describe('coordinadores que digitan: el plazo', () => {
  it('apagado, abierto (con o sin fecha) o cerrado', () => {
    expect(digitState(row(), now)).toBe('off')
    expect(digitText(row(), now)).toBe('Apagado')
    expect(digitText(row({ digitEnabled: true }), now)).toBe('Sin fecha límite')
    expect(digitText(row({ digitEnabled: true, digitUntil: '2026-11-15T23:59:59-05:00' }), now)).toBe('Hasta el 15 nov')
    expect(digitState(row({ digitEnabled: true, digitUntil: '2026-11-09T23:59:59-05:00' }), now)).toBe('closed')
    expect(digitText(row({ digitEnabled: true, digitUntil: '2026-11-09T23:59:59-05:00' }), now)).toBe('Se cerró el 9 nov')
    // Con los atajos de Credenciales (8 horas…) también lleva la hora
    expect(digitText(row({ digitEnabled: true, digitUntil: '2026-11-15T18:00:00-05:00' }), now)).toBe('Hasta el 15 nov, 6:00 p. m.')
  })
  it('las fechas, en Colombia', () => {
    // 2 a. m. en UTC todavía es el día anterior en Colombia
    expect(shortDay('2026-11-16T02:00:00Z')).toBe('15 nov')
    expect(longDay('2026-01-01T12:00:00Z')).toBe('1 ene 2026')
  })
})

describe('la pestaña «Coordinadores» del Admin', () => {
  const rows = [
    row({ cedula: '1', name: 'SONALIS PÉREZ', digitEnabled: true, verifier: 'ana', verifierName: 'ANA', sent: 30, toVerify: 5, notIn: 3 }),
    row({ cedula: '2', name: 'JUAN RÍOS', digitEnabled: true, sent: 12, toVerify: 12 }),
    row({ cedula: '3', name: 'LUISA DÍAZ', digitEnabled: true, verifier: 'quitado', verifierName: null }),
    row({ cedula: '4', name: 'PEDRO GIL', notIn: 2, showRejected: true }),
  ]
  it('los filtros y cuántos hay en cada uno', () => {
    expect(accessCounts(rows, now)).toEqual({ all: 4, online: 0, digit: 3, noVerifier: 2, noPhoto: 3, alerts: 0, notInHidden: 1 })
    expect(filterAccess(rows, 'noVerifier', '', now).map((r) => r.cedula)).toEqual(['2', '3'])
    expect(filterAccess(rows, 'all', 'rios', now).map((r) => r.cedula)).toEqual(['2'])
    expect(filterAccess(rows, 'all', '3', now).map((r) => r.cedula)).toEqual(['3'])
  })
  it('«⚠ Con alertas»: solo los que tienen, el que más tiene primero', () => {
    const withAlerts = [
      row({ cedula: '1', alerts: { withAlerts: 3, kinds: {} } }),
      row({ cedula: '2' }),
      row({ cedula: '3', alerts: { withAlerts: 56, kinds: {} } }),
      row({ cedula: '4', alerts: { withAlerts: 0, kinds: {} } }),
      row({ cedula: '5', alerts: { withAlerts: 12, kinds: {} } }),
    ]
    expect(accessCounts(withAlerts, now).alerts).toBe(3)
    expect(filterAccess(withAlerts, 'alerts', '', now).map((r) => r.cedula)).toEqual(['3', '5', '1'])
    // En «Todos» no cambia el orden
    expect(filterAccess(withAlerts, 'all', '', now).map((r) => r.cedula)).toEqual(['1', '2', '3', '4', '5'])
  })
  it('el aviso de los que digitan sin verificador', () => {
    expect(noVerifierWarning(rows, now)).toEqual({
      title: '2 coordinadores digitan sin verificador',
      waiting: 12,
      text: '12 registros están esperando. Los puedes verificar tú, o asignarles un verificador.',
    })
    expect(noVerifierWarning([rows[0]], now)).toBeNull()
  })
  it('la carga de cada verificador y su tarjeta', () => {
    expect(verifierLoadText({ coordinators: 0, toVerify: 0 })).toBe('sin coordinadores')
    expect(verifierLoadText({ coordinators: 2, toVerify: 14 })).toBe('2 coordinadores · 14 por verificar')
    expect(verifyingText({ coordinators: [{ name: 'SONALIS PÉREZ' }, { name: 'JUAN RÍOS' }] })).toBe(
      '2 coordinadores (SONALIS PÉREZ y JUAN RÍOS)',
    )
    expect(verifyingText({ coordinators: [] })).toMatch(/Todavía no tiene coordinadores/)
  })
})

describe('el coordinador al escribir la cédula', () => {
  it('sin nombres de otros líderes ni de quién la digitó', () => {
    expect(coordinatorNotice({ status: 'other' }).title).toBe('Ya está con otro líder')
    expect(coordinatorNotice({ status: 'pending-same', mine: true }).title).toBe('Ya la digitaste para este líder')
    expect(coordinatorNotice({ status: 'new' })).toBeNull()
    expect(coordinatorNotice({ status: 'new', before: { reason: 'Repetido' } }).title).toBe('La vez pasada no entró: Repetido')
    expect(coordinatorNotice({ status: 'new', inBase: true }).title).toBe('Ya está en la base')
  })
})

describe('el verificador y el Excel de «No entraron»', () => {
  it('el 2.º intento', () => {
    expect(attemptText({ attempt: 1, before: [] })).toBeNull()
    expect(attemptText({ attempt: 2, before: [{ reason: 'La cédula no coincide con el nombre', at: '2026-11-03T15:00:00Z' }] })).toBe(
      '2.º intento · antes: La cédula no coincide con el nombre (3 nov)',
    )
  })
  it('las filas y el nombre del archivo', () => {
    const [r] = notInExcelRows([
      {
        coordinatorName: 'SONALIS PÉREZ',
        coordinatorCedula: '1',
        leaderName: 'MARTA',
        leaderCedula: '10',
        cedula: '555',
        name: 'LAURA GONZALEZ',
        reason: 'Repetido',
        verifiedByName: 'ANA',
        registeredAt: '2026-11-02T15:00:00Z',
        decidedAt: '2026-11-03T15:00:00Z',
      },
    ])
    expect(r).toMatchObject({
      COORDINADOR: 'SONALIS PÉREZ',
      CEDULA: '555',
      MOTIVO: 'Repetido',
      DIGITADO: '2 nov 2026',
      DECIDIDO: '3 nov 2026',
    })
    expect(notInFilename('Sonalis Pérez', now)).toBe('No entraron - Sonalis Perez - 2026-11-10.xlsx')
  })
})

describe('en línea, lo de hoy y las fotos (pestaña «Coordinadores»)', () => {
  const at = (minAgo) => new Date(now.getTime() - minAgo * 60_000).toISOString()
  it('debajo del nombre: en línea, cuándo entró y cuándo guardó lo último', () => {
    expect(presenceText(row({ hasAccount: false }), now)).toBeNull()
    expect(presenceText(row({ hasAccount: true }), now)).toEqual({ online: false, text: 'Nunca ha entrado' })
    expect(presenceText(row({ hasAccount: true, lastSeenAt: at(0.5), lastAt: at(2) }), now)).toEqual({
      online: true,
      text: '● En línea · guardó hace 2 min',
    })
    expect(presenceText(row({ hasAccount: true, lastSeenAt: at(190) }), now)).toEqual({ online: false, text: 'Entró hace 3 h' })
  })
  it('lo liviano de cada 30 s se pone sobre la lista', () => {
    const rows = [row({ cedula: '1', today: 9, lastAt: at(600) }), row({ cedula: '2', today: 4 })]
    const merged = mergePresence(rows, { coordinators: [{ cedula: '1', lastSeenAt: at(0.2), today: 12, lastAt: null }] })
    expect(merged[0]).toMatchObject({ lastSeenAt: at(0.2), today: 12, lastAt: at(600) })
    expect(merged[1].today).toBe(0)
    expect(presenceSummary(merged.map((r) => ({ ...r, hasAccount: true })), now)).toEqual({ online: 1, today: 12 })
  })
  it('el filtro «En línea» y el de las fotos que faltan', () => {
    const rows = [
      row({ cedula: '1', hasAccount: true, lastSeenAt: at(0.5), digitEnabled: true, hasPhoto: true, leadersNoPhoto: 0 }),
      row({ cedula: '2', hasAccount: true, lastSeenAt: at(30), digitEnabled: true, hasPhoto: false, leadersNoPhoto: 0 }),
      row({ cedula: '3', digitEnabled: true, hasPhoto: true, leadersNoPhoto: 6 }),
      row({ cedula: '4', hasPhoto: false, leadersNoPhoto: 2 }),
    ]
    expect(filterAccess(rows, 'online', '', now).map((r) => r.cedula)).toEqual(['1'])
    // Solo cuenta a los que digitan (el que no digita no necesita fotos)
    expect(filterAccess(rows, 'noPhoto', '', now).map((r) => r.cedula)).toEqual(['2', '3'])
    expect(photosText(rows[1])).toBe('📷 Le falta su foto')
    expect(photosText(rows[2])).toBe('📷 6 líderes sin foto')
    expect(photosText({ hasPhoto: false, leadersNoPhoto: 1 })).toBe('📷 Le falta su foto · 1 líder sin foto')
    expect(photosText(rows[0])).toBe('')
  })
  it('su cuenta se vence antes que el plazo de digitar', () => {
    expect(accountEndsFirst(row({ accessUntil: '2026-11-12T23:59:00-05:00' }), '2026-11-14T23:59:00-05:00')).toBe(true)
    expect(accountEndsFirst(row({ accessUntil: '2026-11-12T23:59:00-05:00' }), null)).toBe(true)
    expect(accountEndsFirst(row({ accessUntil: '2026-11-20T23:59:00-05:00' }), '2026-11-14T23:59:00-05:00')).toBe(false)
    expect(accountEndsFirst(row(), '2026-11-14T23:59:00-05:00')).toBe(false)
  })
})

describe('el coordinador ve un solo plazo en Digitar', () => {
  it('el que se vence primero, el de digitar o el de su cuenta', () => {
    const digitFirst = { digit: 'open', digitUntil: '2026-11-12T23:59:00-05:00', accessUntil: '2026-11-20T23:59:00-05:00' }
    const accountFirst = { digit: 'open', digitUntil: '2026-11-20T23:59:00-05:00', accessUntil: '2026-11-12T23:59:00-05:00' }
    expect(digitDeadline(digitFirst).toISOString()).toBe(new Date('2026-11-12T23:59:00-05:00').toISOString())
    expect(digitDeadline(accountFirst).toISOString()).toBe(new Date('2026-11-12T23:59:00-05:00').toISOString())
    expect(digitBanner(digitFirst, now).tone).toBe('info')
    expect(digitBanner(digitFirst, now).text).toBe('Puedes digitar hasta el jueves 12/11 a las 11:59 p. m.')
    expect(digitDeadline({ digit: 'open' })).toBeNull()
    expect(digitBanner({ digit: 'open' }, now)).toBeNull()
    // Si digitar está cerrado, solo queda el de la cuenta (y ese no es de digitar)
    expect(digitDeadline({ digit: 'closed', digitUntil: '2026-11-09T23:59:00-05:00' })).toBeNull()
  })
  it('el último día, naranja y con lo que le queda', () => {
    const me = { digit: 'open', digitUntil: '2026-11-10T18:00:00-05:00' }
    expect(digitBanner(me, now)).toEqual({ tone: 'soon', text: 'Te quedan 8 h para digitar (hasta hoy a las 6:00 p. m.)' })
  })
})
