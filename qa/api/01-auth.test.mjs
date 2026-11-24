import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { API_URL, CONFIGURED_ROLES, credentialFor } from '../lib/env.mjs'
import { get, getOk, login, session } from '../lib/api.mjs'

// [ent-login] Entrar: cada rol entra con su usuario; con datos malos, no.

describe('Entrada (sesión)', () => {
  for (const role of CONFIGURED_ROLES) {
    it(`[ent-login] ${role}: entra y recibe su rol`, async () => {
      const s = await session(role)
      assert.ok(s.token, 'sin token')
      assert.equal(s.user.role, role)
    })
  }

  it('[ent-login] contraseña equivocada: no entra y no dice si el usuario existe', async () => {
    const cred = credentialFor('admin')
    const wrong = await login(cred.username, cred.password + 'x')
    const unknown = await login('qa-usuario-que-no-existe', 'x')
    assert.equal(wrong.status, 401)
    assert.equal(unknown.status, 401)
    assert.equal(wrong.body?.message, unknown.body?.message, 'el mensaje delata si el usuario existe')
  })

  it('[ent-login] sin datos o con datos raros: no entra ni se cae el servidor', async () => {
    for (const body of [
      {},
      { username: '', password: '' },
      { username: { $ne: 1 }, password: 'x' },
      { username: "' OR 1=1 --", password: 'x' },
    ]) {
      const r = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null)
      assert.ok(r, 'el servidor no respondió')
      assert.ok([400, 401].includes(r.status), `con ${JSON.stringify(body)} respondió ${r.status}`)
    }
  })

  it('[sup-2fa] Super Admin: la contraseña sola no deja entrar; el pase corto no sirve de sesión', { skip: !credentialFor('superadmin') }, async () => {
    const cred = credentialFor('superadmin')
    const r = await login(cred.username, cred.password)
    assert.equal(r.status, 201)
    assert.equal(r.body.access_token, undefined, 'con la contraseña sola ya recibió el pase')
    assert.ok(['code', 'setup'].includes(r.body.twoFactor))
    assert.equal((await get('/platform/campaigns', { token: r.body.ticket })).status, 401)
    // El código, sin el pase corto, no deja entrar
    const noTicket = await fetch(`${API_URL}/auth/login/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: 'no.es.un.pase', code: '123456' }),
    })
    assert.equal(noTicket.status, 401)
  })

  it('[ent-salir] sin sesión, o con una sesión falsa, no se ve nada', async () => {
    for (const path of ['/lookup/summary', '/affiliates/report-data', '/users', '/platform/campaigns']) {
      assert.equal((await get(path)).status, 401, `${path} sin sesión`)
      assert.equal((await get(path, { token: 'no.es.un.token' })).status, 401, `${path} con token falso`)
    }
    // Un token bien formado pero firmado con otra clave
    const forged =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsInVzZXJuYW1lIjoiYWRtaW4iLCJyb2xlIjoiYWRtaW4iLCJjaWQiOjF9.Zm9yZ2VkLXNpZ25hdHVyZS1xYQ'
    assert.equal((await get('/lookup/summary', { token: forged })).status, 401)
  })

  // Hallazgo n.º 13: el servidor publicaba la carpeta uploads/ sin pedir sesión, y ahí
  // queda el censo que sube el Super Admin (cédula y dónde vota de todo el censo).
  it('[ent-salir] los archivos del censo no se bajan desde afuera, ni con sesión', async () => {
    const admin = await session('admin')
    for (const path of ['/uploads/census/censo.dbf', '/uploads/census/divipol.dbf', '/uploads/']) {
      for (const token of [undefined, admin.token]) {
        const r = await fetch(`${API_URL}${path}`, token ? { headers: { authorization: `Bearer ${token}` } } : {})
        assert.equal(r.status, 404, `${path} ${token ? 'con' : 'sin'} sesión respondió ${r.status}`)
        await r.arrayBuffer()
      }
    }
  })

  // Hallazgo n.º 19: lo que se sube tiene tope y no pasa entero por la memoria del servidor. Más del tope:
  // 413 con el aviso en español, sin llegar a la ruta (no se guarda ni se revisa nada).
  it('[car-pesado] un archivo de más del tope: 413 con el aviso en español', async () => {
    const admin = await session('admin')
    const form = new FormData()
    form.append('file', new Blob([Buffer.alloc(11 * 1024 * 1024, 0x41)]), 'pesado.xlsx')
    const r = await fetch(`${API_URL}/digitizers/0000000000/excel/check`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin.token}` },
      body: form,
    })
    assert.equal(r.status, 413)
    assert.equal((await r.json()).message, 'El archivo pesa más de 10 MB. Pártelo en varios y súbelos por separado.')
  })
})

// [cre-lista] Las listas de usuarios nunca llevan la contraseña cifrada ni la
// versión de sesión (son solo del servidor). Antes Credenciales y las listas de
// pedagogos las traían, y estas últimas las ven también Supervisor y Visor.
describe('Listas de usuarios sin secretos', () => {
  const lists = [
    ['/users', 'admin'],
    ['/pedagogy/pedagogos', 'admin'],
    ['/affiliate-pedagogy/pedagogos', 'admin'],
    ['/calls/llamadores', 'admin'],
    ['/pedagogy/pedagogos', 'viewer'],
    ['/affiliate-pedagogy/pedagogos', 'supervisor'],
  ]
  for (const [path, role] of lists) {
    it(`[cre-lista] ${path} como ${role}: sin passwordHash ni sessionVersion`, async (t) => {
      if (!CONFIGURED_ROLES.includes(role)) return t.skip(`sin usuario ${role} en .env.qa`)
      const text = JSON.stringify(await getOk(path, role))
      assert.ok(!text.includes('passwordHash'), `${path} manda passwordHash`)
      assert.ok(!text.includes('sessionVersion'), `${path} manda sessionVersion`)
      assert.ok(!/\$2[aby]\$\d\d\$/.test(text), `${path} manda algo que parece una contraseña cifrada`)
    })
  }
})
