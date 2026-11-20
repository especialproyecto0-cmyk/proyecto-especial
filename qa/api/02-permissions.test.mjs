import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIGURED_ROLES, WRITE_PROBES } from '../lib/env.mjs'
import { get, getOk, isFeatureGated, request } from '../lib/api.mjs'
import { loadRoutes } from '../lib/routes.mjs'
import { fillPath, inertPath } from '../lib/fixtures.mjs'

// Matriz de permisos contra el servidor que está corriendo: para cada ruta de
// consulta (GET) y cada rol con usuario, el rol que la tiene permitida entra
// y el que no, recibe 403. La lista de rutas y roles sale del código (ver
// lib/routes.mjs), no de una copia a mano.
//
// Con QA_WRITE_PROBES=1, además: cada ruta que cambia algo es rechazada para
// los roles que no la tienen permitida. Esos intentos van SIEMPRE contra un
// registro que no existe y solo a rutas con parámetro (nunca a un "borrar
// todo"), y al final se compara que las cifras de la campaña no cambiaron.

const routes = loadRoutes()
const SKIP_GET = new Set([
  'GET /', // saludo del servidor
  'GET /platform/backups/:id/download', // descarga pesada (la prueba del Super Admin la revisa aparte)
])
// Un coordinador al que el Admin no le ha habilitado algo (o el pedagogo con el historial de visitas apagado, ver
// isFeatureGated) recibe 403 en eso aunque su rol pueda: cuenta como «entra por su rol».
// Rutas sin sesión a propósito (modo discreto, ADR 0011 y 0015; las imágenes del ícono): las puede llamar cualquiera, también el Super Admin
const PUBLIC_GET = new Set(['GET /look', 'GET /look/manifest.webmanifest', 'GET /look/icon/:file'])
// Rutas que aceptan a cualquiera con sesión: no hay "rol sin permiso" que probar
const isOpen = (r) => r.roles === null
const openStream = async (path, role) => {
  const { status, res } = await request('GET', path, { role, raw: true })
  await res.body?.cancel().catch(() => undefined)
  return { status, data: null }
}

describe('Permisos por rol (consultas)', () => {
  for (const r of routes.filter((x) => x.method === 'GET' && !SKIP_GET.has(`${x.method} ${x.path}`))) {
    describe(`${r.method} ${r.path}`, () => {
      for (const role of CONFIGURED_ROLES) {
        const allowed = PUBLIC_GET.has(`${r.method} ${r.path}`) || (isOpen(r) ? role !== 'superadmin' : r.roles.includes(role))
        it(`[permisos] ${role} ${allowed ? 'entra' : 'es rechazado'}`, async () => {
          const path = await fillPath(r.path, allowed ? role : null)
          // Los avisos al instante de Transporte (…/stream) dejan la conexión abierta a propósito: se
          // mira solo si deja entrar y se cierra, sin esperar a que termine
          const res = r.path.endsWith('/stream') ? await openStream(path, role) : await get(path, { role })
          const { status } = res
          if (allowed) assert.ok(![401, 403].includes(status) || isFeatureGated(role, res), `${role} debería entrar a ${path} y recibió ${status}`)
          else assert.equal(status, 403, `${role} NO debería entrar a ${path} y recibió ${status}`)
        })
      }
    })
  }
})

describe(
  'Permisos por rol (intentos de cambio que deben ser rechazados)',
  { skip: !WRITE_PROBES && 'QA_WRITE_PROBES no está en 1' },
  () => {
    let before_ = null
    const fingerprint = async () => JSON.stringify(await getOk('/lookup/summary', 'admin'))

    before(async () => {
      before_ = await fingerprint()
    })

    // Solo rutas con parámetro (siempre se apunta a un registro que no existe)
    for (const r of routes.filter((x) => x.method !== 'GET' && x.path.includes(':') && x.roles)) {
      const denied = CONFIGURED_ROLES.filter((role) => !r.roles.includes(role))
      if (denied.length === 0) continue
      it(`[permisos] ${r.method} ${r.path}: rechazado para ${denied.join(', ')}`, async () => {
        for (const role of denied) {
          const { status } = await request(r.method, inertPath(r.path), { role, body: {} })
          assert.equal(status, 403, `${role} → ${r.method} ${r.path} respondió ${status}`)
        }
      })
    }

    after(async () => {
      assert.equal(await fingerprint(), before_, 'las cifras de la campaña cambiaron durante los intentos')
    })
  },
)
