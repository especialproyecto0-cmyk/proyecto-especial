// Los escenarios de carga: cuánta gente, de qué rol, cómo sube y qué se acepta. Sin dependencias de k6 (las pruebas
// de Node lo revisan). La gente imita a jornada.mjs (qa/escala), que ya se probó con la misma semilla.

// Cada acción: el texto del resumen y su tipo (entrar, latido, diario o pesado). Las «diario» son las que se
// miden contra el límite de cada escenario; las «pesado» (informes, integrar) se miran aparte.
export const ACCIONES = {
  entrar: ['Entrar', 'entrar'],
  latido: ['«Sigo aquí» (cada 30 s)', 'latido'],
  dig_abrir: ['Digitador: abrir', 'diario'],
  dig_lideres: ['Digitador: sus líderes', 'diario'],
  dig_revisar: ['Digitador: revisar cédula', 'diario'],
  dig_guardar: ['Digitador: guardar afiliado', 'diario'],
  dig_planilla: ['Digitador: ver su planilla', 'diario'],
  coord_abrir: ['Coordinador: abrir', 'diario'],
  coord_actividades: ['Coordinador: actividades', 'diario'],
  coord_lideres: ['Coordinador: sus líderes', 'diario'],
  coord_revisar: ['Coordinador: revisar cédula', 'diario'],
  coord_guardar: ['Coordinador: guardar afiliado', 'diario'],
  coord_lider: ['Coordinador: lo de un líder', 'diario'],
  coord_buscar: ['Coordinador: buscar', 'diario'],
  coord_devuelto: ['Coordinador: lo devuelto', 'diario'],
  coord_corregir: ['Coordinador: corregir lo devuelto', 'diario'],
  ver_abrir: ['Verificador: abrir', 'diario'],
  ver_tabla: ['Verificador: vista de tabla', 'diario'],
  ver_siguiente: ['Verificador: siguiente', 'diario'],
  ver_entra: ['Verificador: entra', 'diario'],
  ver_no_entra: ['Verificador: no entra', 'diario'],
  ver_devolver: ['Verificador: devolver', 'diario'],
  ver_deshacer: ['Verificador: deshacer', 'diario'],
  llam_abrir: ['Llamador: abrir', 'diario'],
  llam_filtros: ['Llamador: filtros', 'diario'],
  llam_lista: ['Llamador: lista por páginas', 'diario'],
  llam_historial: ['Llamador: historial', 'diario'],
  llam_registrar: ['Llamador: registrar llamada', 'diario'],
  lider_afiliados: ['Líder: sus afiliados', 'diario'],
  ped_lideres: ['Pedagogo: sus líderes', 'diario'],
  ped_actividades: ['Pedagogo: actividades', 'diario'],
  adm_presencia: ['Admin: en línea (cada 30 s)', 'diario'],
  adm_coordinadores: ['Admin: lista de coordinadores', 'diario'],
  adm_calendario_coord: ['Admin: calendario de un coordinador', 'diario'],
  adm_equipo_dig: ['Admin: equipo de digitadores', 'diario'],
  adm_calendario_dig: ['Admin: calendario de un digitador', 'diario'],
  adm_planillas: ['Admin: planillas por revisar', 'diario'],
  adm_afiliados: ['Admin: organización (afiliados)', 'diario'],
  adm_integrar: ['Admin: integrar planilla', 'pesado'],
  adm_informes: ['Admin: informes (tabla de todos)', 'pesado'],
  adm_organizacion: ['Admin: organización (cuántos por líder)', 'pesado'],
}

export const ROLES = ['digitador', 'coordinador', 'verificador', 'llamador', 'lider', 'pedagogo', 'admin']

// Cuántas personas de cada rol (normal = la jornada de 300 de qa/escala/jornada.mjs; pico = la mañana de elecciones)
export const MEZCLAS = {
  // Humo: uno de cada rol y los tres tipos de Admin (coordinadores, planillas e informes)
  humo: { digitador: 1, coordinador: 1, verificador: 1, llamador: 1, lider: 1, pedagogo: 1, admin: 3 },
  normal: { digitador: 15, coordinador: 60, verificador: 6, llamador: 12, lider: 200, pedagogo: 4, admin: 3 },
  pico: { digitador: 40, coordinador: 300, verificador: 15, llamador: 30, lider: 602, pedagogo: 10, admin: 3 },
}

// Las cuentas que trae la semilla (qa/escala/jornada-base.sql). Coordinadores: los 150 que digitan. Con más gente
// que cuentas, una cuenta se usa en dos sesiones (como alguien con el celular y el computador).
export function cuentasDisponibles(env = {}) {
  return {
    digitador: 40,
    coordinador: 150,
    verificador: 15,
    llamador: 30,
    lider: Number(env.CUENTAS_LIDER) || 1000,
    pedagogo: 10,
    admin: 3,
  }
}

// Un orden fijo y revuelto de los roles de la mezcla: a cualquier altura de la subida, la proporción se parece a la
// de la mezcla (si no, entrarían primero todos los digitadores)
function revolver(lista, semilla = 7) {
  let a = semilla >>> 0
  const azar = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = [...lista]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

// La persona simulada número vu (1, 2, 3…) → su rol y el número de su cuenta (1…). Dos personas con el mismo rol
// no comparten cuenta mientras alcancen las cuentas.
export function armarReparto(mezcla) {
  const lista = []
  for (const rol of ROLES) for (let i = 0; i < (mezcla[rol] ?? 0); i++) lista.push(rol)
  const orden = revolver(lista)
  const vez = []
  const cuenta = {}
  for (const rol of orden) {
    vez.push(cuenta[rol] ?? 0)
    cuenta[rol] = (cuenta[rol] ?? 0) + 1
  }
  return { orden, vez, total: orden.length }
}

export function quienEs(vu, reparto, mezcla, cuentas) {
  const p = vu - 1
  const i = p % reparto.total
  const rol = reparto.orden[i]
  const k = reparto.vez[i] + Math.floor(p / reparto.total) * mezcla[rol]
  return { rol, cuenta: (k % cuentas[rol]) + 1 }
}

const num = (x, porDefecto) => (Number(x) > 0 ? Number(x) : porDefecto)

// El segundo número de las cédulas nuevas: uno por escenario, para que repetir otro escenario no choque. Para repetir
// el mismo, CORRIDA con otro de 4 a 9 (las de la semilla empiezan con 20–23).
const CORRIDAS = { humo: '4', jornada: '5', pico: '6', quiebre: '7', aguante: '8' }
export function corridaDe(nombre, env = {}) {
  const c = String(env.CORRIDA ?? '').trim()
  if (c && !/^[4-9]$/.test(c)) throw new Error('CORRIDA debe ser un número del 4 al 9')
  return c || CORRIDAS[nombre] || '9'
}

// Los niveles del quiebre: desde, paso, hasta (gente)
export function nivelesDelQuiebre(env = {}) {
  const desde = num(env.QUIEBRE_DESDE, 200)
  const paso = num(env.QUIEBRE_PASO, 200)
  const hasta = num(env.QUIEBRE_HASTA, 3000)
  const niveles = []
  for (let n = desde; n <= hasta; n += paso) niveles.push(n)
  return niveles
}
export const QUIEBRE_SUBIDA_S = 30
export const QUIEBRE_QUIETO_S = 90

// El escenario → su configuración: mezcla, ritmo (1 = como la gente; menos = más rápido) y las etapas de k6
export function escenario(nombre, env = {}) {
  const subida = `${num(env.SUBIDA_MIN, 5)}m`
  switch (nombre) {
    case 'humo':
      return {
        mezcla: 'humo',
        ritmo: 0.1,
        etapas: [
          { duration: '10s', target: 9 },
          { duration: `${num(env.MINUTOS, 2)}m`, target: 9 },
        ],
      }
    case 'jornada': {
      const gente = num(env.GENTE, 300)
      return {
        mezcla: 'normal',
        ritmo: 1,
        etapas: [
          { duration: subida, target: gente },
          { duration: `${num(env.MINUTOS, 25)}m`, target: gente },
        ],
      }
    }
    case 'pico': {
      const gente = num(env.GENTE, 1000)
      return {
        mezcla: 'pico',
        ritmo: 1,
        etapas: [
          { duration: subida, target: gente },
          { duration: `${num(env.MINUTOS, 20)}m`, target: gente },
        ],
      }
    }
    case 'quiebre': {
      const etapas = []
      for (const n of nivelesDelQuiebre(env))
        etapas.push({ duration: `${QUIEBRE_SUBIDA_S}s`, target: n }, { duration: `${QUIEBRE_QUIETO_S}s`, target: n })
      return { mezcla: 'pico', ritmo: 1, etapas }
    }
    case 'aguante': {
      const gente = num(env.GENTE, 300)
      return {
        mezcla: 'normal',
        ritmo: 1,
        etapas: [
          { duration: subida, target: gente },
          { duration: `${num(env.HORAS, 8) * 60}m`, target: gente },
        ],
      }
    }
    default:
      throw new Error(`Escenario desconocido: ${nombre}`)
  }
}

// En el quiebre, en qué nivel va la prueba (o «subiendo» mientras sube al siguiente): así cada nivel se mide aparte
export function etapaDelQuiebre(ms, niveles) {
  const bloque = (QUIEBRE_SUBIDA_S + QUIEBRE_QUIETO_S) * 1000
  const i = Math.floor(ms / bloque)
  if (i >= niveles.length) return String(niveles.at(-1))
  return ms - i * bloque < QUIEBRE_SUBIDA_S * 1000 ? 'subiendo' : String(niveles[i])
}

// En el aguante, en qué hora va (1, 2, …): para comparar la primera con la última
export const horaDelAguante = (ms) => String(Math.floor(ms / 3_600_000) + 1)

// Lo que se acepta en cada escenario (los thresholds de k6). Además, uno por acción que siempre pasa: así el resumen
// trae el tiempo y los errores de cada acción.
export function umbrales(nombre, env = {}) {
  const u = { http_req_failed: [], http_req_duration: [] }
  for (const accion of Object.keys(ACCIONES)) {
    u[`http_req_duration{accion:${accion}}`] = ['max>=0']
    u[`http_req_failed{accion:${accion}}`] = ['rate>=0']
  }
  for (const tipo of ['entrar', 'latido', 'diario', 'pesado']) u[`http_req_duration{tipo:${tipo}}`] = ['max>=0']
  if (nombre === 'humo') {
    u.http_req_failed = ['rate==0']
    u.errores_5xx = ['count==0']
  } else if (nombre === 'jornada') {
    u['http_req_duration{tipo:diario}'] = ['p(95)<500']
    u.http_req_failed = ['rate<0.001']
    u.errores_5xx = ['count==0']
  } else if (nombre === 'pico') {
    u['http_req_duration{tipo:entrar}'] = ['p(95)<5000']
    u['http_req_duration{tipo:diario}'] = ['p(95)<1000']
    u.http_req_failed = ['rate<0.01']
  } else if (nombre === 'quiebre') {
    // Cada nivel por su lado: si en uno el p95 pasa de 2 s o fallan más del 1 %, k6 para solo (se encontró el límite)
    for (const n of nivelesDelQuiebre(env)) {
      u[`http_req_duration{etapa:${n},tipo:diario}`] = [{ threshold: 'p(95)<2000', abortOnFail: true, delayAbortEval: '20s' }]
      u[`http_req_failed{etapa:${n}}`] = [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '20s' }]
    }
  } else if (nombre === 'aguante') {
    for (let h = 1; h <= num(env.HORAS, 8) + 1; h++) {
      u[`http_req_duration{hora:${h},tipo:diario}`] = ['p(95)<500']
      u[`http_req_failed{hora:${h}}`] = ['rate<0.001']
    }
    u.http_req_failed = ['rate<0.001']
  }
  for (const k of Object.keys(u)) if (u[k].length === 0) delete u[k]
  return u
}
