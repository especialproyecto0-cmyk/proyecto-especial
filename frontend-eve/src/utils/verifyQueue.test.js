import { describe, expect, it } from 'vitest'
import {
  verifyGroups,
  alertLabels,
  chipCounts,
  filterRows,
  flaggedCells,
  keepPending,
  leaderProgress,
  nextId,
  progressText,
  readSkipped,
  writeSkipped,
} from './verifyQueue.js'

const row = (id, over = {}) => ({
  id,
  cedula: `10450000${id}`,
  firstName: 'ANA',
  lastName: `PÉREZ ${id}`,
  phone: '3014785236',
  leaderCedula: 'L1',
  coordinatorCedula: 'C1',
  alerts: [],
  ...over,
})
const rows = [row(1), row(2, { alerts: [{ kind: 'phone_repeated', tone: 'bad' }] }), row(3), row(4, { leaderCedula: 'L2' })]
const leaders = [
  { coordinatorCedula: 'C1', coordinatorName: 'CARLOS RUIZ', leaderCedula: 'L1', leaderName: 'LUIS GÓMEZ', total: 10, pending: 3 },
  { coordinatorCedula: 'C1', coordinatorName: 'CARLOS RUIZ', leaderCedula: 'L2', leaderName: 'MARTA DÍAZ', total: 1, pending: 1 },
]

describe('uno por uno', () => {
  it('el siguiente es el primero que no se saltó; con solo saltados, ninguno', () => {
    expect(nextId(rows, new Set())).toBe(1)
    expect(nextId(rows, new Set([1, 2]))).toBe(3)
    expect(nextId(rows, new Set([1, 2, 3, 4]))).toBeNull()
    expect(nextId([], new Set())).toBeNull()
  })

  it('en qué va del líder: «Vas en 8 de 10 · 1 saltado · 1 con alerta»', () => {
    const p = leaderProgress(leaders, rows, rows[0], new Set([3]))
    expect(p).toMatchObject({ leaderName: 'LUIS GÓMEZ', position: 8, total: 10, percent: 70, skipped: 1, withAlerts: 1 })
    expect(progressText(p)).toBe('Vas en 8 de 10 · 1 saltado · 1 con alerta')
    expect(progressText(leaderProgress(leaders, rows, rows[3], new Set()))).toBe('Vas en 1 de 1')
  })

  it('los saltados se guardan en este equipo, y salen los que ya se decidieron', () => {
    const store = new Map()
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
    writeSkipped(new Set([2, 9]), storage)
    expect([...readSkipped(storage)]).toEqual([2, 9])
    expect([...keepPending(readSkipped(storage), rows)]).toEqual([2])
    expect(readSkipped({ getItem: () => 'no es json' }).size).toBe(0)
  })
})

describe('la tabla', () => {
  it('filtros: por verificar, con alerta, saltados, un líder y lo buscado', () => {
    const skipped = new Set([3])
    expect(chipCounts(rows, skipped)).toEqual({ all: 4, alerts: 1, skipped: 1 })
    expect(filterRows(rows, { chip: 'alerts' }).map((r) => r.id)).toEqual([2])
    expect(filterRows(rows, { chip: 'skipped', skipped }).map((r) => r.id)).toEqual([3])
    expect(filterRows(rows, { leader: 'C1|L2' }).map((r) => r.id)).toEqual([4])
    expect(filterRows(rows, { query: 'perez 2' }).map((r) => r.id)).toEqual([2])
    expect(filterRows(rows, { query: '104500003' }).map((r) => r.id)).toEqual([3])
    expect(filterRows(rows, { query: '301 478' }).map((r) => r.id)).toEqual([1, 2, 3, 4])
  })

  it('lo repetido va resaltado según sus alertas', () => {
    expect(flaggedCells(rows[1])).toEqual({ phone: true, address: false, cedula: false })
    expect(flaggedCells(row(5, { alerts: [{ kind: 'address_incomplete' }, { kind: 'cedula_sequence' }] }))).toEqual({
      phone: false,
      address: true,
      cedula: true,
    })
    expect(alertLabels(row(6, { alerts: [{ kind: 'phone_own' }, { kind: 'phone_own' }, { kind: 'phone_fake' }] }))).toEqual([
      'celular del líder o del coordinador',
      'celular inventado',
    ])
  })
})

describe('verificar: el admin ve lo de todos', () => {
  const carlos = { cedula: '1', name: 'CARLOS RUIZ', toVerify: 8, verifierName: 'LAURA TORRES' }
  const jorge = { cedula: '2', name: 'JORGE SILVA', toVerify: 34, verifierName: null }
  it('primero los que solo él puede verificar', () => {
    expect(verifyGroups([carlos, jorge], true)).toEqual([
      ['Solo tú · sin verificador', [jorge]],
      ['Con verificador · puedes ayudar', [carlos]],
    ])
    expect(verifyGroups([carlos], true)).toEqual([['Con verificador · puedes ayudar', [carlos]]])
  })
  it('el verificador ve sus coordinadores sin títulos', () => {
    expect(verifyGroups([carlos, jorge], false)).toEqual([['', [carlos, jorge]]])
  })
})
