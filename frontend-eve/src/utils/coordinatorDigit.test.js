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
    expect(accessCounts(rows, now)).toEqual({ all: 4, digit: 3, noVerifier: 2, notInHidden: 1 })
    expect(filterAccess(rows, 'noVerifier', '', now).map((r) => r.cedula)).toEqual(['2', '3'])
    expect(filterAccess(rows, 'all', 'rios', now).map((r) => r.cedula)).toEqual(['2'])
    expect(filterAccess(rows, 'all', '3', now).map((r) => r.cedula)).toEqual(['3'])
  })
  it('el aviso de los que digitan sin verificador', () => {
    expect(noVerifierWarning(rows, now)).toEqual({
      title: '2 coordinadores digitan sin verificador',
      text: '12 registros están esperando: nadie los puede verificar hasta que les asignes uno.',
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
