// Chequeo de escala de las pantallas (docs/contexto.md, punto 59). Abre cada pantalla de cada rol con la base
// grande (287 mil afiliados: la de qa/escala/jornada-base.sql, cuentas carga.*), en computador y en un celular con
// el procesador 4 veces más lento, y avisa si alguna tarda o pesa de más, pinta demasiados elementos, se queda
// pegada, queda en blanco («No se pudo abrir esta pantalla») o tiene errores. Después baja los Excel grandes mientras
// otro sigue usando EVE, y mide cuánto esperan los demás. Se corre antes de subir a main (ver CLAUDE.md).
//
// Solo mira: entra con las cuentas carga.* y no guarda datos. Como con cualquier uso, en esa base de prueba quedan
// las entradas, la hora de conexión y las dos descargas en el Historial. Solo contra un servidor y pantallas locales.
//
//   cd qa && QA_CARGA_CLAVE=… npm run escala:pantallas
//   QA_ESCALA_SOLO=informes,mapa npm run escala:pantallas     (solo esas pantallas; «descargas» para los Excel)
//
// Sale con 1 si algo queda en «falla»; los «aviso» se miran pero no frenan la subida.
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const API = (process.env.QA_API_URL || 'http://localhost:3000').replace(/\/$/, '')
const APP = (process.env.QA_APP_URL || 'http://localhost:5173').replace(/\/$/, '')
const PASS = process.env.QA_CARGA_CLAVE ?? ''
const ONLY = (process.env.QA_ESCALA_SOLO ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const REPORT = new URL('../report/', import.meta.url).pathname
const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
if (!isLocal(API) || !isLocal(APP) || !PASS) {
  console.error(
    'El chequeo de escala va solo contra la API y las pantallas en localhost, y necesita QA_CARGA_CLAVE (la clave de las cuentas carga.*).',
  )
  process.exit(2)
}

// Hasta dónde está bien. «aviso»: mirarlo; «falla»: no se sube así.
export const LIMITS = {
  computador: { aviso: 3_000, falla: 6_000 },
  celular: { aviso: 5_000, falla: 10_000 },
  kb: { aviso: 2_000, falla: 5_000 },
  elementos: { aviso: 6_000, falla: 10_000 },
  // Lo más largo que la pantalla se queda pegada (no responde a toques ni a teclas) mientras abre
  pegadaComputador: { aviso: 1_000, falla: 3_000 },
  pegadaCelular: { aviso: 2_000, falla: 6_000 },
  // Los Excel grandes: cuánto esperan los demás mientras se arman, y cuánto tardan
  esperaDemas: { aviso: 300, falla: 2_000 },
  excel: { aviso: 30_000, falla: 120_000 },
}
const MIN_AFFILIATES = 200_000

// Todas las del menú del Admin, con sus pestañas. Las que solo salen a veces (Verificación, Del Visor) no
// están: en la base grande no aparecen. Afiliados eliminados (punto 77) sí: está siempre.
const ADMIN = [
  ['inicio', '#/inicio'],
  ['org-grupos', '#/organizacion/grupos'],
  ['org-coordinadores', '#/organizacion/coordinadores'],
  ['org-lideres', '#/organizacion/lideres'],
  ['org-afiliados', '#/organizacion/afiliados'],
  ['buscar', '#/buscar'],
  ['cargas', '#/cargas/exportar'],
  ['digitadores', '#/digitadores'],
  // Punto 91: los líderes que digitan (todos los líderes de la campaña, de a 50, con lo que digitó cada uno)
  ['digitadores-lideres', '#/digitadores?pestana=lideres'],
  ['fotos', '#/fotos'],
  ['censo', '#/censo'],
  ['comparar', '#/comparar'],
  ['afiliados-eliminados', '#/afiliados-eliminados'],
  ['informes', '#/informes'],
  // Cada informe (frontend utils/reportCatalog.js)
  ['informe-totales-campana', '#/informes?informe=totales-campana'],
  ['informe-consolidado', '#/informes?informe=consolidado'],
  ['informe-resumen-general', '#/informes?informe=resumen-general'],
  ['informe-totales-por-coordinador', '#/informes?informe=totales-por-coordinador'],
  ['informe-por-coordinador', '#/informes?informe=por-coordinador'],
  ['informe-general-por-coordinador', '#/informes?informe=general-por-coordinador'],
  ['informe-distribucion-por-puesto', '#/informes?informe=distribucion-por-puesto'],
  ['informe-coordinador-por-localidad', '#/informes?informe=coordinador-por-localidad'],
  ['informe-donde-vota', '#/informes?informe=donde-vota'],
  ['informe-general-de-afiliados', '#/informes?informe=general-de-afiliados'],
  ['informe-por-lider', '#/informes?informe=por-lider'],
  ['informe-planillas', '#/informes?informe=planillas'],
  ['informe-fichas', '#/informes?informe=fichas'],
  ['informe-directorio', '#/informes?informe=directorio'],
  ['informe-cumpleanos-y-edades', '#/informes?informe=cumpleanos-y-edades'],
  ['informe-credenciales', '#/informes?informe=credenciales'],
  ['informe-cruces', '#/informes?informe=cruces'],
  ['informe-no-encontrados', '#/informes?informe=no-encontrados'],
  ['graficas', '#/graficas'],
  ['pedagogia-lideres', '#/pedagogia/lideres'],
  ['pedagogia-afiliados', '#/pedagogia/afiliados'],
  // Actividades (punto 64): la base grande las trae con escala/actividades-base.sql (la 1 abierta, 2.100 entregadas)
  ['actividades', '#/actividades'],
  ['actividad-coordinadores', '#/actividades?actividad=1'],
  ['actividad-quien', '#/actividades?actividad=1&vista=quien'],
  ['actividad-lideres', '#/actividades?actividad=1&vista=lideres'],
  // Punto 87: la de coordinadores (los 300, «Repartir» de a 50) y la ficha de un coordinador con la suya
  ['actividad-repartir', '#/actividades?actividad=3'],
  ['ficha-coordinador', '#/actividades?ficha=2000000001'],
  // La ficha de un líder: también sus actividades y las fotos de las entregas
  ['ficha-lider', '#/actividades?ficha=2100000001'],
  ['llamadas', '#/llamadas'],
  ['transporte-puntos', '#/transporte/puntos'],
  ['transporte-coordinadores', '#/transporte/por-coordinador'],
  ['transporte-recomendados', '#/transporte/recomendados'],
  ['transporte-dia', '#/transporte/el-dia'],
  ['transporte-distancia', '#/transporte/distancia'],
  ['transporte-puestos', '#/transporte/puestos'],
  ['mapa', '#/mapa'],
  ['libreta-visor', '#/libreta-visor'],
  ['credenciales', '#/credenciales'],
  ['configuracion', '#/configuracion'],
  ['historial', '#/historial'],
]
// En el celular, las del Admin que más pesan
const ADMIN_PHONE = [
  'inicio',
  'org-afiliados',
  'buscar',
  'fotos',
  'digitadores-lideres',
  'afiliados-eliminados',
  'informe-consolidado',
  'informe-general-de-afiliados',
  // Los informes que se aligeraron en el punto 68 (bajan solo sus columnas, de a 50 con «Ver más»)
  'informe-resumen-general',
  'informe-totales-por-coordinador',
  'informe-por-coordinador',
  'informe-distribucion-por-puesto',
  'informe-coordinador-por-localidad',
  'informe-donde-vota',
  'informe-por-lider',
  'informe-planillas',
  // Los listados que ahora traen solo lo marcado (punto 68, parte 3)
  'informe-general-por-coordinador',
  'informe-no-encontrados',
  'informe-cumpleanos-y-edades',
  'graficas',
  'llamadas',
  'transporte-recomendados',
  'transporte-dia',
  'mapa',
  'credenciales',
  'actividad-coordinadores',
  'actividad-lideres',
  'actividad-repartir',
  'pedagogia-lideres',
  'ficha-lider',
]
// La gente de campo, en el celular
const FIELD = [
  // El coordinador de la base grande (10 líderes, 1.317 afiliados) no tiene foto: «Digitar» le pide la foto primero, y
  // «No entraron» y «Transporte» (apagados en esa base) llevan ahí mismo. Por eso solo estas dos.
  ['coordinador-lideres', 'carga.coord.001', '#/mis-lideres'],
  ['coordinador-digitar', 'carga.coord.001', '#/digitar'],
  ['lider', 'carga.lider.0001', '#/'],
  // Punto 91: el líder con permiso para digitar su propia gente. En la base grande nadie lo tiene: se mide si se le
  // prendió antes (Admin › Digitadores › «Líderes que digitan»); si no, se salta.
  ['lider-afiliados', 'carga.lider.0001', '#/mis-afiliados', 'digita'],
  ['lider-digitar', 'carga.lider.0001', '#/digitar', 'digita'],
  ['digitador', 'carga.dig.01', '#/'],
  ['verificador', 'carga.ver.01', '#/'],
  ['llamador', 'carga.llam.01', '#/'],
  ['pedagogo', 'carga.ped.01', '#/'],
  // Actividades en el celular (punto 64): sus líderes de la abierta, todos de una vez (el coordinador 10, el pedagogo 200).
  // Punto 87: el coordinador también ve «Para ti» (el kit); un pedagogo con «Solo Visitas» al que le repartieron 15
  // coordinadores en el kit ve solo esa actividad.
  ['coordinador-actividades', 'carga.coord.001', '#/actividades'],
  ['pedagogo-actividades', 'carga.ped.01', '#/actividades'],
  ['pedagogo-solo-kit', 'carga.ped.02', '#/actividades'],
]
const DESK = { width: 1366, height: 900 }
const PHONE = { width: 390, height: 844 }
const want = (name) => ONLY.length === 0 || ONLY.includes(name)

async function login(username) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: PASS }),
  })
  const data = await res.json().catch(() => ({}))
  if (!data.access_token) throw new Error(`No entró ${username} (HTTP ${res.status}). ¿Está el servidor sobre la base grande?`)
  return data
}

const level = (value, limit) => (value > limit.falla ? 'falla' : value > limit.aviso ? 'aviso' : 'bien')
const worst = (...levels) => (levels.includes('falla') ? 'falla' : levels.includes('aviso') ? 'aviso' : 'bien')

// Los pedidos al servidor que cuentan. Los canales en vivo (Transporte › El día y el encargado de punto: …/stream)
// quedan abiertos mientras la pantalla está abierta: no se esperan.
const live = (r) => /\/stream(\?|$)/.test(new URL(r.url()).pathname)
const fromApi = (r) => r.url().startsWith(API) && !live(r)
// Se espera todo lo que pide la pantalla (también su código y sus imágenes), menos los canales en vivo
const waited = (r) => /^https?:/.test(r.url()) && !live(r)
const BUSY = /^Cargando|Preparando…|Consultando\.\.\./

// Abre una pantalla y espera a que deje de pedir datos (1,5 s sin pedidos al servidor; hasta 60 s)
async function measure(browser, session, role, screen, hash, phone) {
  // Con la ubicación permitida: el pedagogo la necesita para abrir su panel (si no, se mediría el aviso de la ubicación)
  const context = await browser.newContext({
    viewport: phone ? PHONE : DESK,
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    permissions: ['geolocation'],
    geolocation: { latitude: 10.9685, longitude: -74.7813 },
  })
  await context.addInitScript(
    ([token, user]) => {
      if (!sessionStorage.getItem('qa-set')) {
        localStorage.setItem('token', token)
        localStorage.setItem('user', JSON.stringify(user))
        sessionStorage.setItem('qa-set', '1')
      }
    },
    [session.access_token, session.user],
  )
  // Cuánto se queda pegada: las tareas largas del navegador (más de 50 ms sin poder atender a la persona)
  await context.addInitScript(() => {
    window.__qaPegada = 0
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__qaPegada = Math.max(window.__qaPegada, e.duration)
      }).observe({ type: 'longtask', buffered: true })
    } catch {
      // sin el observador: no se mide
    }
  })
  const page = await context.newPage()
  if (phone) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().split('\n')[0]))
  let inflight = 0
  let lastChange = Date.now()
  let bytes = 0
  let requests = 0
  const failed = []
  page.on('request', (r) => {
    if (!waited(r)) return
    inflight++
    if (fromApi(r)) requests++
    lastChange = Date.now()
  })
  const done = async (r, broken) => {
    if (!waited(r)) return
    inflight = Math.max(0, inflight - 1)
    lastChange = Date.now()
    if (!fromApi(r)) return
    const res = broken ? null : await r.response().catch(() => null)
    const status = res?.status() ?? 0
    if (broken || status >= 400) failed.push(`${status || 'falló'} ${new URL(r.url()).pathname.replace(/\d{5,}/g, '…')}`)
    try {
      bytes += broken ? 0 : (await r.sizes()).responseBodySize
    } catch {
      // sin tamaño (cancelado): no suma
    }
  }
  page.on('requestfinished', (r) => done(r, false))
  page.on('requestfailed', (r) => done(r, true))
  // Lista: nada pendiente hace 1,5 s y ningún «Cargando…» ni ruedita a la vista (hasta 60 s). En el celular lento,
  // entre la sesión y el código de la pantalla puede pasar más de 1,5 s sin pedir datos: por eso se miran las dos.
  const t0 = Date.now()
  await page.goto(`${APP}/${hash}`)
  while (Date.now() - t0 < 60_000) {
    await page.waitForTimeout(250)
    if (inflight > 0 || Date.now() - lastChange < 1500 || requests === 0) continue
    const busy = await page
      .getByText(BUSY)
      .or(page.locator('.animate-spin'))
      .first()
      .isVisible()
      .catch(() => false)
    if (!busy) break
    lastChange = Date.now()
  }
  const ms = Math.max(0, lastChange - t0)
  const nodes = await page.evaluate(() => document.querySelectorAll('*').length).catch(() => -1)
  const stuck = Math.round(await page.evaluate(() => window.__qaPegada ?? 0).catch(() => 0))
  // En blanco: el aviso de pantalla caída, o casi sin texto (pocos elementos no basta: el inicio del pedagogo tiene 43)
  const text = await page.evaluate(() => document.body?.innerText.trim().length ?? 0).catch(() => 0)
  const blank = (await page.getByText(/No se pudo abrir esta pantalla|No se pudo cargar|Algo salió mal/).count()) > 0 || text < 20
  await context.close()
  const kb = Math.round(bytes / 1024)
  const checks = {
    tiempo: level(ms, phone ? LIMITS.celular : LIMITS.computador),
    peso: level(kb, LIMITS.kb),
    elementos: level(nodes, LIMITS.elementos),
    pegada: level(stuck, phone ? LIMITS.pegadaCelular : LIMITS.pegadaComputador),
    sano: blank || errors.length || failed.length ? 'falla' : 'bien',
  }
  return {
    role,
    screen,
    where: phone ? 'celular 4×' : 'computador',
    ms,
    kb,
    nodes,
    stuck,
    blank,
    errors: [...new Set(errors)].slice(0, 3),
    failed: [...new Set(failed)].slice(0, 3),
    result: worst(...Object.values(checks)),
    checks,
  }
}

// Un Excel grande mientras otro entra a EVE una y otra vez: cuánto tarda, cuánto pesa y cuánto esperan los demás
async function download(token, other, label, path) {
  let stop = false
  const waits = []
  const ping = (async () => {
    while (!stop) {
      const t = performance.now()
      await fetch(`${API}/system/settings`, { headers: { authorization: `Bearer ${other}` } })
        .then((r) => r.arrayBuffer())
        .catch(() => null)
      waits.push(performance.now() - t)
      await new Promise((r) => setTimeout(r, 50))
    }
  })()
  const t0 = performance.now()
  let size = 0
  let status = 0
  try {
    const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } })
    status = res.status
    for await (const chunk of res.body) size += chunk.length
  } catch {
    status = status || 0
  }
  const ms = Math.round(performance.now() - t0)
  stop = true
  await ping
  waits.sort((a, b) => a - b)
  const p95 = Math.round(waits[Math.min(waits.length - 1, Math.floor(0.95 * waits.length))] ?? 0)
  const max = Math.round(waits.at(-1) ?? 0)
  const checks = {
    tiempo: level(ms, LIMITS.excel),
    esperaDemas: worst(level(p95, LIMITS.esperaDemas), max > LIMITS.esperaDemas.falla ? 'falla' : 'bien'),
    sano: status === 200 && size > 0 ? 'bien' : 'falla',
  }
  return { label, ms, mb: +(size / 1e6).toFixed(1), status, p95, max, result: worst(...Object.values(checks)), checks }
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`
const n = (v) => Number(v).toLocaleString('es-CO')

const browser = await chromium.launch()
const screens = []
const downloads = []
try {
  const admin = await login('carga.admin1')
  // ¿Es la base grande?
  const summary = await fetch(`${API}/affiliates/report-data?v=2&set=resumen`, {
    headers: { authorization: `Bearer ${admin.access_token}` },
  }).then((r) => r.json())
  const affiliates = summary?.rows?.length ?? 0
  if (affiliates < MIN_AFFILIATES) {
    console.error(`La base tiene ${n(affiliates)} afiliados: el chequeo de escala necesita la base grande (más de ${n(MIN_AFFILIATES)}).`)
    process.exit(2)
  }
  console.log(`Base grande: ${n(affiliates)} afiliados.\n`)

  for (const [screen, hash] of ADMIN) {
    if (!want(screen)) continue
    const row = await measure(browser, admin, 'admin', screen, hash, false)
    screens.push(row)
    console.log(line(row))
    if (ADMIN_PHONE.includes(screen)) {
      const cel = await measure(browser, admin, 'admin', screen, hash, true)
      screens.push(cel)
      console.log(line(cel))
    }
  }
  const sessions = {}
  for (const [name, user, hash, needs] of FIELD) {
    if (!want(name) && !want(name.split('-')[0])) continue
    sessions[user] ??= await login(user)
    if (needs === 'digita') {
      const me = await fetch(`${API}/coordinator-digit/me`, { headers: { authorization: `Bearer ${sessions[user].access_token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
      if (!me || me.digit === 'off') {
        console.log(`· ${name}: se salta (${user} no tiene permiso para digitar su propia gente)`)
        continue
      }
    }
    const [role, ...rest] = name.split('-')
    const row = await measure(browser, sessions[user], role, rest.join('-') || 'inicio', hash, true)
    screens.push(row)
    console.log(line(row))
  }
  if (want('descargas')) {
    const other = (await login('carga.admin1')).access_token
    for (const [label, path] of [
      ['Excel de afiliados del Mapa (todos)', '/map/export.xlsx'],
      ['Excel de Llamadas (todas)', '/calls/export.xlsx'],
      ['Excel de Afiliados eliminados (siguen eliminados)', '/affiliate-removals/export.xlsx?tab=siguen'],
    ]) {
      const row = await download(admin.access_token, other, label, path)
      downloads.push(row)
      console.log(
        `${mark(row.result)} ${label}: ${seconds(row.ms)} · ${row.mb} MB · los demás esperaron ${row.p95} ms (95 %), ${row.max} ms lo máximo${row.status === 200 ? '' : ` · HTTP ${row.status}`}`,
      )
    }
  }
} finally {
  await browser.close()
}

function mark(result) {
  return result === 'falla' ? '✗' : result === 'aviso' ? '!' : '✓'
}
function line(r) {
  const extra = [r.blank ? 'EN BLANCO' : '', ...r.errors.map((e) => `error: ${e}`), ...r.failed.map((f) => `pedido: ${f}`)].filter(Boolean)
  return `${mark(r.result)} ${r.role} · ${r.screen} (${r.where}): ${seconds(r.ms)} · ${n(r.kb)} KB · ${n(r.nodes)} elementos${r.stuck >= 500 ? ` · pegada ${seconds(r.stuck)}` : ''}${extra.length ? ` · ${extra.join(' · ')}` : ''}`
}

const all = [...screens, ...downloads]
const fails = all.filter((r) => r.result === 'falla')
const warns = all.filter((r) => r.result === 'aviso')
mkdirSync(REPORT, { recursive: true })
writeFileSync(join(REPORT, 'escala.json'), JSON.stringify({ at: new Date().toISOString(), limits: LIMITS, screens, downloads }, null, 1))
const md = [
  '# Chequeo de escala',
  '',
  `${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })} · ${fails.length} en falla · ${warns.length} con aviso · ${all.length} revisadas`,
  '',
  '| | Rol | Pantalla | Dónde | Tiempo | Pegada | Peso | Elementos | Notas |',
  '|---|---|---|---|---|---|---|---|---|',
  ...screens.map(
    (r) =>
      `| ${mark(r.result)} | ${r.role} | ${r.screen} | ${r.where} | ${seconds(r.ms)} | ${seconds(r.stuck)} | ${n(r.kb)} KB | ${n(r.nodes)} | ${[r.blank ? 'en blanco' : '', ...r.errors, ...r.failed].filter(Boolean).join('; ')} |`,
  ),
  '',
  ...(downloads.length
    ? [
        '| | Descarga | Tiempo | Peso | Los demás esperaron (95 %) | Lo máximo |',
        '|---|---|---|---|---|---|',
        ...downloads.map((r) => `| ${mark(r.result)} | ${r.label} | ${seconds(r.ms)} | ${r.mb} MB | ${r.p95} ms | ${r.max} ms |`),
      ]
    : []),
  '',
  `Límites: computador ${seconds(LIMITS.computador.aviso)}/${seconds(LIMITS.computador.falla)}, celular ${seconds(LIMITS.celular.aviso)}/${seconds(LIMITS.celular.falla)}, peso ${n(LIMITS.kb.aviso)}/${n(LIMITS.kb.falla)} KB, elementos ${n(LIMITS.elementos.aviso)}/${n(LIMITS.elementos.falla)}, pegada ${seconds(LIMITS.pegadaComputador.aviso)}/${seconds(LIMITS.pegadaComputador.falla)} en computador y ${seconds(LIMITS.pegadaCelular.aviso)}/${seconds(LIMITS.pegadaCelular.falla)} en celular (aviso/falla).`,
].join('\n')
writeFileSync(join(REPORT, 'escala.md'), md + '\n')
console.log(
  `\n${fails.length ? '✗' : '✓'} ${fails.length} en falla · ${warns.length} con aviso · ${all.length} revisadas. Reporte: qa/report/escala.md`,
)
process.exit(fails.length ? 1 : 0)
