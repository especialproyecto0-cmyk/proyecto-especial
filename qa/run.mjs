import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { API_URL, APP_URL, QA_DIR } from './lib/env.mjs'
import { superadminLogin } from './lib/api.mjs'

// QA completo con un solo comando: pruebas unitarias de la app y del servidor
// (con la de seguridad de rutas), pruebas de la API y recorrido en el
// navegador. Al final arma report/index.html.
//
//   npm run qa                 todo
//   npm run qa -- unit         solo las unitarias (no necesitan servidor)
//   npm run qa -- api e2e      solo API y navegador
//   npm run qa -- escribe      la QA QUE ESCRIBE, aparte: solo local, sobre una copia de la base de
//                              prueba que se borra al final (ver escribe/run.mjs)

const only = process.argv.slice(2)
if (only.includes('escribe')) {
  if (only.length > 1) {
    console.error('«escribe» va solo: npm run qa -- escribe')
    process.exit(2)
  }
  await import('./escribe/run.mjs')
}
const want = (k) => only.length === 0 || only.includes(k)
const REPORT = join(QA_DIR, 'report')
mkdirSync(REPORT, { recursive: true })

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
    return res.status < 500
  } catch {
    return false
  }
}

function run(name, cwd, cmd, args, outputFile) {
  if (outputFile) rmSync(join(REPORT, outputFile), { force: true })
  console.log(`\n━━ ${name} ━━`)
  const started = Date.now()
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })
  const ok = r.status === 0
  console.log(`${ok ? '✓' : '✗'} ${name} (${((Date.now() - started) / 1000).toFixed(0)} s)`)
  return ok
}

const results = []
if (want('unit')) {
  results.push(
    run(
      'Unitarias de la app',
      join(QA_DIR, '..', 'frontend-eve'),
      'npx',
      ['vitest', 'run', '--reporter=dot', '--reporter=json', `--outputFile.json=${join(REPORT, 'unit-front.json')}`],
      'unit-front.json',
    ),
  )
  results.push(
    run(
      'Unitarias y seguridad del servidor',
      join(QA_DIR, '..', 'backend-eve'),
      'npx',
      ['vitest', 'run', '--reporter=dot', '--reporter=json', `--outputFile.json=${join(REPORT, 'unit-back.json')}`],
      'unit-back.json',
    ),
  )
}

const apiUp = await reachable(`${API_URL}/`)
const appUp = await reachable(APP_URL)

// El Super Admin entra una sola vez (contraseña y código de su app) y las
// pruebas de la API y del navegador usan esa sesión: un código no vale dos veces
if (apiUp && (want('api') || want('e2e')) && !process.env.QA_SUPERADMIN_SESSION) {
  try {
    const s = await superadminLogin()
    if (s) process.env.QA_SUPERADMIN_SESSION = JSON.stringify(s)
  } catch (err) {
    console.log(`\n✗ ${err.message}`)
  }
}
if (want('api')) {
  if (!apiUp) console.log(`\n✗ La API no responde en ${API_URL} — se saltan las pruebas de la API`)
  else
    results.push(
      run(
        'API (solo consultas)',
        QA_DIR,
        'node',
        [
          '--test',
          '--test-concurrency=1',
          '--test-reporter=dot',
          '--test-reporter-destination=stdout',
          '--test-reporter=junit',
          `--test-reporter-destination=${join(REPORT, 'api.xml')}`,
          'api/*.test.mjs',
        ],
        'api.xml',
      ),
    )
}
if (want('e2e')) {
  if (!apiUp || !appUp) console.log(`\n✗ La app (${APP_URL}) o la API (${API_URL}) no responden — se salta el recorrido en el navegador`)
  else results.push(run('Recorrido en el navegador (computador y celular)', QA_DIR, 'npx', ['playwright', 'test'], 'e2e.json'))
}

run('Reporte', QA_DIR, 'node', ['report.mjs'])
console.log(`\nReporte: ${join(REPORT, 'index.html')}`)
process.exit(results.every(Boolean) ? 0 : 1)
