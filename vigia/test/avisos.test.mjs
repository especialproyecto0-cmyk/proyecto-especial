import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { crearAvisos } from '../src/avisos.mjs'

describe('avisos con ntfy', () => {
  it('manda JSON al tema, con prioridad según el nivel y la llave solo en el encabezado', async () => {
    const llamadas = []
    const enviar = crearAvisos({
      url: 'https://ntfy.example/',
      tema: 'tema-largo-al-azar',
      token: 'llave',
      fetchImpl: async (url, opts) => {
        llamadas.push({ url, opts })
        return { ok: true, status: 200 }
      },
    })
    assert.equal(await enviar({ titulo: '🚨 Crítico: Disco', mensaje: 'Al 90 %.', nivel: 'critico', tipo: 'nuevo' }), true)
    const [{ url, opts }] = llamadas
    assert.equal(url, 'https://ntfy.example')
    assert.equal(opts.headers.authorization, 'Bearer llave')
    const body = JSON.parse(opts.body)
    assert.deepEqual(body, {
      topic: 'tema-largo-al-azar',
      title: '🚨 Crítico: Disco',
      message: 'Al 90 %.',
      priority: 5,
      tags: ['rotating_light'],
    })
    assert.ok(!opts.body.includes('llave'))
  })

  it('el resumen va con prioridad baja; sin tema solo se escribe en el registro', async () => {
    let body
    const enviar = crearAvisos({
      tema: 't',
      fetchImpl: async (_u, o) => {
        body = JSON.parse(o.body)
        return { ok: true }
      },
    })
    await enviar({ titulo: 'Resumen', mensaje: 'Todo bien', nivel: 'bien', tipo: 'resumen' })
    assert.equal(body.priority, 2)
    const escrito = []
    const soloLog = crearAvisos({ log: { log: (m) => escrito.push(m), error: () => {} } })
    assert.equal(await soloLog({ titulo: 'T', mensaje: 'M', nivel: 'aviso' }), true)
    assert.deepEqual(escrito, ['[aviso] T — M'])
  })

  it('si ntfy falla, lo dice sin romper el vigía', async () => {
    const errores = []
    const enviar = crearAvisos({
      tema: 't',
      log: { log: () => {}, error: (m) => errores.push(m) },
      fetchImpl: async () => {
        throw Object.assign(new Error('x'), { name: 'TimeoutError' })
      },
    })
    assert.equal(await enviar({ titulo: 'T', mensaje: 'M', nivel: 'aviso' }), false)
    assert.match(errores[0], /no se pudo mandar \(TimeoutError\)/)
  })
})
