// Prueba de carga de EVE con k6. TAREA dice el escenario: humo, jornada, pico, quiebre o aguante (ver ../README.md).
// Solo corre contra una campaña de carga inventada («CARGA…», CARGA_CAMPANA), con CARGA_CONFIRMO y la clave de las
// cuentas carga.* en QA_CARGA_CLAVE. Antes de empezar entra con carga.admin1 y revisa que la campaña sea esa.
import http from 'k6/http'
import exec from 'k6/execution'
import { revisarCampana, revisarVariables } from '../lib/guardas.js'
import { corridaDe, escenario, nivelesDelQuiebre, umbrales } from './escenarios.js'
import { configurar, unaVuelta } from './roles.js'
import { resumen } from './resumen.js'

const NOMBRE = String(__ENV.TAREA ?? '').trim()
const malas = revisarVariables(__ENV)
if (malas.length) throw new Error(`No corre. Falta o está mal: ${malas.join('; ')}`)
const ESC = escenario(NOMBRE, __ENV)
const API = __ENV.CARGA_DESTINO.replace(/\/$/, '')

configurar({
  api: API,
  clave: __ENV.QA_CARGA_CLAVE,
  nombre: NOMBRE,
  ritmo: Number(__ENV.RITMO) > 0 ? Number(__ENV.RITMO) : ESC.ritmo,
  corrida: corridaDe(NOMBRE, __ENV),
  mezcla: ESC.mezcla,
  env: __ENV,
  niveles: nivelesDelQuiebre(__ENV),
})

// 409 (ya existe, ya la tomó otro) no es una falla del servidor: se cuenta aparte
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 409))

export const options = {
  scenarios: {
    gente: { executor: 'ramping-vus', startVUs: 0, stages: ESC.etapas, gracefulRampDown: '30s', gracefulStop: '30s', exec: 'persona' },
  },
  thresholds: umbrales(NOMBRE, __ENV),
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
  setupTimeout: '60s',
  userAgent: 'eve-carga-k6',
}

export function setup() {
  const r = http.post(`${API}/auth/login`, JSON.stringify({ username: 'carga.admin1', password: __ENV.QA_CARGA_CLAVE }), {
    headers: { 'content-type': 'application/json' },
    tags: { accion: 'revisar_campana', name: 'revisar_campana' },
  })
  let campana = null
  try {
    campana = r.json()?.user?.campaign ?? null
  } catch {
    campana = null
  }
  const motivo = r.status >= 300 ? `carga.admin1 no pudo entrar (HTTP ${r.status})` : revisarCampana(campana, __ENV.CARGA_CAMPANA)
  if (motivo) exec.test.abort(`No corre: ${motivo}`)
  console.log(`Campaña de carga ${campana.id} («${campana.name}»): ${NOMBRE}, ${ESC.etapas.length} etapas.`)
  return {}
}

export function persona() {
  unaVuelta()
}

export function handleSummary(data) {
  return { stdout: resumen(data, NOMBRE, __ENV) }
}
