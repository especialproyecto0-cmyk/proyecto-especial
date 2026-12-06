// Siembra la campaña de carga con qa/escala/jornada-base.sql (la misma semilla de la base grande local): 250 mil
// afiliados, 3.000 líderes, 300 coordinadores, 8 meses de historia y las cuentas carga.* con la clave de
// QA_CARGA_CLAVE (se guarda solo su hash). Se niega si la campaña no se llama «CARGA…», no está vacía o ya está
// sembrada. Corre con pg, sin psql: quita las líneas \… de psql y pone los valores de las variables.
import { readFileSync } from 'node:fs'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { CUENTA_DE_SEMILLA_SQL, revisarParaSembrar } from './lib/guardas.js'

const SEMILLA = new URL('../escala/jornada-base.sql', import.meta.url)
// Con 1.000 líderes con cuenta alcanzan para el pico (1.000 personas) sin repetir cuentas de líder
const CUENTAS_LIDER = 1000
// El mismo costo que usa el servidor (backend-eve/src/users/users.service.ts): entrar tarda lo mismo que en la vida real
const COSTO_BCRYPT = 10

// El SQL de la semilla con los valores puestos y sin los comandos de psql
export function prepararSql(sql, { campana, cuentasLider, hash }) {
  if (!/^[1-9]\d*$/.test(String(campana))) throw new Error('campana debe ser un número')
  if (!/^[1-9]\d*$/.test(String(cuentasLider))) throw new Error('cuentasLider debe ser un número')
  if (!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(hash)) throw new Error('el hash no tiene la forma de bcrypt')
  return sql
    .split('\n')
    .filter((linea) => !/^\s*\\/.test(linea))
    .join('\n')
    .replaceAll(':"esquema"', `"campaign_${campana}"`)
    .replaceAll(":'hash'", `'${hash}'`)
    .replace(/(?<!:):cuentas_lider\b/g, String(cuentasLider))
    .replace(/(?<!:):campana\b/g, String(campana))
}

// Cuántos afiliados, líderes, coordinadores y cuentas tiene la campaña (también lo usa buscar.mjs)
export async function cuantos(db, esquema) {
  const q = (sql) => db.query(sql).then((r) => Number(r.rows[0].n))
  return {
    afiliados: await q(`SELECT count(*) AS n FROM ${esquema}.affiliates`),
    lideres: await q(`SELECT count(*) AS n FROM ${esquema}.leaders`),
    coordinadores: await q(`SELECT count(*) AS n FROM ${esquema}.coordinators`),
    cuentasCarga: await q(`SELECT count(*) AS n FROM ${esquema}.users WHERE ${CUENTA_DE_SEMILLA_SQL}`),
    otrasCuentas: await q(`SELECT count(*) AS n FROM ${esquema}.users WHERE NOT (${CUENTA_DE_SEMILLA_SQL})`),
  }
}

export async function sembrar(env, { log = console.log } = {}) {
  const campana = Number(env.CARGA_CAMPANA)
  const esquema = `"campaign_${campana}"`
  const db = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'eve-carga-sembrar' })
  await db.connect()
  try {
    const c = await db.query('SELECT name FROM public.campaigns WHERE id = $1', [campana])
    const existe = c.rows.length > 0 && (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS ok', [`campaign_${campana}`])).rows[0].ok
    const antes = existe ? await cuantos(db, esquema) : {}
    const motivo = revisarParaSembrar({ nombre: c.rows[0]?.name, existe, ...antes })
    if (motivo) throw new Error(`No se siembra la campaña ${campana}: ${motivo}`)

    log(`Sembrando la campaña ${campana} («${c.rows[0].name}»). Tarda unos minutos…`)
    const hash = await bcrypt.hash(env.QA_CARGA_CLAVE, COSTO_BCRYPT)
    const sql = prepararSql(readFileSync(SEMILLA, 'utf8'), { campana, cuentasLider: CUENTAS_LIDER, hash })
    const inicio = Date.now()
    await db.query(sql)
    const despues = await cuantos(db, esquema)
    log(
      `Listo en ${Math.round((Date.now() - inicio) / 1000)} s: ${despues.afiliados} afiliados, ${despues.lideres} líderes, ` +
        `${despues.coordinadores} coordinadores y ${despues.cuentasCarga} cuentas carga.*.`,
    )
    return despues
  } finally {
    await db.end()
  }
}
