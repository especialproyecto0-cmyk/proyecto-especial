import { describe, it, expect } from 'vitest'
import {
  addPending,
  clearDone,
  dropResult,
  isNetworkError,
  isUnreachable,
  mustBeSignedIn,
  ownerOf,
  pendingFor,
  pendingText,
  readQueue,
  resultsSummary,
  retryResult,
  settle,
  signedInAs,
  syncOutcome,
  writeQueue,
} from './offlineQueue.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  }
}

const EMPTY = { pending: [], results: [] }
const entry = (cedula, parent = 'L1', kind = 'affiliate') => ({
  kind,
  post: '/digitizer/affiliates',
  parentKey: 'leaderCedula',
  parent,
  parentName: 'ANA RUIZ',
  data: { cedula, firstName: 'LUZ', lastName: 'PAZ', leaderCedula: parent },
  name: 'LUZ PAZ',
  cedula,
})
const fail = (status, data = {}) => ({ response: { status, data } })

describe('digitar sin señal: lo guardado en este equipo', () => {
  it('es de la campaña y el usuario, y sobrevive a recargar', () => {
    expect(ownerOf({ username: 'ana', campaign: { id: 7 } })).toBe('7:ana')
    expect(ownerOf({ username: 'ana' })).toBe('ana')
    expect(ownerOf(null)).toBe('')
    const storage = memoryStorage()
    const { state } = addPending(EMPTY, entry('1'))
    expect(writeQueue('7:ana', state, storage)).toBe(true)
    expect(readQueue('7:ana', storage).pending.map((p) => p.cedula)).toEqual(['1'])
    expect(readQueue('8:ana', storage).pending).toEqual([])
    // Ya sin nada, no queda rastro
    writeQueue('7:ana', EMPTY, storage)
    expect(storage.data.size).toBe(0)
  })

  it('la misma cédula en la misma planilla no se repite; en otra sí (allá se resuelve el cruce)', () => {
    let { state } = addPending(EMPTY, entry('1'))
    expect(addPending(state, entry('1')).duplicate.cedula).toBe('1')
    state = addPending(state, entry('1', 'L2')).state
    state = addPending(state, entry('2')).state
    expect(state.pending).toHaveLength(3)
    expect(pendingFor(state.pending, 'affiliate', 'L1').map((p) => p.cedula)).toEqual(['2', '1'])
  })

  it('sin almacenamiento o con algo dañado, no se cae', () => {
    const broken = {
      getItem: () => '{nope',
      setItem: () => {
        throw new Error('lleno')
      },
      removeItem: () => {},
    }
    expect(readQueue('ana', broken)).toEqual(EMPTY)
    expect(writeQueue('ana', { pending: [entry('1')], results: [] }, broken)).toBe(false)
  })

  it('lo subido hace más de 7 días ya no sale; lo que no entró sí', () => {
    const storage = memoryStorage()
    const old = '2026-01-01T00:00:00.000Z'
    const results = [
      { id: 'a', status: 'saved', at: old },
      { id: 'b', status: 'error', at: old },
      { id: 'c', status: 'cross', at: '2026-01-07T00:00:00.000Z' },
    ]
    writeQueue('ana', { pending: [], results }, storage)
    expect(readQueue('ana', storage, new Date('2026-01-09T00:00:00.000Z')).results.map((r) => r.id)).toEqual(['b', 'c'])
  })
})

describe('digitar sin señal: al subir', () => {
  it('sin conexión o con el servidor caído, se queda para después', () => {
    expect(isNetworkError(new Error('Network Error'))).toBe(true)
    expect(syncOutcome(new Error('timeout'))).toEqual({ stop: 'network' })
    expect(syncOutcome(fail(502))).toEqual({ stop: 'network' })
    expect(syncOutcome(fail(503))).toEqual({ stop: 'network' })
    expect(syncOutcome(fail(429))).toEqual({ stop: 'network' })
    expect(syncOutcome(fail(401))).toEqual({ stop: 'session' })
    expect(isUnreachable(fail(504))).toBe(true)
    expect(isUnreachable(fail(400))).toBe(false)
  })

  it('un error del servidor con una persona no tapa a las demás: queda como «no entró»', () => {
    expect(syncOutcome(fail(500, { message: 'Internal server error' }))).toEqual({ status: 'error', message: 'Internal server error' })
  })

  it('ya estaba, cruce (anotado por el servidor) o no entró', () => {
    expect(syncOutcome(fail(409, { message: 'Ya la digitaste en esta planilla', kind: 'same' }))).toEqual({
      status: 'same',
      message: 'Ya la digitaste en esta planilla',
    })
    expect(syncOutcome(fail(409, { message: 'Ya es afiliado de otro líder: ANA', kind: 'cross' })).status).toBe('cross')
    expect(syncOutcome(fail(409, { message: 'Ya es líder de otro coordinador: X' })).status).toBe('same')
    expect(syncOutcome(fail(403, { message: 'Ese líder no está entre los tuyos' }))).toEqual({
      status: 'error',
      message: 'Ese líder no está entre los tuyos',
    })
    expect(syncOutcome(fail(400, { message: ['cédula vacía', 'sin nombre'] })).message).toBe('cédula vacía · sin nombre')
  })

  it('se quita del equipo y queda lo que pasó; las que no entraron se pueden reintentar o descartar', () => {
    let { state } = addPending(EMPTY, entry('1'))
    state = addPending(state, entry('2')).state
    const [first, second] = state.pending
    state = settle(state, first, { status: 'error', message: 'Ese líder no está entre los tuyos' })
    state = settle(state, second, { status: 'saved', message: '' })
    expect(state.pending).toEqual([])
    expect(state.results.map((r) => [r.cedula, r.status])).toEqual([
      ['2', 'saved'],
      ['1', 'error'],
    ])
    expect(state.results[0].entry).toBeUndefined()
    expect(state.results[1].entry).toMatchObject({ post: '/digitizer/affiliates', parent: 'L1', data: entry('1').data })

    const retried = retryResult(state, first.id).state
    expect(retried.pending.map((p) => p.cedula)).toEqual(['1'])
    expect(retried.results.map((r) => r.cedula)).toEqual(['2'])
    expect(dropResult(state, first.id).results.map((r) => r.cedula)).toEqual(['2'])
    expect(clearDone(state).results.map((r) => r.cedula)).toEqual(['1'])
  })

  it('el resumen', () => {
    const results = [{ status: 'saved' }, { status: 'saved' }, { status: 'same' }, { status: 'cross' }, { status: 'error' }]
    expect(resultsSummary(results)).toBe('2 entraron · 1 ya estaba · 1 cruce anotado · 1 no entró')
    expect(pendingText(1)).toBe('1 guardado en este equipo')
    expect(pendingText(1200)).toBe('1.200 guardados en este equipo')
  })
})

describe('digitar sin señal: se sube solo con la cuenta de quien lo guardó', () => {
  const signedIn = (user) => {
    const storage = memoryStorage()
    if (user) storage.setItem('user', JSON.stringify(user))
    return storage
  }
  const ana = { username: 'ana', campaign: { id: 1 } }

  it('sigue adentro la misma persona de la misma campaña', () => {
    expect(signedInAs('1:ana', ownerOf, signedIn(ana))).toBe(true)
    expect(
      signedInAs('ana', (u) => u?.username ?? '', signedIn(ana)),
      'el punto de transporte: solo el usuario',
    ).toBe(true)
  })

  it('salió, entró otra persona o la misma en otra campaña: no', () => {
    expect(signedInAs('1:ana', ownerOf, signedIn(null))).toBe(false)
    expect(signedInAs('1:ana', ownerOf, signedIn({ username: 'luis', campaign: { id: 1 } }))).toBe(false)
    expect(signedInAs('1:ana', ownerOf, signedIn({ username: 'ana', campaign: { id: 2 } }))).toBe(false)
    expect(signedInAs('', ownerOf, signedIn(ana)), 'sin dueño').toBe(false)
  })

  it('a mitad de una subida corta con un error sin respuesta del servidor (cada cola lo deja para después)', () => {
    expect(() => mustBeSignedIn('1:ana', ownerOf, signedIn(ana))).not.toThrow()
    let err
    try {
      mustBeSignedIn('1:ana', ownerOf, signedIn({ username: 'luis', campaign: { id: 1 } }))
    } catch (e) {
      err = e
    }
    expect(err.otherPerson).toBe(true)
    expect(err.response).toBeUndefined()
    expect(isNetworkError(err), 'como sin señal: queda guardado').toBe(true)
  })
})
