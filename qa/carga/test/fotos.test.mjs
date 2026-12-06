import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { FOTO_BYTES, MINIATURA_BYTES, fotoLiviana, segmentos } from '../lib/jpeg.js'
import { aAmazon, crearEve, fotoDeAfiliado, fotosDePersonas, parDeFotos, tapar } from '../fotos.mjs'

const base = Buffer.from(FOTOS[0], 'base64')
const env = { CARGA_DESTINO: 'https://eve.example/', CARGA_CAMPANA: '22', QA_CARGA_CLAVE: 'clave-de-prueba' }
const campana = { id: 22, name: 'CARGA PRUEBA' }
const json = (status, cuerpo) => new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status })
const permiso = (key) => ({
  key,
  photo: { url: 'https://s3.example/fotos', fields: { key, 'Content-Type': 'image/jpeg', Policy: 'p' } },
  thumb: { url: 'https://s3.example/fotos', fields: { key: key.replace('c22/', 'c22/miniaturas/'), Policy: 'p' } },
})

// Un EVE y un Amazon de mentira que anotan lo que les piden
function falso({ fallaAmazon = 0, vence = false } = {}) {
  const pedidos = []
  const subidas = []
  let amazonFalla = fallaAmazon
  let entradas = 0
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url)
    if (u.startsWith('https://s3.example')) {
      const form = opts.body
      const file = form.get('file')
      assert.equal([...form.keys()].at(-1), 'file', 'el archivo va al final')
      subidas.push({ key: form.get('key'), bytes: file.size, tipo: file.type })
      if (amazonFalla-- > 0) return new Response(null, { status: 503 })
      return new Response(null, { status: 204 })
    }
    const ruta = u.replace('https://eve.example', '')
    pedidos.push(`${opts.method} ${ruta}`)
    if (ruta === '/auth/login') {
      entradas++
      return json(201, { access_token: `t${entradas}`, user: { campaign: campana } })
    }
    if (vence && opts.headers.authorization === 'Bearer t1') return json(401, { message: 'Tu sesión venció' })
    const m = ruta.match(/^\/affiliates\/(\d+)\/upload-signature$/)
    if (m) return json(200, permiso(`c22/afiliados/${m[1]}.jpg`))
    if (/^\/affiliates\/\d+\/upload-photo$/.test(ruta)) return json(200, { ok: true })
    if (ruta === '/person-photos/bulk/tickets') {
      const { cedulas } = JSON.parse(opts.body)
      return json(201, { tickets: cedulas.map((c) => ({ cedula: c, ...permiso(`c22/personas/${c}-x.jpg`) })) })
    }
    if (ruta === '/person-photos/bulk/save') {
      const { items, replace } = JSON.parse(opts.body)
      assert.equal(replace, false)
      return json(201, { results: items.map((i, k) => ({ cedula: i.cedula, status: k === 0 ? 'had-photo' : 'saved' })) })
    }
    return json(404, { message: 'no' })
  }
  return { fetchImpl, pedidos, subidas, entradas: () => entradas }
}

describe('fotos livianas', () => {
  it('quedan del tamaño pedido y siguen siendo JPEG válidos', () => {
    for (const bytes of [FOTO_BYTES, MINIATURA_BYTES, base.length + 10]) {
      const f = fotoLiviana(base, bytes, 'EVE carga 1')
      assert.ok(Math.abs(f.length - bytes) <= 4, `${f.length} vs ${bytes}`)
      const s = segmentos(f)
      assert.equal(s.at(-1).tipo, 0xda, 'llega a la imagen')
      assert.ok(
        s.some((x) => x.tipo === 0xdb),
        'conserva las tablas de la silueta',
      )
    }
  })
  it('cada par es distinto y cabe en el permiso (3 MB y 300 KB)', () => {
    const a = parDeFotos()
    const b = parDeFotos()
    assert.notDeepEqual(a.foto, b.foto)
    assert.ok(a.foto.length < 3 * 1024 * 1024 && a.miniatura.length < 300 * 1024)
    assert.ok(a.foto.length + a.miniatura.length > 120 * 1024, '~130 KB por persona')
  })
  it('una base que no es JPEG no sirve', () => {
    assert.throws(() => fotoLiviana(Buffer.from('hola'), 1000), /no es un JPEG/)
  })
})

describe('subir como la app', () => {
  it('un afiliado: permiso, foto y miniatura a Amazon y avisar con la llave del permiso', async () => {
    const f = falso()
    const eve = crearEve(env, { fetchImpl: f.fetchImpl })
    const bytes = await fotoDeAfiliado(eve, '3000000001', { fetchImpl: f.fetchImpl })
    assert.deepEqual(f.pedidos, [
      'POST /auth/login',
      'GET /affiliates/3000000001/upload-signature',
      'PATCH /affiliates/3000000001/upload-photo',
    ])
    assert.equal(f.subidas.length, 2)
    assert.equal(f.subidas[0].tipo, 'image/jpeg')
    assert.ok(f.subidas[1].key.includes('/miniaturas/'))
    assert.equal(bytes, f.subidas[0].bytes + f.subidas[1].bytes)
  })
  it('líderes y coordinadores de a 50; la que otro ya puso no cuenta como falla', async () => {
    const f = falso()
    const eve = crearEve(env, { fetchImpl: f.fetchImpl })
    const cedulas = Array.from({ length: 50 }, (_, i) => String(2100000001 + i))
    const r = await fotosDePersonas(eve, cedulas, { fetchImpl: f.fetchImpl })
    assert.deepEqual(r.subidas, 49)
    assert.equal(r.fallas, 0)
    assert.equal(f.subidas.length, 100)
    assert.deepEqual(f.pedidos.slice(1), ['POST /person-photos/bulk/tickets', 'POST /person-photos/bulk/save'])
  })
  it('Amazon ocupado: reintenta y sigue', async () => {
    const f = falso({ fallaAmazon: 2 })
    await aAmazon(permiso('c22/afiliados/1.jpg').photo, Buffer.from([1]), { fetchImpl: f.fetchImpl, esperaMs: 1 })
    assert.equal(f.subidas.length, 3)
  })
  it('si el pase vence, vuelve a entrar y repite', async () => {
    const f = falso({ vence: true })
    const eve = crearEve(env, { fetchImpl: f.fetchImpl, esperaMs: 1 })
    await eve.pedir('GET', '/affiliates/3000000001/upload-signature')
    assert.equal(f.entradas(), 2)
  })
  it('se niega si carga.admin1 no es de la campaña de carga', async () => {
    const fetchImpl = async () => json(201, { access_token: 't', user: { campaign: { id: 1, name: 'Campaña principal' } } })
    await assert.rejects(crearEve(env, { fetchImpl }).entrar(), /No se suben fotos: la cuenta carga.admin1 es de la campaña 1/)
  })
  it('los errores no muestran cédulas', async () => {
    const fetchImpl = async (url) =>
      String(url).endsWith('/auth/login')
        ? json(201, { access_token: 't', user: { campaign: campana } })
        : json(403, { message: 'No 3000000001' })
    const eve = crearEve(env, { fetchImpl })
    await assert.rejects(
      eve.pedir('GET', '/affiliates/3000000001/upload-signature'),
      (e) => !/3000000001/.test(e.message) && /HTTP 403/.test(e.message),
    )
    assert.equal(tapar('c22/afiliados/3000000001.jpg'), 'c22/afiliados/….jpg')
  })
})
