// Lo que hace cada persona simulada en k6, con el ritmo de qa/escala/jornada.mjs (ya probado con la misma semilla):
// entra una vez (y otra vez a las 7,5 h, el pase dura 8), manda el «sigo aquí» cada 30 s como la app, y repite lo
// suyo con sus pausas. Nunca escribe la clave ni el pase en el registro.
import http from 'k6/http'
import { sleep } from 'k6'
import exec from 'k6/execution'
import { Counter } from 'k6/metrics'
import { ACCIONES, armarReparto, cuentasDisponibles, etapaDelQuiebre, horaDelAguante, MEZCLAS, quienEs } from './escenarios.js'

export const errores5xx = new Counter('errores_5xx')
export const conflictos409 = new Counter('conflictos_409')
export const frenados429 = new Counter('frenados_429')

const RELOGIN_MS = 7.5 * 3600 * 1000
const LATIDO_MS = 30_000

// Lo de este escenario (lo pone carga.js al cargar)
const C = { api: '', clave: '', nombre: '', ritmo: 1, corrida: '5', mezcla: null, reparto: null, cuentas: null, niveles: [] }
export function configurar({ api, clave, nombre, ritmo, corrida, mezcla, env, niveles }) {
  Object.assign(C, { api: api.replace(/\/$/, ''), clave, nombre, ritmo, corrida, niveles })
  C.mezcla = MEZCLAS[mezcla]
  C.reparto = armarReparto(C.mezcla)
  C.cuentas = cuentasDisponibles(env)
}

// Lo de esta persona simulada (cada VU de k6 tiene su copia)
const yo = { rol: null, cuenta: 0, token: null, entro: 0, latido: 0, n: 0, d: {} }

function etiquetasDeTiempo() {
  const ms = exec.instance.currentTestRunDuration
  if (C.nombre === 'quiebre') return { etapa: etapaDelQuiebre(ms, C.niveles) }
  if (C.nombre === 'aguante') return { hora: horaDelAguante(ms) }
  return {}
}

function pedir(metodo, ruta, cuerpo, accion) {
  const tags = { accion, tipo: ACCIONES[accion][1], name: accion, ...etiquetasDeTiempo() }
  const headers = { 'content-type': 'application/json' }
  if (yo.token) headers.authorization = `Bearer ${yo.token}`
  const r = http.request(metodo, C.api + ruta, cuerpo == null ? null : JSON.stringify(cuerpo), { headers, tags, timeout: '60s' })
  if (r.status === 0 || r.status >= 500) errores5xx.add(1, tags)
  else if (r.status === 409) conflictos409.add(1, tags)
  else if (r.status === 429) frenados429.add(1, tags)
  return r
}
function datos(r) {
  if (r.status < 200 || r.status >= 300) return null
  try {
    return r.json()
  } catch {
    return null
  }
}

function latir() {
  if (!yo.token || Date.now() - yo.latido < LATIDO_MS) return
  yo.latido = Date.now()
  const donde = yo.rol === 'pedagogo' ? { lat: 10.98 + Math.random() / 100, lng: -74.8 + Math.random() / 100 } : {}
  pedir('PATCH', '/users/heartbeat', donde, 'latido')
}

// Una pausa entre a y b segundos (por el ritmo del escenario), sin dejar de mandar el «sigo aquí»
function pausa(a, b) {
  let s = (a + Math.random() * (b - a)) * C.ritmo
  while (s > 0) {
    const t = Math.min(s, 5)
    sleep(t)
    s -= t
    latir()
  }
}

const dos = (n) => String(n).padStart(2, '0')
const tres = (n) => String(n).padStart(3, '0')
const cuatro = (n) => String(n).padStart(4, '0')
const escoger = (lista) => lista[Math.floor(Math.random() * lista.length)]
const NOMBRES = ['MARIA', 'JOSE', 'LUZ', 'CARLOS', 'ANA', 'LUIS', 'SANDRA', 'JORGE', 'PAOLA', 'ANDRES']
const APELLIDOS = ['GOMEZ', 'PEREZ', 'RUIZ', 'DIAZ', 'TORRES', 'ROJAS', 'MEJIA', 'CASTRO', 'VARGAS', 'ORTIZ']
const persona = (cedula) => ({
  cedula,
  firstName: escoger(NOMBRES),
  lastName: `${escoger(APELLIDOS)} ${escoger(APELLIDOS)}`,
  phone: `3${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
  address: `CALLE ${Math.ceil(Math.random() * 90)} # ${Math.ceil(Math.random() * 60)}-${Math.ceil(Math.random() * 99)}`,
  neighborhood: 'EL PRADO',
  municipality: 'BARRANQUILLA',
})
// Cédulas nuevas: 2 + corrida (4–9) + persona simulada (4) + número (4). Las de la semilla empiezan con 20–23.
const nuevaCedula = () => `2${C.corrida}${cuatro(exec.vu.idInTest % 10000)}${cuatro(++yo.n % 10000)}`

const USUARIO = {
  digitador: (c) => `carga.dig.${dos(c)}`,
  coordinador: (c) => `carga.coord.${tres(c)}`,
  verificador: (c) => `carga.ver.${dos(c)}`,
  llamador: (c) => `carga.llam.${dos(c)}`,
  lider: (c) => `carga.lider.${cuatro(c)}`,
  pedagogo: (c) => `carga.ped.${dos(c)}`,
  admin: (c) => `carga.admin${c}`,
}

function entrar() {
  yo.token = null
  const r = pedir('POST', '/auth/login', { username: USUARIO[yo.rol](yo.cuenta), password: C.clave }, 'entrar')
  const d = datos(r)
  if (!d?.access_token) return false
  yo.token = d.access_token
  yo.entro = Date.now()
  yo.latido = Date.now()
  return true
}

// ---- Al abrir la app (después de entrar) y cada vuelta de cada rol ----

const ABRIR = {
  digitador() {
    pedir('GET', '/digitizer/me', null, 'dig_abrir')
    const d = datos(pedir('GET', '/digitizer/leaders', null, 'dig_lideres'))
    const lista = Array.isArray(d) ? d : (d?.leaders ?? [])
    yo.d.lideres = lista.map((l) => l.cedula ?? l.personCedula).filter(Boolean)
  },
  coordinador() {
    pedir('GET', '/coordinator-digit/me', null, 'coord_abrir')
    pedir('GET', '/activities/mine', null, 'coord_actividades')
    const d = datos(pedir('GET', '/coordinator-digit/leaders', null, 'coord_lideres'))
    yo.d.lideres = (Array.isArray(d) ? d : []).map((l) => l.cedula).filter(Boolean)
  },
  verificador() {
    pedir('GET', '/coordinator-verify', null, 'ver_abrir')
  },
  llamador() {
    pedir('GET', '/calls/my-assignments', null, 'llam_abrir')
    pedir('GET', '/calls/affiliates/filter-options', null, 'llam_filtros')
  },
  lider() {},
  pedagogo() {
    pedir('GET', '/activities/mine', null, 'ped_actividades')
  },
  admin() {
    if ((yo.cuenta - 1) % 3 === 0) {
      const d = datos(pedir('GET', '/coordinator-access', null, 'adm_coordinadores'))
      yo.d.coordinadores = (d?.coordinators ?? []).map((c) => c.cedula)
    }
  },
}

const VUELTA = {
  digitador() {
    pausa(30, 60)
    if (!yo.d.lideres?.length) return
    const lider = escoger(yo.d.lideres)
    const cedula = nuevaCedula()
    pedir('GET', `/digitizer/check?kind=affiliate&cedula=${cedula}&parent=${lider}`, null, 'dig_revisar')
    pedir('POST', '/digitizer/affiliates', { ...persona(cedula), leaderCedula: lider }, 'dig_guardar')
    if (yo.n % 10 === 0) pedir('GET', `/digitizer/leaders/${lider}/entries`, null, 'dig_planilla')
  },
  coordinador() {
    pausa(60, 120)
    if (!yo.d.lideres?.length) return
    const lider = escoger(yo.d.lideres)
    const cedula = nuevaCedula()
    pedir('GET', `/coordinator-digit/check?cedula=${cedula}&leader=${lider}`, null, 'coord_revisar')
    pedir('POST', '/coordinator-digit/affiliates', { ...persona(cedula), leaderCedula: lider }, 'coord_guardar')
    if (yo.n % 8 === 0) pedir('GET', `/coordinator-digit/leaders/${lider}/drafts`, null, 'coord_lider')
    if (yo.n % 10 === 3) pedir('GET', `/coordinator-digit/search?q=${escoger(NOMBRES)}`, null, 'coord_buscar')
    if (yo.n % 6 === 5) {
      const devueltos = datos(pedir('GET', '/coordinator-digit/returned', null, 'coord_devuelto')) ?? []
      const d = Array.isArray(devueltos) ? devueltos[0] : null
      if (d?.id)
        pedir(
          'PATCH',
          `/coordinator-digit/drafts/${d.id}`,
          { firstName: d.firstName, lastName: d.lastName, phone: persona('1').phone, address: d.address ?? 'CALLE 1 # 1-1' },
          'coord_corregir',
        )
    }
  },
  verificador() {
    pausa(10, 20)
    yo.n += 1
    if (yo.n % 15 === 0) pedir('GET', '/coordinator-verify/pending', null, 'ver_tabla')
    const sig = datos(pedir('GET', '/coordinator-verify/next', null, 'ver_siguiente'))
    const id = sig?.id ?? sig?.record?.id
    if (!id) return
    const azar = Math.random()
    if (azar < 0.1) pedir('POST', '/coordinator-verify/return', { ids: [id], fields: ['phone'] }, 'ver_devolver')
    else if (azar < 0.15)
      pedir('POST', `/coordinator-verify/drafts/${id}`, { decision: 'rejected', reason: 'other', note: 'prueba de carga' }, 'ver_no_entra')
    else {
      const r = pedir('POST', `/coordinator-verify/drafts/${id}`, { decision: 'ok' }, 'ver_entra')
      if (r.status === 200 || r.status === 201) yo.d.ultimo = id
    }
    if (yo.n % 50 === 0 && yo.d.ultimo) pedir('POST', `/coordinator-verify/drafts/${yo.d.ultimo}/undo`, null, 'ver_deshacer')
  },
  llamador() {
    pausa(20, 40)
    const pag = datos(pedir('GET', `/calls/affiliates/page?limit=50&offset=${Math.floor(Math.random() * 5) * 50}`, null, 'llam_lista'))
    const filas = pag?.rows ?? pag?.items ?? pag?.affiliates ?? []
    if (!filas.length) return
    const quien = escoger(filas)
    const cedula = quien.cedula ?? quien.personCedula
    pedir('GET', `/calls/affiliates/${cedula}/history`, null, 'llam_historial')
    pedir(
      'POST',
      '/calls',
      { personCedula: cedula, result: escoger(['no_contesta', 'confirmado', 'buzon', 'volver_a_llamar']) },
      'llam_registrar',
    )
  },
  lider() {
    pedir('GET', `/affiliates/by-leader/${2100000000 + yo.cuenta}`, null, 'lider_afiliados')
    pausa(180, 360)
  },
  pedagogo() {
    pedir('GET', '/pedagogy/my-leaders', null, 'ped_lideres')
    pausa(120, 240)
  },
  admin() {
    const tipo = (yo.cuenta - 1) % 3
    yo.n += 1
    if (tipo === 0) {
      // Coordinadores: lo de cada 30 s y el calendario de alguno
      pausa(30, 30)
      pedir('GET', '/coordinator-access/presence', null, 'adm_presencia')
      if (yo.n % 2 === 0 && yo.d.coordinadores?.length)
        pedir('GET', `/coordinator-access/${escoger(yo.d.coordinadores)}/activity`, null, 'adm_calendario_coord')
      if (yo.n % 4 === 0) pedir('GET', '/coordinator-access', null, 'adm_coordinadores')
    } else if (tipo === 1) {
      // Digitadores y planillas: el equipo, el calendario de alguno e integrar
      const equipo = datos(pedir('GET', '/digitizers', null, 'adm_equipo_dig'))
      const digs = (equipo?.digitizers ?? []).map((d) => d.personCedula)
      if (digs.length) pedir('GET', `/digitizers/${escoger(digs)}/activity`, null, 'adm_calendario_dig')
      const origen = yo.n % 2 ? 'digitizers' : 'coordinators'
      const planillas = datos(pedir('GET', `/digitizers/sheets?status=open&source=${origen}`, null, 'adm_planillas'))
      const lista = Array.isArray(planillas) ? planillas : (planillas?.sheets ?? [])
      for (const s of lista.slice(0, 3)) pedir('POST', `/digitizers/sheets/${s.id}/integrate`, null, 'adm_integrar')
      pausa(60, 120)
    } else {
      // Informes, Organización y Exportar (lo pesado)
      pedir('GET', '/affiliates/report-data?v=2', null, 'adm_informes')
      pedir('GET', '/affiliates/counts-by-leader', null, 'adm_organizacion')
      pedir('GET', '/affiliates/page?limit=50&offset=0', null, 'adm_afiliados')
      pausa(180, 300)
    }
  },
}

// Cada 5 minutos, una línea en el registro para saber que va (la escribe la persona simulada 1)
let avisadoEn = 0
function avance() {
  if (exec.vu.idInTest !== 1 || Date.now() - avisadoEn < 5 * 60_000) return
  avisadoEn = Date.now()
  const min = Math.round(exec.instance.currentTestRunDuration / 60_000)
  console.log(`… ${min} min · ${exec.instance.vusActive} personas conectadas`)
}

// Una vuelta de esta persona simulada (la función que repite k6)
export function unaVuelta() {
  if (!yo.rol) Object.assign(yo, quienEs(exec.vu.idInTest, C.reparto, C.mezcla, C.cuentas))
  avance()
  if (!yo.token || Date.now() - yo.entro > RELOGIN_MS) {
    yo.d = {}
    if (!entrar()) {
      pausa(5, 15)
      return
    }
    ABRIR[yo.rol]()
  }
  VUELTA[yo.rol]()
}
