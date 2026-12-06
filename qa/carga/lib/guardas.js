// Las guardas de las pruebas de carga: nada corre si no está claro que el blanco es una campaña de carga inventada.
// Sin dependencias: las usan Node (correr.mjs, sembrar.mjs, simulacro.mjs) y k6 (k6/carga.js).

// ninguna: el servicio en pausa (no corre nada). buscar: dice el número de la campaña de carga (solo lee).
export const TAREAS = ['ninguna', 'buscar', 'sembrar', 'humo', 'jornada', 'pico', 'quiebre', 'aguante', 'simulacro', 'fotos', 'cerrar']
export const CON_K6 = ['humo', 'jornada', 'pico', 'quiebre', 'aguante']
export const CON_BASE = ['buscar', 'sembrar', 'simulacro', 'fotos', 'cerrar']
// Las que entran a EVE con carga.admin1 (k6 y las fotos): piden la dirección del servidor y la clave
const CON_API = [...CON_K6, 'fotos']
// Las que no cambian nada: no piden la confirmación ni el número de la campaña
const SOLO_LEEN = ['ninguna', 'buscar']

// Lo que hay que escribir en CARGA_CONFIRMO: sin esto no corre nada (ni en local)
export const CONFIRMACION = 'SOLO-CAMPANA-DE-CARGA'

// Las cuentas que crea la semilla (qa/escala/jornada-base.sql): carga.admin1…3, carga.dig.01, carga.ver.01,
// carga.llam.01, carga.ped.01, carga.coord.001 y carga.lider.0001. Solo esas: el responsable de la campaña puede
// llamarse «carga.prueba» (el Super Admin arma su usuario con nombre.apellido) y no es de la semilla.
const PATRON_SEMILLA = '^carga\\.(admin[0-9]+|(dig|ver|llam|ped|coord|lider)\\.[0-9]+)$'
export const esCuentaDeSemilla = (usuario) => new RegExp(PATRON_SEMILLA).test(String(usuario ?? ''))
export const CUENTA_DE_SEMILLA_SQL = `username ~ '${PATRON_SEMILLA}'`

// El nombre de la campaña de carga empieza con «CARGA» (la crea el Super Admin como «CARGA PRUEBA»)
export const esNombreDeCarga = (nombre) => /^\s*CARGA\b/i.test(String(nombre ?? ''))

const esEntero = (x) => /^[1-9]\d*$/.test(String(x ?? '').trim())
const esUrl = (x) => /^https?:\/\/[^\s/]+/.test(String(x ?? ''))

// Las variables de cada tarea → la lista de lo que falta o está mal (vacía si se puede correr)
export function revisarVariables(env) {
  const malas = []
  const tarea = String(env.TAREA ?? '').trim()
  if (tarea === 'ninguna') return malas
  if (!TAREAS.includes(tarea)) malas.push(`TAREA debe ser una de: ${TAREAS.join(', ')}`)
  if (!SOLO_LEEN.includes(tarea)) {
    if (env.CARGA_CONFIRMO !== CONFIRMACION) malas.push(`CARGA_CONFIRMO debe decir exactamente ${CONFIRMACION}`)
    if (!esEntero(env.CARGA_CAMPANA)) malas.push('CARGA_CAMPANA: el número de la campaña de carga (lo dice TAREA=buscar)')
  }
  if (CON_API.includes(tarea) || tarea === 'sembrar') {
    if (!String(env.QA_CARGA_CLAVE ?? '')) malas.push('QA_CARGA_CLAVE: la clave de las cuentas carga.* (la pone el usuario a mano)')
  }
  if (CON_API.includes(tarea) && !esUrl(env.CARGA_DESTINO)) malas.push('CARGA_DESTINO: la dirección del servidor de EVE (https://…)')
  if (CON_BASE.includes(tarea) && !/^postgres(ql)?:\/\//.test(String(env.DATABASE_URL ?? '')))
    malas.push('DATABASE_URL: la base de Postgres (en Railway, la referencia a la de Postgres)')
  return malas
}

// La campaña que devuelve EVE al entrar con carga.admin1 (user.campaign) → por qué no sirve, o null si sirve
export function revisarCampana(campana, esperada) {
  if (!campana) return 'la cuenta no dice de qué campaña es'
  if (Number(campana.id) !== Number(esperada))
    return `la cuenta carga.admin1 es de la campaña ${campana.id}, no de la ${esperada} (CARGA_CAMPANA)`
  if (!esNombreDeCarga(campana.name)) return `la campaña ${campana.id} no se llama «CARGA…»: no es una campaña de carga`
  return null
}

// Antes de sembrar: la campaña existe, se llama «CARGA…» y está vacía (solo su Admin). Si ya tiene las cuentas carga.*,
// ya se sembró. → por qué no se puede sembrar, o null si se puede.
export function revisarParaSembrar({ nombre, existe, afiliados, lideres, coordinadores, cuentasCarga, otrasCuentas }) {
  if (!existe) return 'no existe esa campaña'
  if (!esNombreDeCarga(nombre)) return `la campaña se llama «${nombre}»: solo se siembra una que se llame «CARGA…»`
  if (cuentasCarga > 0) return 'ya está sembrada (tiene cuentas carga.*): para empezar de cero, bórrala y crea otra'
  if (afiliados > 0 || lideres > 0 || coordinadores > 0) return 'no está vacía (tiene afiliados, líderes o coordinadores)'
  if (otrasCuentas > 1) return `tiene ${otrasCuentas} cuentas además de las de carga: solo puede tener la de su Admin`
  return null
}

// Antes del simulacro, las fotos o cerrar: la misma campaña de carga, ya sembrada
export function revisarSembrada({ nombre, existe, cuentasCarga }, que = 'el simulacro') {
  if (!existe) return 'no existe esa campaña'
  if (!esNombreDeCarga(nombre)) return `la campaña se llama «${nombre}»: ${que} solo corre en una «CARGA…»`
  if (!(cuentasCarga > 0)) return 'la campaña de carga todavía no está sembrada'
  return null
}
export const revisarParaSimulacro = (datos) => revisarSembrada(datos, 'el simulacro')
