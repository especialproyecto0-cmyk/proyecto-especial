// TAREA=cerrar: al terminar las pruebas, cierra las cuentas de la semilla menos carga.admin1 (carga.admin2…3,
// carga.dig.NN, carga.ver.NN, carga.llam.NN, carga.ped.NN, carga.coord.NNN y carga.lider.NNNN): les pone una clave al
// azar que nadie conoce (no se guarda ni se escribe) y les sube la versión de sesión, así quien estuviera adentro sale en
// su siguiente clic. ~1.400 cuentas con la misma clave conocida en producción serían una puerta abierta. carga.admin1
// queda con QA_CARGA_CLAVE para que el usuario siga entrando, y los datos se quedan (decisión del usuario, 6 dic 2026).
// Solo en la campaña de carga ya sembrada. Las pruebas con k6 piden esas cuentas: después de cerrar ya no corren.
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { CUENTA_DE_SEMILLA_SQL, revisarSembrada } from './lib/guardas.js'

export const QUEDA_ABIERTA = 'carga.admin1'

export async function cerrar(env, { log = console.log } = {}) {
  const campana = Number(env.CARGA_CAMPANA)
  const esquema = `"campaign_${campana}"`
  const db = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'eve-carga-cerrar' })
  await db.connect()
  try {
    const c = await db.query('SELECT name FROM public.campaigns WHERE id = $1', [campana])
    const existe = c.rows.length > 0 && (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS ok', [`campaign_${campana}`])).rows[0].ok
    const cuentasCarga = existe
      ? Number((await db.query(`SELECT count(*) AS n FROM ${esquema}.users WHERE ${CUENTA_DE_SEMILLA_SQL}`)).rows[0].n)
      : 0
    const motivo = revisarSembrada({ nombre: c.rows[0]?.name, existe, cuentasCarga }, 'cerrar las cuentas')
    if (motivo) throw new Error(`No se cierran las cuentas de la campaña ${campana}: ${motivo}`)

    const hash = await bcrypt.hash(randomBytes(32).toString('base64url'), 10)
    const r = await db.query(
      `UPDATE ${esquema}.users SET "passwordHash" = $1, "sessionVersion" = "sessionVersion" + 1
        WHERE ${CUENTA_DE_SEMILLA_SQL} AND username <> $2`,
      [hash, QUEDA_ABIERTA],
    )
    log(
      `Listo: ${r.rowCount.toLocaleString('es-CO')} cuentas carga.* cerradas en la campaña ${campana} («${c.rows[0].name}»), ` +
        `con una clave que nadie conoce; si alguna estaba adentro, sale en su siguiente clic. ${QUEDA_ABIERTA} sigue abierta.`,
    )
    return r.rowCount
  } finally {
    await db.end()
  }
}
