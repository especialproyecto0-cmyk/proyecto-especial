// El simulacro de las alarmas de la base del vigía: un bloqueo largo, una consulta larga y un bloqueo mutuo
// (deadlock), uno tras otro, sobre una tabla de juguete dentro de la campaña de carga (carga_simulacro), que se borra al
// final. No toca nada de las campañas reales. Los tiempos están pensados para que el vigía, que mira cada 60 s, alcance a
// verlos (aviso: bloqueo 30 s, consulta 60 s, 1 deadlock) y, en la pausa de después, mande «Normal otra vez».
import pg from 'pg'
import { CUENTA_DE_SEMILLA_SQL, revisarParaSimulacro } from './lib/guardas.js'

const espera = (s) => new Promise((r) => setTimeout(r, s * 1000))
const num = (x, porDefecto) => (Number(x) > 0 ? Number(x) : porDefecto)

export async function simulacro(env, { log = console.log } = {}) {
  const campana = Number(env.CARGA_CAMPANA)
  const tabla = `"campaign_${campana}".carga_simulacro`
  const bloqueoS = num(env.SIMULACRO_BLOQUEO_S, 100)
  const consultaS = num(env.SIMULACRO_CONSULTA_S, 150)
  const pausaS = num(env.SIMULACRO_PAUSA_S, 120)
  const conectar = async () => {
    const c = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'eve-carga-simulacro' })
    await c.connect()
    return c
  }
  const a = await conectar()
  const b = await conectar()
  let creada = false
  try {
    const c = await a.query('SELECT name FROM public.campaigns WHERE id = $1', [campana])
    const existe = c.rows.length > 0 && (await a.query('SELECT to_regnamespace($1) IS NOT NULL AS ok', [`campaign_${campana}`])).rows[0].ok
    const cuentasCarga = existe
      ? Number((await a.query(`SELECT count(*) AS n FROM "campaign_${campana}".users WHERE ${CUENTA_DE_SEMILLA_SQL}`)).rows[0].n)
      : 0
    const motivo = revisarParaSimulacro({ nombre: c.rows[0]?.name, existe, cuentasCarga })
    if (motivo) throw new Error(`No corre el simulacro en la campaña ${campana}: ${motivo}`)

    await a.query(`CREATE TABLE IF NOT EXISTS ${tabla} (id int PRIMARY KEY, v int NOT NULL DEFAULT 0)`)
    creada = true
    await a.query(`INSERT INTO ${tabla} (id) VALUES (1), (2) ON CONFLICT (id) DO NOTHING`)

    log(`1/3 Bloqueo: una consulta espera ${bloqueoS} s a otra (el vigía avisa a los 30 s).`)
    await a.query('BEGIN')
    await a.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 1`)
    const esperando = b.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 1`)
    await espera(bloqueoS)
    await a.query('COMMIT')
    await esperando
    log(`   Listo. Pausa de ${pausaS} s para que llegue «Normal otra vez».`)
    await espera(pausaS)

    log(`2/3 Consulta larga: ${consultaS} s (el vigía avisa a los 60 s).`)
    await a.query('SELECT pg_sleep($1)', [consultaS])
    log(`   Listo. Pausa de ${pausaS} s.`)
    await espera(pausaS)

    log('3/3 Bloqueo mutuo (deadlock): dos consultas se esperan una a otra; Postgres corta una.')
    await a.query('BEGIN')
    await b.query('BEGIN')
    await a.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 1`)
    await b.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 2`)
    const resultados = await Promise.allSettled([
      a.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 2`),
      b.query(`UPDATE ${tabla} SET v = v + 1 WHERE id = 1`),
    ])
    await a.query('ROLLBACK').catch(() => null)
    await b.query('ROLLBACK').catch(() => null)
    const cortada = resultados.find((r) => r.status === 'rejected' && r.reason?.code === '40P01')
    log(cortada ? '   Listo: Postgres cortó una (deadlock).' : '   No hubo deadlock (revisar).')
    log(`   Pausa de ${pausaS} s.`)
    await espera(pausaS)
    log('Simulacro terminado.')
    return { deadlock: Boolean(cortada) }
  } finally {
    await a.query('ROLLBACK').catch(() => null)
    await b.query('ROLLBACK').catch(() => null)
    if (creada) await a.query(`DROP TABLE IF EXISTS ${tabla}`).catch(() => null)
    await a.end().catch(() => null)
    await b.end().catch(() => null)
  }
}
