import { API_URL, credentialFor, EDIL_ADMIN } from './env.mjs'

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

// La sesión de un rol (se entra una sola vez por corrida)
export async function session(role) {
  if (sessions.has(role)) return sessions.get(role)
  const cred = role === 'edil_admin' ? EDIL_ADMIN : credentialFor(role)
  if (!cred) return null
  const { status, body } = await login(cred.username, cred.password)
  if (status !== 201 && status !== 200) throw new Error(`No se pudo entrar como ${role} (${cred.username}): HTTP ${status}`)
  const s = { role, token: body.access_token, user: body.user }
  sessions.set(role, s)
  return s
}

export async function request(method, path, { role, token, body, raw = false } = {}) {
  const auth = token ?? (role ? (await session(role))?.token : null)
  const headers = {}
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
// plazo vencido, o «lo que no entró» oculto
export const FEATURE_GATED = /Todavía no (está disponible para ti|tienes habilitado)|El plazo para digitar se cerró/
export const isFeatureGated = (role, r) => role === 'coordinator' && r.status === 403 && FEATURE_GATED.test(String(r.data?.message ?? ''))
