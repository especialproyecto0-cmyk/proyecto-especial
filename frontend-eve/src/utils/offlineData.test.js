import { describe, it, expect } from 'vitest'
import {
  forgetDrafts,
  forgetKept,
  getKept,
  keep,
  kept,
  keptKey,
  keptOwner,
  keptSince,
  pendingOnDevice,
  readDraft,
  sessionExpired,
  writeDraft,
} from './offlineData.js'
import { queueKey } from './offlineQueue.js'

function memoryStorage(entries = {}) {
  const data = new Map(Object.entries(entries))
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size
    },
    data,
  }
}
const user = (role, username = 'ana') => JSON.stringify({ username, role, campaign: { id: 1 } })
const offline = () => Promise.reject(new Error('Network Error'))

describe('sin internet: lo que el digitador necesita, guardado en el equipo', () => {
  it('solo para el digitador', () => {
    expect(keptOwner(memoryStorage({ user: user('digitador') }))).toBe('1:ana')
    expect(keptOwner(memoryStorage({ user: user('admin') }))).toBe('')
    expect(keptOwner(memoryStorage())).toBe('')
  })

  it('con internet se guarda; sin señal se usa lo guardado', async () => {
    const storage = memoryStorage()
    expect(await getKept(() => Promise.resolve({ data: [1, 2] }), 'leaders', { owner: '1:ana', storage })).toEqual([1, 2])
    expect(await getKept(offline, 'leaders', { owner: '1:ana', storage })).toEqual([1, 2])
    // Lo que no se guardó, o un error del servidor que no es de señal: el error de siempre
    await expect(getKept(offline, 'groups', { owner: '1:ana', storage })).rejects.toThrow('Network Error')
    await expect(getKept(() => Promise.reject({ response: { status: 403 } }), 'leaders', { owner: '1:ana', storage })).rejects.toEqual({
      response: { status: 403 },
    })
    // Otro rol: no se guarda nada
    await getKept(() => Promise.resolve({ data: 'x' }), 'me', { owner: '', storage })
    expect([...storage.data.keys()]).toEqual(['eve:datos:1:ana:leaders'])
  })

  it('¿listo para abrir sin internet?', () => {
    const storage = memoryStorage()
    keep('1:ana', 'me', {}, storage, new Date('2026-10-28T12:00:00Z'))
    expect(keptSince('1:ana', ['me', 'leaders'], storage)).toBeNull()
    keep('1:ana', 'leaders', [], storage, new Date('2026-10-28T13:00:00Z'))
    expect(keptSince('1:ana', ['me', 'leaders'], storage)).toBe('2026-10-28T12:00:00.000Z')
  })

  it('al salir se borra todo lo guardado; al entrar otro, lo de los demás; lo digitado sin subir se queda', () => {
    const storage = memoryStorage({ [queueKey('1:ana')]: JSON.stringify({ pending: [{ id: 'a' }], results: [] }) })
    keep('1:ana', 'leaders', [1], storage)
    keep('1:luis', 'leaders', [2], storage)
    forgetKept(storage, '1:luis')
    expect(kept('1:ana', 'leaders', storage)).toBeNull()
    expect(kept('1:luis', 'leaders', storage).data).toEqual([2])
    forgetKept(storage)
    expect(kept('1:luis', 'leaders', storage)).toBeNull()
    expect(pendingOnDevice(storage)).toBe(1)
  })

  it('lo de cada persona con datos de otras (Distancia, el punto) se borra igual; lo de antes, sin dueño, también', () => {
    const storage = memoryStorage({
      [keptKey('1:ana', 'distancia')]: '{"chosen":["111"]}',
      [keptKey('2:luis', 'punto-datos')]: '{"leaders":[]}',
      'eve.walk': '{"chosen":["111"]}',
      'eve-punto:luis:datos': '{"leaders":[]}',
      eve_sidebar_collapsed: '1',
    })
    forgetKept(storage, '2:luis')
    expect([...storage.data.keys()].sort()).toEqual([keptKey('2:luis', 'punto-datos'), 'eve_sidebar_collapsed'].sort())
    forgetKept(storage)
    expect([...storage.data.keys()]).toEqual(['eve_sidebar_collapsed'])
  })
})

describe('sin internet: la sesión y el formulario', () => {
  const token = (exp) => `x.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.y`
  it('sesión vencida', () => {
    expect(sessionExpired(token(1000), 999_000)).toBe(false)
    expect(sessionExpired(token(1000), 1_000_000)).toBe(true)
    expect(sessionExpired('basura')).toBe(false)
  })

  it('lo que estaba escribiendo sobrevive a recargar; vacío no se guarda', () => {
    const storage = memoryStorage()
    writeDraft('affiliate:L1', { cedula: '123', firstName: '', addressProblem: true }, storage, '1:dig.a')
    expect(readDraft('affiliate:L1', storage, '1:dig.a')).toEqual({ cedula: '123', firstName: '', addressProblem: true })
    writeDraft('affiliate:L1', { cedula: '', firstName: '', addressProblem: false }, storage, '1:dig.a')
    expect(readDraft('affiliate:L1', storage, '1:dig.a')).toBeNull()
    writeDraft('affiliate:L2', { cedula: '9' }, storage, '1:dig.a')
    forgetDrafts(storage)
    expect(storage.data.size).toBe(0)
  })

  // Hallazgo n.º 111: lo que escribía una cuenta le salía como propio a la siguiente que entraba en esa pestaña
  it('el borrador es de quien lo escribió: otra cuenta no lo ve; la misma, después de volver a entrar, sí', () => {
    const storage = memoryStorage()
    writeDraft('coordinator:G1', { cedula: '123', firstName: 'ANA' }, storage, '1:dig.a')
    expect(readDraft('coordinator:G1', storage, '2:dig.b')).toBeNull()
    expect(readDraft('coordinator:G1', storage, '1:dig.a')).toEqual({ cedula: '123', firstName: 'ANA' })
    // Sin nadie adentro, ni se lee ni se guarda
    expect(readDraft('coordinator:G1', storage, '')).toBeNull()
    writeDraft('coordinator:G2', { cedula: '9' }, storage, '')
    expect([...storage.data.keys()]).toEqual(['eve:borrador:1:dig.a:coordinator:G1'])
  })

  it('al entrar otra cuenta se borran los de las demás (también los de antes, sin dueño); los suyos quedan', () => {
    const storage = memoryStorage()
    writeDraft('coordinator:G1', { cedula: '1' }, storage, '1:dig.a')
    writeDraft('coordinator:G1', { cedula: '2' }, storage, '2:dig.b')
    storage.setItem('eve:borrador:coordinator:G1', JSON.stringify({ cedula: '3' }))
    forgetDrafts(storage, '2:dig.b')
    expect([...storage.data.keys()]).toEqual(['eve:borrador:2:dig.b:coordinator:G1'])
  })
})
