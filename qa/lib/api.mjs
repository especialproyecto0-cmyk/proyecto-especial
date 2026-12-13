import { API_URL, credentialFor, EDIL_ADMIN, SUPERADMIN_2FA, SUPERADMIN_SESSION } from './env.mjs'
import { stepAt, totpCode } from './totp.mjs'

// Cliente de la API para QA. Solo hace lo que se le pide: GET para consultar
// y, en las pruebas de permisos, intentos que el servidor debe rechazar.

const sessions = new Map()

export async function login(username, password) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}

const post = (path, body) =>
  fetch(`${API_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(
    async (res) => ({ status: res.status, body: await res.json().catch(() => null) }),
  )

// Super Admin: después de la contraseña, el código de su app (ver lib/totp.mjs).
// Un código no vale dos veces: si el de ahora ya se usó, espera el siguiente.
async function superadminCode(ticket) {
  if (!SUPERADMIN_2FA)
    throw new Error('El Super Admin entra con verificación en dos pasos: pon su clave en QA_SUPERADMIN_2FA (qa/.env.qa)')
  let r = await post('/auth/login/code', { ticket, code: totpCode(SUPERADMIN_2FA) })
  if (r.status === 401) {
    const next = (stepAt() + 1) * 30_000 + 1_000
    await new Promise((resolve) => setTimeout(resolve, next - Date.now()))
    r = await post('/auth/login/code', { ticket, code: totpCode(SUPERADMIN_2FA) })
  }
  return r
}

// Entrar como Super Admin, con contraseña y código
export async function superadminLogin() {
  const cred = credentialFor('superadmin')
  if (!cred) return null
  const first = await login(cred.username, cred.password)
  if (first.body?.twoFactor === 'setup')
    throw new Error('El Super Admin todavía no tiene activa la verificación en dos pasos: actívala entrando a la app')
  const r = first.body?.twoFactor === 'code' ? await superadminCode(first.body.ticket) : first
  if (r.status !== 201 && r.status !== 200) throw new Error(`No se pudo entrar como superadmin (${cred.username}): HTTP ${r.status}`)
  return { role: 'superadmin', token: r.body.access_token, user: r.body.user }
}

// La sesión de un rol (se entra una sola vez por corrida)
export async function session(role) {
  if (sessions.has(role)) return sessions.get(role)
  if (role === 'superadmin') {
    const s = SUPERADMIN_SESSION ? JSON.parse(SUPERADMIN_SESSION) : await superadminLogin()
    if (s) sessions.set(role, s)
    return s
  }
  const cred = role === 'edil_admin' ? EDIL_ADMIN : credentialFor(role)
  if (!cred) return null
  const { status, body } = await login(cred.username, cred.password)
  if (status !== 201 && status !== 200) throw new Error(`No se pudo entrar como ${role} (${cred.username}): HTTP ${status}`)
  const s = { role, token: body.access_token, user: body.user }
  sessions.set(role, s)
  return s
}

export async function request(method, path, { role, token, body, raw = false, headers: extra = {} } = {}) {
  const auth = token ?? (role ? (await session(role))?.token : null)
  const headers = { ...extra }
  if (auth) headers.authorization = `Bearer ${auth}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const started = Date.now()
  const res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const ms = Date.now() - started
  if (raw) return { status: res.status, res, ms }
  const text = await res.text()
  let data = text
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // no es JSON (ej. un Excel)
  }
  return { status: res.status, data, ms }
}

export const get = (path, opts) => request('GET', path, opts)

// GET que debe salir bien; si no, la prueba falla con el detalle
export async function getOk(path, role) {
  const r = await get(path, { role })
  if (r.status !== 200)
    throw new Error(
      `GET ${path} como ${role}: HTTP ${r.status} ${typeof r.data === 'string' ? r.data.slice(0, 200) : JSON.stringify(r.data)?.slice(0, 200)}`,
    )
  return r.data
}

// Lo que el Admin le dejó al coordinador de prueba (Cargas › Digitadores ›
// Coordinadores): { digit, showLeaders, showRejected… }. Solo se lee.
let coordinatorAccess_ = null
export async function coordinatorAccess() {
  coordinatorAccess_ ??= await getOk('/coordinator-digit/me', 'coordinator')
  return coordinatorAccess_
}

// Un 403 porque el Admin todavía no le habilitó eso a ese coordinador (no
// porque su rol no pueda): «Mis Líderes» apagado, digitar apagado o con el
// plazo vencido, o «lo que no entró» oculto. Lo mismo al líder al que el Admin
// no le ha prendido digitar su propia gente (punto 91)
export const FEATURE_GATED = /Todavía no (está disponible para ti|tienes habilitado)|El plazo para digitar se cerró/
// El pedagogo, con «Los Pedagogos ven el historial de visitas» apagado en Configuración: no recibe las notas de un líder
export const PEDAGOGY_HISTORY_OFF = /El admin no tiene abierto el historial de visitas/
export const isFeatureGated = (role, r) =>
  r.status === 403 &&
  (((role === 'coordinator' || role === 'leader') && FEATURE_GATED.test(String(r.data?.message ?? ''))) ||
    (role === 'pedagogo' && PEDAGOGY_HISTORY_OFF.test(String(r.data?.message ?? ''))))
