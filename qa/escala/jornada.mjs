// La jornada simulada: cientos de personas usando EVE al mismo tiempo, cada
// una a su ritmo, como en un día fuerte de campaña (digitadores, coordinadores
// desde el celular, verificadores, llamadores, líderes, pedagogos y admins).
// Mide cuánto tarda cada acción, qué falla, y el servidor por dentro (memoria,
// procesador, conexiones a la base).
//
// ESTA SÍ ESCRIBE (digita, verifica, devuelve, llama, integra): solo corre con
// QA_ESCALA=1 contra un servidor y una base locales, sobre la campaña de
// prueba que arma jornada-base.sql (las cuentas carga.*). Nunca contra la real.
//
//   QA_ESCALA=1 QA_DATABASE_URL=postgres://…@localhost/evecarga QA_CARGA_CLAVE=… \
//     node escala/jornada.mjs fuerte 25 5 1
//   (nivel: normal | fuerte | doble · minutos sostenidos · minutos de subida · ronda 1-9)
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const API = process.env.QA_API_URL ?? 'http://localhost:3000'
const DB_URL = process.env.QA_DATABASE_URL ?? ''
const PASS = process.env.QA_CARGA_CLAVE ?? ''
const isLocal = (url) => /^[a-z]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
if (process.env.QA_ESCALA !== '1' || !isLocal(API) || !isLocal(DB_URL) || !PASS) {
  console.error('La jornada simulada escribe: solo con QA_ESCALA=1, la API y QA_DATABASE_URL en localhost, y QA_CARGA_CLAVE.')
  process.exit(1)
}

const [LEVEL = 'fuerte', SUSTAIN = '25', RAMP = '5', ROUND = '1'] = process.argv.slice(2)
// Cuántas personas de cada rol (el doble repite cuentas: dos sesiones por persona)
const MIXES = {
  normal: { digitizer: 15, coordinator: 60, verifier: 6, caller: 12, leader: 200, pedagogo: 4, admin: 3 },
  fuerte: { digitizer: 40, coordinator: 150, verifier: 15, caller: 30, leader: 500, pedagogo: 10, admin: 3 },
  doble: { digitizer: 80, coordinator: 300, verifier: 30, caller: 60, leader: 1000, pedagogo: 20, admin: 6 },
}
const MIX = MIXES[LEVEL]
if (!MIX) throw new Error(`Nivel desconocido: ${LEVEL}`)
const RAMP_MS = Number(RAMP) * 60_000
const END_AT = Date.now() + RAMP_MS + Number(SUSTAIN) * 60_000

// ---- Medir ----

const stats = new Map() // acción → { ms: [], ok, conflict, reject, error, codes }
const recent = [] // [at, ms, kind] de los últimos 30 s
const record = (action, ms, kind, code) => {
  const s = stats.get(action) ?? { ms: [], ok: 0, conflict: 0, reject: 0, error: 0, codes: {} }
  s.ms.push(ms)
  s[kind] += 1
  if (kind !== 'ok') s.codes[code] = (s.codes[code] ?? 0) + 1
  stats.set(action, s)
  recent.push([Date.now(), ms, kind])
}
const pct = (arr, p) => {
  if (!arr.length) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}

async function call(token, method, path, body, action) {
  const t = performance.now()
  try {
    const res = await fetch(API + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    })
    const data = await res.json().catch(() => null)
    const ms = performance.now() - t
    const kind = res.ok ? 'ok' : res.status === 409 ? 'conflict' : res.status >= 500 ? 'error' : 'reject'
    if (action) record(action, ms, kind, res.status)
    return { status: res.status, data }
  } catch (err) {
    if (action) record(action, performance.now() - t, 'error', err.name === 'TimeoutError' ? 'timeout' : 'red')
    return { status: 0, data: null }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Las esperas entre una acción y otra se cortan cuando se acaba la jornada
const nap = (ms) => sleep(Math.max(0, Math.min(ms, END_AT - Date.now())))
// Esperar y seguir solo si la jornada no terminó (al acabarse, nadie hace una acción más)
const wait = async (ms) => {
  await nap(ms)
  return live()
}
const between = (a, b) => a + Math.random() * (b - a)
const pick = (list) => list[Math.floor(Math.random() * list.length)]
const live = () => Date.now() < END_AT
const NAMES = ['MARIA', 'JOSE', 'LUZ', 'CARLOS', 'ANA', 'LUIS', 'SANDRA', 'JORGE', 'PAOLA', 'ANDRES']
const LAST = ['GOMEZ', 'PEREZ', 'RUIZ', 'DIAZ', 'TORRES', 'ROJAS', 'MEJIA', 'CASTRO', 'VARGAS', 'ORTIZ']
const person = (cedula) => ({
  cedula,
  firstName: pick(NAMES),
  lastName: `${pick(LAST)} ${pick(LAST)}`,
  phone: `3${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
  address: `CALLE ${Math.ceil(Math.random() * 90)} # ${Math.ceil(Math.random() * 60)}-${Math.ceil(Math.random() * 99)}`,
  neighborhood: 'EL PRADO',
  municipality: 'BARRANQUILLA',
})
// Cédulas nuevas, únicas por ronda y por persona simulada: 2 + ronda + persona (4) + número (4)
const cedulaOf = (vu, n) => `2${ROUND}${String(vu).padStart(4, '0')}${String(n).padStart(4, '0')}`

// Entrar (una vez) y el «sigo aquí» de cada 30 s, como la app
async function login(username, action = 'entrar') {
  const r = await call(null, 'POST', '/auth/login', { username, password: PASS }, action)
  return r.data?.access_token ?? null
}
function heartbeat(token, withLocation) {
  const timer = setInterval(() => {
    if (!live()) return clearInterval(timer)
    call(token, 'PATCH', '/users/heartbeat', withLocation ? { lat: 10.98 + Math.random() / 100, lng: -74.8 + Math.random() / 100 } : {}, 'sigo aquí')
  }, 30_000)
}

// ---- Cada rol ----

const two = (n) => String(n).padStart(2, '0')
const three = (n) => String(n).padStart(3, '0')
const four = (n) => String(n).padStart(4, '0')

async function digitizer(vu, i) {
  const token = await login(`carga.dig.${two(1 + (i % 40))}`)
  if (!token) return
  heartbeat(token)
  await call(token, 'GET', '/digitizer/me', null, 'digitador: abrir')
  const leaders = (await call(token, 'GET', '/digitizer/leaders', null, 'digitador: sus líderes')).data
  const list = Array.isArray(leaders) ? leaders : (leaders?.leaders ?? [])
  if (!list.length) return
  let n = 0
  while (await wait(between(30_000, 60_000))) {
    const leader = pick(list).cedula ?? pick(list).personCedula
    const cedula = cedulaOf(vu, ++n)
    await call(token, 'GET', `/digitizer/check?kind=affiliate&cedula=${cedula}&parent=${leader}`, null, 'digitador: revisar cédula')
    await call(token, 'POST', '/digitizer/affiliates', { ...person(cedula), leaderCedula: leader }, 'digitador: guardar afiliado')
    if (n % 10 === 0) await call(token, 'GET', `/digitizer/leaders/${leader}/entries`, null, 'digitador: ver su planilla')
  }
}

async function coordinator(vu, i) {
  const c = 1 + (i % 150) // los que digitan
  const token = await login(`carga.coord.${three(c)}`)
  if (!token) return
  heartbeat(token)
  await call(token, 'GET', '/coordinator-digit/me', null, 'coordinador: abrir')
  const leaders = (await call(token, 'GET', '/coordinator-digit/leaders', null, 'coordinador: sus líderes')).data ?? []
  if (!leaders.length) return
  let n = 0
  while (await wait(between(60_000, 120_000))) {
    const leader = pick(leaders).cedula
    const cedula = cedulaOf(vu, ++n)
    await call(token, 'GET', `/coordinator-digit/check?cedula=${cedula}&leader=${leader}`, null, 'coordinador: revisar cédula')
    await call(token, 'POST', '/coordinator-digit/affiliates', { ...person(cedula), leaderCedula: leader }, 'coordinador: guardar afiliado')
    if (n % 8 === 0) await call(token, 'GET', `/coordinator-digit/leaders/${leader}/drafts`, null, 'coordinador: ver lo de un líder')
    if (n % 10 === 3) await call(token, 'GET', `/coordinator-digit/search?q=${pick(NAMES)}`, null, 'coordinador: buscar en lo enviado')
    if (n % 6 === 5) {
      const returned = (await call(token, 'GET', '/coordinator-digit/returned', null, 'coordinador: lo devuelto')).data ?? []
      if (returned.length) {
        const d = returned[0]
        await call(token, 'PATCH', `/coordinator-digit/drafts/${d.id}`, { firstName: d.firstName, lastName: d.lastName, phone: person('1').phone, address: d.address ?? 'CALLE 1 # 1-1' }, 'coordinador: corregir lo devuelto')
      }
    }
  }
}

async function verifier(vu, i) {
  const token = await login(`carga.ver.${two(1 + (i % 15))}`)
  if (!token) return
  heartbeat(token)
  await call(token, 'GET', '/coordinator-verify', null, 'verificador: abrir')
  let n = 0
  let last = null
  while (await wait(between(10_000, 20_000))) {
    n += 1
    if (n % 15 === 0) await call(token, 'GET', '/coordinator-verify/pending', null, 'verificador: vista de tabla')
    const next = (await call(token, 'GET', '/coordinator-verify/next', null, 'verificador: siguiente')).data
    const id = next?.id ?? next?.record?.id
    if (!id) continue
    const roll = Math.random()
    if (roll < 0.1) await call(token, 'POST', '/coordinator-verify/return', { ids: [id], fields: ['phone'] }, 'verificador: devolver')
    else if (roll < 0.15)
      await call(token, 'POST', `/coordinator-verify/drafts/${id}`, { decision: 'rejected', reason: 'other', note: 'prueba de carga' }, 'verificador: no entra')
    else {
      const r = await call(token, 'POST', `/coordinator-verify/drafts/${id}`, { decision: 'ok' }, 'verificador: entra')
      if (r.status === 200 || r.status === 201) last = id
    }
    if (n % 50 === 0 && last) await call(token, 'POST', `/coordinator-verify/drafts/${last}/undo`, null, 'verificador: deshacer')
  }
}

async function caller(vu, i) {
  const token = await login(`carga.llam.${two(1 + (i % 30))}`)
  if (!token) return
  heartbeat(token)
  await call(token, 'GET', '/calls/my-assignments', null, 'llamador: abrir')
  await call(token, 'GET', '/calls/affiliates/filter-options', null, 'llamador: filtros')
  while (await wait(between(20_000, 40_000))) {
    const page = (await call(token, 'GET', `/calls/affiliates/page?limit=50&offset=${Math.floor(Math.random() * 5) * 50}`, null, 'llamador: lista por páginas')).data
    const rows = page?.rows ?? page?.items ?? page?.affiliates ?? []
    if (!rows.length) continue
    const who = pick(rows).cedula ?? pick(rows).personCedula
    await call(token, 'GET', `/calls/affiliates/${who}/history`, null, 'llamador: historial')
    await call(token, 'POST', '/calls', { personCedula: who, result: pick(['no_contesta', 'confirmado', 'buzon', 'volver_a_llamar']) }, 'llamador: registrar llamada')
  }
}

async function leader(vu, i) {
  const l = 1 + (i % 500)
  const token = await login(`carga.lider.${four(l)}`)
  if (!token) return
  heartbeat(token)
  const own = String(2100000000 + l)
  await call(token, 'GET', `/affiliates/by-leader/${own}`, null, 'líder: sus afiliados')
  while (await wait(between(180_000, 360_000))) {
    await call(token, 'GET', `/affiliates/by-leader/${own}`, null, 'líder: sus afiliados')
  }
}

async function pedagogo(vu, i) {
  const token = await login(`carga.ped.${two(1 + (i % 10))}`)
  if (!token) return
  heartbeat(token, true)
  while (live()) {
    await call(token, 'GET', '/pedagogy/my-leaders', null, 'pedagogo: sus líderes')
    await nap(between(120_000, 240_000))
  }
}

async function admin(vu, i) {
  const token = await login(`carga.admin${1 + (i % 3)}`)
  if (!token) return
  heartbeat(token)
  const role = i % 3
  let n = 0
  if (role === 0) {
    // Coordinadores: la lista, lo de cada 30 s y el calendario de alguno
    const access = (await call(token, 'GET', '/coordinator-access', null, 'admin: lista de coordinadores')).data
    const cedulas = (access?.coordinators ?? []).map((c) => c.cedula)
    while (await wait(30_000)) {
      n += 1
      await call(token, 'GET', '/coordinator-access/presence', null, 'admin: en línea (cada 30 s)')
      if (n % 2 === 0 && cedulas.length) await call(token, 'GET', `/coordinator-access/${pick(cedulas)}/activity`, null, 'admin: calendario de un coordinador')
      if (n % 4 === 0) await call(token, 'GET', '/coordinator-access', null, 'admin: lista de coordinadores')
    }
  } else if (role === 1) {
    // Digitadores y planillas: el equipo, el calendario de alguno, e integrar
    while (live()) {
      const team = (await call(token, 'GET', '/digitizers', null, 'admin: equipo de digitadores')).data
      const digs = (team?.digitizers ?? []).map((d) => d.personCedula)
      if (digs.length) await call(token, 'GET', `/digitizers/${pick(digs)}/activity`, null, 'admin: calendario de un digitador')
      const sheets = (await call(token, 'GET', `/digitizers/sheets?status=open&source=${n % 2 ? 'digitizers' : 'coordinators'}`, null, 'admin: planillas por revisar')).data
      const list = Array.isArray(sheets) ? sheets : (sheets?.sheets ?? [])
      for (const s of list.slice(0, 3)) await call(token, 'POST', `/digitizers/sheets/${s.id}/integrate`, null, 'admin: integrar planilla')
      n += 1
      await nap(between(60_000, 120_000))
    }
  } else {
    // Informes, Organización y Exportar (lo pesado)
    while (live()) {
      await call(token, 'GET', '/affiliates/report-data?v=2', null, 'admin: informes (tabla de todos)')
      await call(token, 'GET', '/affiliates/counts-by-leader', null, 'admin: organización (cuántos por líder)')
      await call(token, 'GET', '/affiliates/page?limit=50&offset=0', null, 'admin: organización (afiliados)')
      await nap(between(180_000, 300_000))
    }
  }
}

const ROLES = { digitizer, coordinator, verifier, caller, leader, pedagogo, admin }

// ---- El servidor por dentro ----

const req = createRequire(new URL('../../backend-eve/package.json', import.meta.url))
const { Client } = req('pg')
const db = new Client({ connectionString: DB_URL })
await db.connect()
await db.query('SELECT pg_stat_statements_reset()').catch(() => null)
const serverPid = execSync(`ps -eo pid,args | grep -E "node dist/main.js" | grep -v grep | awk '{print $1}' | head -1`).toString().trim()
const samples = []
async function sample() {
  let rss = 0
  let cpu = 0
  try {
    const [r, c] = execSync(`ps -p ${serverPid} -o rss=,pcpu=`).toString().trim().split(/\s+/).map(Number)
    rss = Math.round(r / 1024)
    cpu = c
  } catch {
    // el servidor se cayó
  }
  const { rows } = await db.query(
    `SELECT count(*)::int AS total, (count(*) FILTER (WHERE state = 'active'))::int AS active,
            (count(*) FILTER (WHERE wait_event_type = 'Lock'))::int AS locked
       FROM pg_stat_activity WHERE datname = current_database()`,
  )
  let dbCpu = 0
  try {
    dbCpu = Math.round(execSync(`ps -C postgres -o pcpu=`).toString().trim().split(/\s+/).map(Number).reduce((a, b) => a + b, 0))
  } catch {
    // sin datos
  }
  const now = Date.now()
  while (recent.length && recent[0][0] < now - 30_000) recent.shift()
  const ms = recent.map((r) => r[1])
  samples.push({ at: now, rss, cpu, dbCpu, load: Number(execSync('cut -d" " -f1 /proc/loadavg').toString()), db: rows[0], reqs: recent.length / 30, p95: Math.round(pct(ms, 95)), errors: recent.filter((r) => r[2] === 'error').length })
}

// ---- La jornada ----

const people = Object.entries(MIX).flatMap(([role, count]) => Array.from({ length: count }, (_, i) => ({ role, i })))
people.sort(() => Math.random() - 0.5)
console.log(`Jornada «${LEVEL}» (ronda ${ROUND}): ${people.length} personas, subiendo en ${RAMP} min y sosteniendo ${SUSTAIN} min`)
const started = Date.now()
const monitor = setInterval(() => {
  sample().then(() => {
    const s = samples[samples.length - 1]
    if (samples.length % 6 === 0)
      console.log(
        `${Math.round((s.at - started) / 60_000)} min · ${s.reqs.toFixed(1)} pedidos/s · el más lento (95 %) ${s.p95} ms · errores ${s.errors} · servidor ${s.rss} MB, ${s.cpu}% · base ${s.dbCpu}% de procesador, ${s.db.total} conexiones (${s.db.active} activas, ${s.db.locked} esperando)`,
      )
  })
}, 5_000)
const runs = people.map(({ role, i }, vu) =>
  sleep((vu / people.length) * RAMP_MS).then(() => ROLES[role](vu, i).catch((err) => record(`${role}: se cayó`, 0, 'error', err.message))),
)
await Promise.all(runs)
clearInterval(monitor)
await sample()

// ---- El informe ----

const { rows: slow } = await db
  .query(
    `SELECT round(mean_exec_time)::int AS mean, round(max_exec_time)::int AS max, calls::int, left(regexp_replace(query, '\\s+', ' ', 'g'), 160) AS query
       FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
      ORDER BY total_exec_time DESC LIMIT 15`,
  )
  .catch(() => ({ rows: [] }))
await db.end()
const actions = [...stats.entries()]
  .map(([action, s]) => ({
    action,
    count: s.ms.length,
    p50: Math.round(pct(s.ms, 50)),
    p95: Math.round(pct(s.ms, 95)),
    max: Math.round(Math.max(...s.ms)),
    ok: s.ok,
    conflict: s.conflict,
    reject: s.reject,
    error: s.error,
    codes: s.codes,
  }))
  .sort((a, b) => b.p95 - a.p95)
const out = { level: LEVEL, round: ROUND, people: people.length, mix: MIX, minutes: (Date.now() - started) / 60_000, actions, samples, slow }
const file = new URL(`../report/jornada-${LEVEL}-${ROUND}.json`, import.meta.url)
writeFileSync(file, JSON.stringify(out, null, 1))
console.log('\nAcción · cuántas · la mitad tarda menos de · el 95 % menos de · la más lenta · conflictos / rechazos / errores')
for (const a of actions)
  console.log(`${a.action.padEnd(44)} ${String(a.count).padStart(6)} ${String(a.p50).padStart(7)} ms ${String(a.p95).padStart(7)} ms ${String(a.max).padStart(7)} ms   ${a.conflict} / ${a.reject} / ${a.error}${a.error || a.reject ? ' ' + JSON.stringify(a.codes) : ''}`)
const peak = samples.reduce(
  (m, s) => ({ rss: Math.max(m.rss, s.rss), cpu: Math.max(m.cpu, s.cpu), dbCpu: Math.max(m.dbCpu, s.dbCpu), load: Math.max(m.load, s.load), conn: Math.max(m.conn, s.db.total), locked: Math.max(m.locked, s.db.locked) }),
  { rss: 0, cpu: 0, dbCpu: 0, load: 0, conn: 0, locked: 0 },
)
console.log(`\nServidor: hasta ${peak.rss} MB y ${peak.cpu}% de procesador · base: hasta ${peak.dbCpu}% de procesador, ${peak.conn} conexiones, ${peak.locked} esperando a la vez · carga de la máquina hasta ${peak.load} (tiene 4 núcleos)`)
console.log(`Informe: ${file.pathname}`)
