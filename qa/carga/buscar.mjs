// TAREA=buscar: dice el número de la campaña de carga («CARGA…») y si está lista para sembrar o ya sembrada. La
// pantalla del Super Admin no muestra el número de las campañas, y las demás tareas lo piden (CARGA_CAMPANA).
// Solo lee, dentro de una transacción de solo lectura: el número, el nombre, el tipo, si está activa y cuántos
// afiliados, líderes, coordinadores y cuentas tiene. Nada más (ni códigos de seguridad ni claves).
import pg from 'pg'
import { esNombreDeCarga, revisarParaSembrar } from './lib/guardas.js'
import { cuantos } from './sembrar.mjs'

const sirve = (c) => c.existe && c.tipo === 'concejal' && c.activa

function estado(c) {
  if (!c.existe) return 'su base todavía no existe; vuelve a buscar en un momento'
  if (c.tipo !== 'concejal') return `es de tipo ${c.tipo}: las pruebas usan todos los módulos, crea una «CARGA…» de tipo Concejal`
  if (!c.activa) return 'está suspendida: actívala en Super Admin › Campañas'
  if (c.cuentasCarga > 0)
    return (
      `ya sembrada (${c.afiliados} afiliados, ${c.lideres} líderes, ${c.coordinadores} coordinadores y ` +
      `${c.cuentasCarga} cuentas carga.*): lista para las pruebas`
    )
  return revisarParaSembrar(c) ?? 'vacía, lista para sembrar'
}

// Cómo está cada campaña de carga → las líneas para el registro
export function informe(campanas) {
  if (!campanas.length)
    return [
      'No hay ninguna campaña que se llame «CARGA…». Créala en Super Admin › Campañas › «Nueva campaña» (tipo Concejal, ' +
        'sin verificación en dos pasos para el Admin) y vuelve a correr TAREA=buscar.',
    ]
  const lineas = campanas.map((c) => `Campaña ${c.id} («${c.nombre}», ${c.tipo}${c.activa ? '' : ', suspendida'}): ${estado(c)}.`)
  const utiles = campanas.filter((c) => sirve(c) && (c.cuentasCarga > 0 || revisarParaSembrar(c) === null))
  if (utiles.length === 1) {
    const [c] = utiles
    lineas.push(
      c.cuentasCarga > 0
        ? `→ Pon CARGA_CAMPANA=${c.id}. Ya está sembrada: sigue con TAREA=humo.`
        : `→ Pon CARGA_CAMPANA=${c.id} y TAREA=sembrar.`,
    )
  } else if (utiles.length > 1) {
    lineas.push('→ Hay varias campañas de carga: usa la vacía para sembrar o la ya sembrada para las pruebas, y borra las que sobren.')
  } else {
    lineas.push('→ Ninguna sirve todavía: mira arriba por qué.')
  }
  return lineas
}

export async function buscar(env, { log = console.log } = {}) {
  const db = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'eve-carga-buscar' })
  await db.connect()
  try {
    await db.query('BEGIN TRANSACTION READ ONLY')
    const { rows } = await db.query(`SELECT id, name, type, active FROM public.campaigns WHERE name ILIKE '%carga%' ORDER BY id`)
    const campanas = []
    for (const r of rows.filter((r) => esNombreDeCarga(r.name))) {
      const id = Number(r.id)
      const existe = (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS ok', [`campaign_${id}`])).rows[0].ok
      const numeros = existe ? await cuantos(db, `"campaign_${id}"`) : {}
      campanas.push({ id, nombre: r.name, tipo: r.type, activa: r.active, existe, ...numeros })
    }
    for (const linea of informe(campanas)) log(linea)
    return campanas
  } finally {
    await db.query('ROLLBACK').catch(() => undefined)
    await db.end()
  }
}
