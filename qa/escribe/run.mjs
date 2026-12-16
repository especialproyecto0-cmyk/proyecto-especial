import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API_URL, APP_URL, QA_DIR } from '../lib/env.mjs'

// QA QUE ESCRIBE (fases 2 y 3): `npm run qa -- escribe`. Solo en esta máquina, nunca contra
// Railway. `npm run qa` (sin «escribe») sigue igual: solo mira.
//
//   1. Revisa que todo sea local: la API y la app de qa/.env.qa, la base (QA_DATABASE_URL o la
//      DATABASE_URL del servidor) y, si hay fotos, su almacén (S3_ENDPOINT del simulador). Si algo
//      no es local, no hace nada.
//   2. Copia la base de prueba en una base nueva (eve_qa_escribe_…).
//   3. Prende su propio servidor (puerto 3100) y sus propias pantallas (5273) sobre esa copia, con
//      los respaldos en una carpeta temporal y sin consultas a Google.
//   4. Corre las pruebas de qa/escribe/api y qa/escribe/e2e, que crean, cambian y borran.
//   5. Pase lo que pase, apaga lo que prendió, borra la copia, la carpeta temporal y las fotos que
//      se subieron al simulador. La base de prueba queda como estaba.
//
// Reporte: qa/report/escribe.html. Variables opcionales: QA_ESCRIBE_API_PORT, QA_ESCRIBE_APP_PORT y
// QA_ESCRIBE_SOLO (solo las pruebas cuyo nombre lo tenga, ej. QA_ESCRIBE_SOLO=car-).

const ROOT = join(QA_DIR, '..')
const BACKEND = join(ROOT, 'backend-eve')
const FRONTEND = join(ROOT, 'frontend-eve')
const REPORT = join(QA_DIR, 'report')
const API_PORT = Number(process.env.QA_ESCRIBE_API_PORT || 3100)
const APP_PORT = Number(process.env.QA_ESCRIBE_APP_PORT || 5273)
const COPY_API = `http://localhost:${API_PORT}`
const COPY_APP = `http://localhost:${APP_PORT}`
const COPY_PREFIX = 'eve_qa_escribe_'
const ONLY = process.env.QA_ESCRIBE_SOLO?.trim() ?? ''

const isLocal = (url) => /^[a-z+]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(String(url ?? ''))

function readDotEnv(file) {
  if (!existsSync(file)) return {}
  const out = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

// Lo que usaría el servidor: su .env y, encima, las variables de entorno (como hace dotenv)
const serverEnv = { ...readDotEnv(join(BACKEND, '.env')), ...process.env }
const SOURCE_DB = process.env.QA_DATABASE_URL || serverEnv.DATABASE_URL || ''
const S3_ON = Boolean(serverEnv.S3_BUCKET_IMAGENES?.trim())

function refuse(reason) {
  console.error(`\n✗ La QA que escribe no corrió: ${reason}`)
  console.error('  Solo corre en esta máquina (la API, la app, la base y el almacén de fotos en localhost).')
  process.exit(2)
}

if (!isLocal(API_URL) || !isLocal(APP_URL)) refuse('la API o la app de qa/.env.qa no están en localhost.')
if (!SOURCE_DB) refuse('falta la base de prueba (QA_DATABASE_URL, o DATABASE_URL del servidor).')
if (!isLocal(SOURCE_DB)) refuse('la base de prueba no está en localhost.')
if (S3_ON && !isLocal(serverEnv.S3_ENDPOINT)) refuse('las fotos irían a Amazon de verdad (S3_ENDPOINT no es el simulador local).')

// Nunca se muestra una dirección de base completa (lleva la contraseña): solo su nombre
const dbName = (url) => new URL(url).pathname.slice(1)
const withDb = (url, name) => {
  const u = new URL(url)
  u.pathname = `/${name}`
  return u.toString()
}

function sh(cmd, args, { input, quiet } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', input, shell: process.platform === 'win32' })
  if (r.error) throw new Error(`No se pudo correr ${cmd}: ${r.error.message} (¿está instalado Postgres con sus herramientas?)`)
  if (r.status !== 0 && !quiet)
    throw new Error(
      `${cmd} falló: ${(r.stderr || '')
        .split('\n')
        .slice(0, 3)
        .join(' ')
        .replace(/postgres(ql)?:\/\/\S+/g, '…')}`,
    )
  return r
}
const sql = (url, query) => sh('psql', [url, '-X', '-tAc', query]).stdout.trim()

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
    return res.status < 500
  } catch {
    return false
  }
}
async function waitFor(url, what, seconds, child) {
  const until = Date.now() + seconds * 1000
  while (Date.now() < until) {
    if (await reachable(url)) return
    if (child && child.exitCode !== null) throw new Error(`${what} se apagó al arrancar (mira qa/report/escribe-${child.logName}.log)`)
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`${what} no arrancó en ${seconds} s (mira qa/report/escribe-*.log)`)
}

const newest = (dir) => {
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs)
  }
  return t
}

const children = []
function start(name, args, cwd, env) {
  const log = openSync(join(REPORT, `escribe-${name}.log`), 'w')
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', log, log], detached: process.platform !== 'win32' })
  child.logName = name
  children.push(child)
  return child
}
function stopAll() {
  for (const c of children) {
    if (c.exitCode !== null) continue
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'])
      else process.kill(-c.pid, 'SIGTERM')
    } catch {
      // ya estaba apagado
    }
  }
}

// Fotos que se subieron al simulador durante la corrida (para borrarlas al final)
async function s3Keys() {
  if (!S3_ON) return null
  const require = createRequire(join(BACKEND, 'package.json'))
  const { S3Client, ListObjectsV2Command } = require('@aws-sdk/client-s3')
  const client = new S3Client({
    region: serverEnv.AWS_REGION,
    credentials: { accessKeyId: serverEnv.AWS_ACCESS_KEY_ID, secretAccessKey: serverEnv.AWS_SECRET_ACCESS_KEY },
    endpoint: serverEnv.S3_ENDPOINT,
    forcePathStyle: true,
  })
  const keys = new Set()
  let token
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: serverEnv.S3_BUCKET_IMAGENES, ContinuationToken: token }))
    for (const o of page.Contents ?? []) keys.add(o.Key)
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  return { client, keys }
}
async function s3RemoveNew(before) {
  if (!before) return 0
  const require = createRequire(join(BACKEND, 'package.json'))
  const { DeleteObjectsCommand } = require('@aws-sdk/client-s3')
  const after = await s3Keys()
  const fresh = [...after.keys].filter((k) => !before.keys.has(k))
  for (let i = 0; i < fresh.length; i += 1000) {
    await before.client.send(
      new DeleteObjectsCommand({
        Bucket: serverEnv.S3_BUCKET_IMAGENES,
        Delete: { Objects: fresh.slice(i, i + 1000).map((Key) => ({ Key })) },
      }),
    )
  }
  return fresh.length
}

// El censo (censo.dbf y divipol.dbf) es uno solo para el servidor de esta máquina: el de la copia usa la misma
// carpeta y el mismo depósito del simulador, y la prueba del censo sube uno de mentira. Se guarda el que había y
// se devuelve al final (hallazgo n.º 155). Si no había, se quita el de mentira.
const CENSUS_DIR = join(BACKEND, 'uploads', 'census')
const CENSUS_FILES = ['censo.dbf', 'divipol.dbf']
const BACKUPS_BUCKET = serverEnv.S3_BUCKET_RESPALDOS?.trim()
function censusS3() {
  if (!S3_ON || !BACKUPS_BUCKET) return null
  const require = createRequire(join(BACKEND, 'package.json'))
  const aws = require('@aws-sdk/client-s3')
  const client = new aws.S3Client({
    region: serverEnv.AWS_REGION,
    credentials: { accessKeyId: serverEnv.AWS_ACCESS_KEY_ID, secretAccessKey: serverEnv.AWS_SECRET_ACCESS_KEY },
    endpoint: serverEnv.S3_ENDPOINT,
    forcePathStyle: true,
  })
  return { client, aws }
}
async function saveCensus(dir) {
  const saved = { dir, disk: {}, cloud: {} }
  mkdirSync(join(dir, 'censo'), { recursive: true })
  for (const name of CENSUS_FILES) {
    const from = join(CENSUS_DIR, name)
    saved.disk[name] = existsSync(from)
    if (saved.disk[name]) copyFileSync(from, join(dir, 'censo', name))
  }
  const s3 = censusS3()
  if (s3) {
    for (const name of CENSUS_FILES) {
      try {
        const got = await s3.client.send(new s3.aws.GetObjectCommand({ Bucket: BACKUPS_BUCKET, Key: `censo/${name}` }))
        saved.cloud[name] = Buffer.from(await got.Body.transformToByteArray())
      } catch {
        saved.cloud[name] = null // no estaba
      }
    }
  }
  return saved
}
async function restoreCensus(saved) {
  if (!saved) return
  for (const name of CENSUS_FILES) {
    const to = join(CENSUS_DIR, name)
    if (saved.disk[name]) copyFileSync(join(saved.dir, 'censo', name), to)
    else rmSync(to, { force: true })
    rmSync(`${to}.llegando`, { force: true })
  }
  const s3 = censusS3()
  if (s3) {
    for (const name of CENSUS_FILES) {
      if (!(name in saved.cloud)) continue
      const Key = `censo/${name}`
      if (saved.cloud[name]) await s3.client.send(new s3.aws.PutObjectCommand({ Bucket: BACKUPS_BUCKET, Key, Body: saved.cloud[name] }))
      else await s3.client.send(new s3.aws.DeleteObjectCommand({ Bucket: BACKUPS_BUCKET, Key }))
    }
  }
}

function runTests(name, args, env) {
  console.log(`\n━━ ${name} ━━`)
  const started = Date.now()
  const r = spawnSync(args[0], args.slice(1), { cwd: QA_DIR, env, stdio: 'inherit', shell: process.platform === 'win32' })
  const ok = r.status === 0
  console.log(`${ok ? '✓' : '✗'} ${name} (${((Date.now() - started) / 1000).toFixed(0)} s)`)
  return ok
}

mkdirSync(REPORT, { recursive: true })
for (const f of ['escribe-api.xml', 'escribe-e2e.json']) rmSync(join(REPORT, f), { force: true })

if (await reachable(`${COPY_API}/`)) refuse(`el puerto ${API_PORT} ya está ocupado (QA_ESCRIBE_API_PORT para usar otro).`)
if (await reachable(COPY_APP)) refuse(`el puerto ${APP_PORT} ya está ocupado (QA_ESCRIBE_APP_PORT para usar otro).`)

const source = dbName(SOURCE_DB)
const copy = `${COPY_PREFIX}${Date.now()}`
const copyUrl = withDb(SOURCE_DB, copy)
let backupDir = null
let photosBefore = null
let censusBefore = null
let interrupted = false
let ok = false

// Si una prueba falla, Playwright deja un resumen de la pantalla (error-context.md) y el reporte trae
// los mensajes de error: en las pantallas del Super Admin pueden salir los códigos de seguridad de las
// campañas. Antes de borrar la copia se leen sus códigos y se tapan en todo lo que dejó la corrida.
function redactCodes(codes) {
  if (codes.length === 0) return
  const pattern = new RegExp(`(?<![A-Za-z0-9])(${codes.map((c) => c.replace(/[^A-Za-z0-9]/g, '')).join('|')})(?![A-Za-z0-9])`, 'g')
  const files = [join(REPORT, 'escribe-e2e.json'), join(REPORT, 'escribe-api.xml')]
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(md|txt|json)$/.test(e.name)) files.push(p)
    }
  }
  walk(join(QA_DIR, 'test-results', 'escribe'))
  for (const f of files.filter((f) => existsSync(f))) {
    const text = readFileSync(f, 'utf8')
    const safe = text.replace(pattern, '••••••')
    if (safe !== text) writeFileSync(f, safe)
  }
}
const copyCodes = () =>
  sql(copyUrl, `select "securityCode" from public.campaigns where "securityCode" is not null`)
    .split('\n')
    .map((c) => c.trim())
    .filter((c) => /^[A-Za-z0-9]{4,12}$/.test(c))

async function cleanup() {
  stopAll()
  try {
    redactCodes(copyCodes())
  } catch (err) {
    console.log(`  ⚠ No se pudieron tapar los códigos de seguridad en los resúmenes de error: ${err.message}`)
  }
  await new Promise((r) => setTimeout(r, 1500))
  sh('dropdb', ['--maintenance-db', SOURCE_DB, '--if-exists', '--force', copy], { quiet: true })
  try {
    await restoreCensus(censusBefore)
    if (censusBefore) console.log('  El censo de esta máquina quedó como estaba.')
  } catch (err) {
    console.log(`  ⚠ No se pudo devolver el censo que había: ${err.message}`)
  }
  if (backupDir) rmSync(backupDir, { recursive: true, force: true })
  try {
    const removed = await s3RemoveNew(photosBefore)
    if (removed) console.log(`  Se borraron ${removed} fotos que las pruebas subieron al simulador.`)
  } catch (err) {
    console.log(`  ⚠ No se pudieron borrar las fotos de prueba del simulador: ${err.message}`)
  }
  console.log(`  Se borró la copia ${copy}. La base ${source} quedó como estaba.`)
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (interrupted) return
    interrupted = true
    console.log('\nInterrumpida: apagando y borrando la copia…')
    await cleanup()
    process.exit(130)
  })
}

try {
  console.log('QA que escribe: copia local de la base de prueba, con su propio servidor y sus pantallas.')
  // Copias que quedaron de una corrida cortada
  for (const old of sql(SOURCE_DB, `select datname from pg_database where datname like '${COPY_PREFIX}%'`).split('\n').filter(Boolean)) {
    sh('dropdb', ['--maintenance-db', SOURCE_DB, '--if-exists', '--force', old], { quiet: true })
  }

  console.log(`\n1. Copiando la base ${source}…`)
  backupDir = mkdtempSync(join(tmpdir(), 'eve-qa-escribe-'))
  censusBefore = await saveCensus(backupDir)
  const dump = join(backupDir, 'base.dump')
  sh('pg_dump', ['-Fc', '-f', dump, SOURCE_DB])
  sh('createdb', ['--maintenance-db', SOURCE_DB, copy])
  sh('pg_restore', ['--no-owner', '--no-privileges', '-d', copyUrl, dump])
  rmSync(dump)
  photosBefore = await s3Keys()

  if (!existsSync(join(BACKEND, 'dist', 'main.js')) || newest(join(BACKEND, 'src')) > statSync(join(BACKEND, 'dist', 'main.js')).mtimeMs) {
    console.log('   El servidor tiene cambios sin compilar: compilando…')
    sh('npm', ['run', 'build', '--prefix', BACKEND])
  }

  console.log(`2. Prendiendo el servidor de la copia (${COPY_API}) y sus pantallas (${COPY_APP})…`)
  const server = start('servidor', ['dist/main.js'], BACKEND, {
    ...process.env,
    DATABASE_URL: copyUrl,
    PORT: String(API_PORT),
    CORS_ORIGIN: COPY_APP,
    BACKUP_STORE: 'local',
    BACKUP_DIR: backupDir,
    BACKUP_AUTO: 'false',
    GOOGLE_MAPS_API_KEY: '',
  })
  const app = start('pantallas', [join('node_modules', 'vite', 'bin', 'vite.js'), '--port', String(APP_PORT), '--strictPort'], FRONTEND, {
    ...process.env,
    VITE_API_URL: COPY_API,
  })
  await waitFor(`${COPY_API}/`, 'El servidor de la copia', 120, server)
  await waitFor(COPY_APP, 'Las pantallas de la copia', 60, app)

  const testEnv = {
    ...process.env,
    QA_ESCRIBE_COPIA: copy,
    QA_API_URL: COPY_API,
    QA_APP_URL: COPY_APP,
    QA_DATABASE_URL: copyUrl,
  }
  // El Super Admin entra una sola vez a la copia (un código de su app no vale dos veces) y todas las
  // pruebas usan esa sesión. Lo que sale por la consola es solo el pase, que nunca se muestra.
  delete testEnv.QA_SUPERADMIN_SESSION
  const sa = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "const m = await import('./lib/api.mjs'); const s = await m.superadminLogin(); if (s) process.stdout.write(JSON.stringify(s))",
    ],
    { cwd: QA_DIR, env: testEnv, encoding: 'utf8' },
  )
  if (sa.status === 0 && sa.stdout.trim()) testEnv.QA_SUPERADMIN_SESSION = sa.stdout.trim()
  else console.log('   ⚠ El Super Admin no pudo entrar a la copia: las pruebas que lo necesitan van a fallar.')
  console.log('3. Corriendo las pruebas que escriben…')
  const results = [
    runTests(
      'API que escribe (copia local)',
      [
        'node',
        '--test',
        '--test-concurrency=1',
        '--test-reporter=dot',
        '--test-reporter-destination=stdout',
        '--test-reporter=junit',
        `--test-reporter-destination=${join(REPORT, 'escribe-api.xml')}`,
        ...(ONLY ? [`--test-name-pattern=${ONLY}`] : []),
        'escribe/api/*.test.mjs',
      ],
      testEnv,
    ),
    runTests(
      'Navegador que escribe (copia local)',
      ['npx', 'playwright', 'test', '-c', 'escribe/playwright.config.mjs', ...(ONLY ? ['-g', ONLY, '--pass-with-no-tests'] : [])],
      testEnv,
    ),
  ]
  ok = results.every(Boolean)
} catch (err) {
  console.error(`\n✗ ${err.message}`)
} finally {
  if (!interrupted) {
    console.log('\n4. Apagando y borrando la copia…')
    await cleanup()
  }
}

spawnSync(process.execPath, ['report.mjs', 'escribe'], { cwd: QA_DIR, stdio: 'inherit' })
console.log(`\nReporte: ${join(REPORT, 'escribe.html')}`)
process.exit(ok ? 0 : 1)
