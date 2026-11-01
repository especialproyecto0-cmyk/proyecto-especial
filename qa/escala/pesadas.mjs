// La ronda mezclada: mientras corre la jornada simulada (jornada.mjs), un admin
// hace las tareas pesadas de vez en cuando, una tras otra, y aquí se mide
// cuánto tarda cada una (lo que les pasa a los demás lo mide la jornada):
//   1. subir un Excel de 20 mil afiliados;
//   2. subir 500 fotos de personas en bloque;
//   3. cruzar todos los afiliados con el censo;
//   4. exportar los afiliados (3 a la vez, como Exportar);
//   5. «Hacer respaldo ahora» (el Super Admin: todas las campañas).
//
// ESTA SÍ ESCRIBE: solo con QA_ESCALA=1 contra un servidor y una base
// locales, sobre la campaña de prueba de la jornada (las cuentas carga.*).
// Nunca contra la real. El censo de prueba lo arma aparte quien corre la ronda.
//
//   QA_ESCALA=1 QA_DATABASE_URL=postgres://…@localhost/evecarga QA_CARGA_CLAVE=… \
//     node escala/pesadas.mjs <minuto en que empieza> <ronda 1-9> [solo: excel,fotos,censo,exportar,respaldo]
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'

const API = process.env.QA_API_URL ?? 'http://localhost:3000'
const DB_URL = process.env.QA_DATABASE_URL ?? ''
const PASS = process.env.QA_CARGA_CLAVE ?? ''
const isLocal = (url) => /^[a-z]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
if (process.env.QA_ESCALA !== '1' || !isLocal(API) || !isLocal(DB_URL) || !PASS) {
  console.error('Las tareas pesadas escriben: solo con QA_ESCALA=1, la API y QA_DATABASE_URL en localhost, y QA_CARGA_CLAVE.')
  process.exit(1)
}
const [START = '7', ROUND = '1', ONLY = ''] = process.argv.slice(2)
const only = new Set(ONLY.split(',').filter(Boolean))
const GAP_MS = 60_000
// Una foto de 1×1 (las fotos van del navegador directo a Amazon: al servidor de EVE no le pesa su tamaño)
const PHOTO = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
)

const req = createRequire(new URL('../../backend-eve/package.json', import.meta.url))
const { Client } = req('pg')
const XLSX = req('xlsx')
const db = new Client({ connectionString: DB_URL })
await db.connect()

const started = Date.now()
const minute = () => ((Date.now() - started) / 60_000).toFixed(1)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []

async function call(token, method, path, body, { form } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: form ?? (body ? JSON.stringify(body) : undefined),
    signal: AbortSignal.timeout(15 * 60_000),
  })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text.slice(0, 200)
  }
  return { status: res.status, data, bytes: text.length }
}

async function task(id, name, run) {
  if (only.size && !only.has(id)) return
  const from = minute()
  const t = performance.now()
  console.log(`min ${from} · empieza: ${name}`)
  let detail
  let ok = true
  try {
    detail = await run()
  } catch (err) {
    ok = false
    detail = err.message
  }
  const seconds = (performance.now() - t) / 1000
  console.log(
    `min ${minute()} · ${ok ? '✓' : '✗'} ${name}: ${seconds.toFixed(1)} s · ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`,
  )
  results.push({ name, from: Number(from), seconds: Math.round(seconds * 10) / 10, ok, detail })
  await sleep(GAP_MS)
}

const login = async (username) => (await call(null, 'POST', '/auth/login', { username, password: PASS })).data?.access_token
const admin = await login('carga.admin1')
if (!admin) throw new Error('No se pudo entrar como carga.admin1')

console.log(`Tareas pesadas (ronda ${ROUND}): empiezan en el minuto ${START}`)
await sleep(Number(START) * 60_000)

// 1. Un Excel de 20 mil afiliados nuevos, repartidos entre 200 líderes
await task('excel', 'subir un Excel de 20.000 afiliados', async () => {
  const { rows: leaders } = await db.query(`SELECT "personCedula" AS c FROM campaign_1.leaders ORDER BY random() LIMIT 200`)
  const sheet = [['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS', 'TELCELU', 'DIRECCION', 'BARRIO', 'CIUDAD']]
  for (let i = 0; i < 20_000; i++)
    sheet.push([
      leaders[i % leaders.length].c,
      `3${ROUND}${String(i).padStart(8, '0')}`,
      'PERSONA',
      `EXCEL ${i}`,
      `31${String(i).padStart(8, '0')}`,
      `CALLE ${i % 90} # ${i % 60}-${i % 99}`,
      'EL PRADO',
      'BARRANQUILLA',
    ])
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet), 'Afiliados')
  const file = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  const form = new FormData()
  form.append('file', new Blob([file]), 'afiliados.xlsx')
  const r = await call(admin, 'POST', '/affiliates/bulk-upload', null, { form })
  if (r.status >= 300) throw new Error(`HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`)
  const each = Array.isArray(r.data) ? r.data : []
  return { filas: each.length, entraron: each.filter((x) => x.success).length, noEntraron: each.filter((x) => !x.success).length }
})

// 2. 500 fotos de personas en bloque (a quien no tiene), como Cargas › Fotos de personas
await task('fotos', 'subir 500 fotos en bloque', async () => {
  const { rows } = await db.query(`SELECT cedula FROM campaign_1.persons WHERE "photoPath" IS NULL ORDER BY random() LIMIT 500`)
  const cedulas = rows.map((r) => r.cedula)
  await call(admin, 'POST', '/person-photos/bulk/check', { cedulas })
  let saved = 0
  for (let i = 0; i < cedulas.length; i += 50) {
    const t = await call(admin, 'POST', '/person-photos/bulk/tickets', { cedulas: cedulas.slice(i, i + 50) })
    const items = []
    await Promise.all(
      (t.data?.tickets ?? []).map(async (ticket) => {
        for (const part of [ticket.photo, ticket.thumb]) {
          const form = new FormData()
          for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
          form.append('file', new Blob([PHOTO], { type: 'image/jpeg' }), 'foto.jpg')
          const up = await fetch(part.url, { method: 'POST', body: form })
          if (!up.ok) throw new Error(`Amazon respondió ${up.status}`)
        }
        items.push({ cedula: ticket.cedula, photoPath: ticket.key })
      }),
    )
    const s = await call(admin, 'POST', '/person-photos/bulk/save', { items, replace: false })
    saved += (s.data?.results ?? []).filter((x) => x.status === 'saved').length
  }
  return { guardadas: saved }
})

// 3. Cruzar todos los afiliados con el censo
await task('censo', 'cruzar todos los afiliados con el censo', async () => {
  const r = await call(admin, 'POST', '/census/cross')
  if (r.status >= 300) throw new Error(`HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`)
  return r.data
})

// 4. Exportar los afiliados, 3 a la vez (Exportar pide lo de ese momento)
await task('exportar', 'exportar los afiliados (3 a la vez)', async () => {
  const each = await Promise.all(
    [1, 2, 3].map(async () => {
      const t = performance.now()
      const r = await call(admin, 'GET', '/affiliates/report-data?v=2&fresh=1')
      return { status: r.status, s: Math.round((performance.now() - t) / 100) / 10, MB: Math.round(r.bytes / 1e5) / 10 }
    }),
  )
  return each
})

// 5. «Hacer respaldo ahora» (Super Admin: todas las campañas)
await task('respaldo', 'hacer respaldo ahora (todas las campañas)', async () => {
  const { superadminLogin } = await import('../lib/api.mjs')
  const s = await superadminLogin()
  if (!s) throw new Error('Sin QA_SUPERADMIN en qa/.env.qa')
  const r = await call(s.token, 'POST', '/platform/backups')
  if (r.status >= 300) throw new Error(`HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`)
  return r.data
})

await db.end()
writeFileSync(
  new URL(`../report/pesadas-${ROUND}.json`, import.meta.url),
  JSON.stringify({ round: ROUND, start: Number(START), results }, null, 2),
)
console.log('\nTarea · empezó (min) · duró')
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name.padEnd(42)} min ${String(r.from).padStart(5)} · ${r.seconds} s`)
