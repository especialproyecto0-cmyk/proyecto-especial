// TAREA=fotos: fotos livianas para la campaña de carga, subidas como lo hace la app: EVE da un permiso firmado, la foto y
// su miniatura van directo a Amazon y después se le avisa a EVE. Entra con carga.admin1:
//   - líderes y coordinadores sin foto, de a 50: POST /person-photos/bulk/tickets → Amazon → POST /person-photos/bulk/save
//     (como Cargas › Fotos de personas);
//   - afiliados sin foto, uno por uno: GET /affiliates/:cedula/upload-signature → Amazon → PATCH .../upload-photo (queda
//     «por revisar», como la que sube un líder).
// Retoma donde quedó (solo toma a quien no tiene foto). La base solo se lee, para saber a quién le falta; todo lo que
// escribe pasa por EVE. FOTOS_HILOS (24) a la vez; FOTOS_MAX para una corrida corta (hasta ese número de cada lista).
// Nunca escribe cédulas: en los mensajes, los números largos salen tapados («…»).
import pg from 'pg'
import { FOTOS } from '../datos/fotos-prueba.mjs'
import { CUENTA_DE_SEMILLA_SQL, revisarCampana, revisarSembrada } from './lib/guardas.js'
import { FOTO_BYTES, MINIATURA_BYTES, fotoLiviana } from './lib/jpeg.js'

const LOTE_PERSONAS = 50 // lo que acepta /person-photos/bulk/tickets
const PAGINA = 2000
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const num = (x, porDefecto) => (Number(x) > 0 ? Math.floor(Number(x)) : porDefecto)
export const tapar = (texto) => String(texto ?? '').replace(/\d{6,}/g, '…')
const BASES = FOTOS.map((b64) => Buffer.from(b64, 'base64'))

// Una foto y su miniatura, distintas en cada llamada
let marcas = 0
export function parDeFotos() {
  const n = ++marcas
  const base = BASES[n % BASES.length]
  return { foto: fotoLiviana(base, FOTO_BYTES, `EVE carga ${n}`), miniatura: fotoLiviana(base, MINIATURA_BYTES, `EVE carga ${n} m`) }
}

// Los tiempos de cada paso, para el resumen
export function crearTiempos() {
  const t = new Map()
  return {
    medir: async (paso, fn) => {
      const inicio = performance.now()
      try {
        return await fn()
      } finally {
        if (!t.has(paso)) t.set(paso, [])
        t.get(paso).push(performance.now() - inicio)
      }
    },
    tabla() {
      const fila = (nombre, ms) => {
        const o = [...ms].sort((a, b) => a - b)
        const p = (q) => Math.round(o[Math.min(o.length - 1, Math.floor(q * o.length))]).toLocaleString('es-CO')
        return `${nombre.padEnd(34)}${String(o.length.toLocaleString('es-CO')).padStart(10)}${p(0.5).padStart(8)}${p(0.95).padStart(8)}${p(0.99).padStart(8)}${p(1).padStart(9)}`
      }
      return [`${''.padEnd(34)}${'cuántas'.padStart(10)}${'p50'.padStart(8)}${'p95'.padStart(8)}${'p99'.padStart(8)}${'máx'.padStart(9)}`]
        .concat([...t].map(([paso, ms]) => fila(paso, ms)))
        .join('\n')
    },
  }
}

// EVE con carga.admin1: entra (y vuelve a entrar si el pase vence) y reintenta lo que falla por la red, un 5xx o un 429
export function crearEve(env, { fetchImpl = fetch, esperaMs = 1000 } = {}) {
  const api = String(env.CARGA_DESTINO).replace(/\/+$/, '')
  let token = null
  let entrando = null
  async function entrar() {
    const r = await fetchImpl(`${api}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'carga.admin1', password: env.QA_CARGA_CLAVE }),
      signal: AbortSignal.timeout(30_000),
    })
    const d = await r.json().catch(() => null)
    if (!r.ok || !d?.access_token) throw new Error(`carga.admin1 no pudo entrar (HTTP ${r.status})`)
    const motivo = revisarCampana(d.user?.campaign, env.CARGA_CAMPANA)
    if (motivo) throw new Error(`No se suben fotos: ${motivo}`)
    token = d.access_token
  }
  async function pedir(metodo, ruta, cuerpo, { intentos = 4 } = {}) {
    for (let i = 1; ; i++) {
      if (!token) await (entrando ??= entrar().finally(() => (entrando = null)))
      let r = null
      let falla = null
      try {
        r = await fetchImpl(`${api}${ruta}`, {
          method: metodo,
          headers: { authorization: `Bearer ${token}`, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
          body: cuerpo ? JSON.stringify(cuerpo) : undefined,
          signal: AbortSignal.timeout(30_000),
        })
      } catch (e) {
        falla = e?.name === 'TimeoutError' ? 'no contestó en 30 s' : (e?.cause?.code ?? 'sin conexión')
      }
      if (r?.status === 401 && i < intentos) {
        token = null
        continue
      }
      if (r && r.status < 500 && r.status !== 429) {
        const d = await r.json().catch(() => null)
        if (r.ok) return d
        throw new Error(`${metodo} ${tapar(ruta)}: HTTP ${r.status}${d?.message ? ` (${tapar(d.message)})` : ''}`)
      }
      if (i >= intentos) throw new Error(`${metodo} ${tapar(ruta)}: ${falla ?? `HTTP ${r.status}`} (${intentos} intentos)`)
      await espera(esperaMs * 2 ** (i - 1))
    }
  }
  return { entrar, pedir }
}

// Sube un archivo a Amazon con el permiso firmado (los campos del permiso primero y el archivo al final)
export async function aAmazon(permiso, bytes, { fetchImpl = fetch, intentos = 4, esperaMs = 1000 } = {}) {
  for (let i = 1; ; i++) {
    const form = new FormData()
    for (const [k, v] of Object.entries(permiso.fields)) form.append(k, v)
    form.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'foto.jpg')
    let r = null
    let falla = null
    try {
      r = await fetchImpl(permiso.url, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) })
      await r.arrayBuffer().catch(() => null)
    } catch (e) {
      falla = e?.name === 'TimeoutError' ? 'no contestó en 60 s' : (e?.cause?.code ?? 'sin conexión')
    }
    if (r?.ok) return
    if (r && r.status < 500 && r.status !== 429) throw new Error(`Amazon respondió HTTP ${r.status}`)
    if (i >= intentos) throw new Error(`Amazon: ${falla ?? `HTTP ${r.status}`} (${intentos} intentos)`)
    await espera(esperaMs * 2 ** (i - 1))
  }
}

// Un afiliado: permiso → foto y miniatura → avisar a EVE. → bytes subidos
export async function fotoDeAfiliado(eve, cedula, { tiempos, fetchImpl = fetch } = {}) {
  const medir = tiempos?.medir ?? ((_, fn) => fn())
  const permiso = await medir('Afiliado: pedir el permiso', () => eve.pedir('GET', `/affiliates/${cedula}/upload-signature`))
  const { foto, miniatura } = parDeFotos()
  await medir('Afiliado: foto a Amazon', () => aAmazon(permiso.photo, foto, { fetchImpl }))
  await medir('Afiliado: miniatura a Amazon', () => aAmazon(permiso.thumb, miniatura, { fetchImpl }))
  await medir('Afiliado: avisar a EVE', () => eve.pedir('PATCH', `/affiliates/${cedula}/upload-photo`, { photoUrl: permiso.key }))
  return foto.length + miniatura.length
}

// Hasta 50 líderes o coordinadores: permisos → fotos → guardarlas. → { subidas, bytes, fallas }
export async function fotosDePersonas(eve, cedulas, { tiempos, fetchImpl = fetch } = {}) {
  const medir = tiempos?.medir ?? ((_, fn) => fn())
  const { tickets } = await medir('Personas: pedir 50 permisos', () => eve.pedir('POST', '/person-photos/bulk/tickets', { cedulas }))
  const listas = []
  let bytes = 0
  let fallas = cedulas.length - tickets.length
  for (const t of tickets) {
    try {
      const { foto, miniatura } = parDeFotos()
      await medir('Personas: foto a Amazon', () => aAmazon(t.photo, foto, { fetchImpl }))
      await medir('Personas: miniatura a Amazon', () => aAmazon(t.thumb, miniatura, { fetchImpl }))
      listas.push({ cedula: t.cedula, photoPath: t.key })
      bytes += foto.length + miniatura.length
    } catch {
      fallas++
    }
  }
  if (listas.length === 0) return { subidas: 0, bytes, fallas }
  const r = await medir('Personas: guardar 50', () => eve.pedir('POST', '/person-photos/bulk/save', { items: listas, replace: false }))
  // Cada una dice cómo le fue: saved, had-photo (otro la puso en el camino), missing o invalid
  const guardadas = Array.isArray(r?.results) ? r.results.filter((x) => x?.status === 'saved').length : 0
  const yaTenian = Array.isArray(r?.results) ? r.results.filter((x) => x?.status === 'had-photo').length : 0
  return { subidas: guardadas, bytes, fallas: fallas + listas.length - guardadas - yaTenian }
}

// Las cédulas que faltan, por páginas (la base solo se lee; cada página es una consulta corta)
async function* faltan(db, sql, max) {
  let ultima = ''
  let n = 0
  for (;;) {
    const { rows } = await db.query(sql, [ultima, PAGINA])
    if (rows.length === 0) return
    for (const { cedula } of rows) {
      if (n++ >= max) return
      yield cedula
    }
    ultima = rows.at(-1).cedula
  }
}

// Varios a la vez sobre la misma lista (un generador async atiende un next() a la vez)
async function enParalelo(hilos, lista, trabajo) {
  await Promise.all(
    Array.from({ length: hilos }, async () => {
      for (;;) {
        const { value, done } = await lista.next()
        if (done) return
        await trabajo(value)
      }
    }),
  )
}

async function* deA(lista, tamano) {
  let grupo = []
  for await (const x of lista) {
    grupo.push(x)
    if (grupo.length === tamano) {
      yield grupo
      grupo = []
    }
  }
  if (grupo.length) yield grupo
}

const min = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`)
const gb = (b) => `${(b / 1024 ** 3).toLocaleString('es-CO', { maximumFractionDigits: 2 })} GB`
const mil = (n) => n.toLocaleString('es-CO')

export async function fotos(env, { log = console.log, fetchImpl = fetch } = {}) {
  const campana = Number(env.CARGA_CAMPANA)
  const esquema = `"campaign_${campana}"`
  const hilos = num(env.FOTOS_HILOS, 24)
  const max = num(env.FOTOS_MAX, Infinity)
  const db = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'eve-carga-fotos' })
  await db.connect()
  try {
    await db.query('SET default_transaction_read_only = on')
    const c = await db.query('SELECT name FROM public.campaigns WHERE id = $1', [campana])
    const existe = c.rows.length > 0 && (await db.query('SELECT to_regnamespace($1) IS NOT NULL AS ok', [`campaign_${campana}`])).rows[0].ok
    const cuentasCarga = existe
      ? Number((await db.query(`SELECT count(*) AS n FROM ${esquema}.users WHERE ${CUENTA_DE_SEMILLA_SQL}`)).rows[0].n)
      : 0
    const motivo = revisarSembrada({ nombre: c.rows[0]?.name, existe, cuentasCarga }, 'las fotos de prueba')
    if (motivo) throw new Error(`No se suben fotos a la campaña ${campana}: ${motivo}`)

    const sqlPersonas = `SELECT p.cedula FROM ${esquema}.persons p WHERE p."photoPath" IS NULL AND p.cedula > $1
      AND (EXISTS (SELECT 1 FROM ${esquema}.leaders l WHERE l."personCedula" = p.cedula)
        OR EXISTS (SELECT 1 FROM ${esquema}.coordinators k WHERE k."personCedula" = p.cedula))
      ORDER BY p.cedula LIMIT $2`
    const sqlAfiliados = `SELECT "personCedula" AS cedula FROM ${esquema}.affiliates WHERE "photoPath" IS NULL AND "personCedula" > $1
      ORDER BY "personCedula" LIMIT $2`
    const contar = async (sql) => Number((await db.query(`SELECT count(*) AS n FROM (${sql.replace('LIMIT $2', '')}) x`, [''])).rows[0].n)
    const totalPersonas = Math.min(max, await contar(sqlPersonas))
    const totalAfiliados = Math.min(max, await contar(sqlAfiliados))

    const eve = crearEve(env, { fetchImpl })
    await eve.entrar()
    log(
      `Campaña de carga ${campana} («${c.rows[0].name}»): faltan ${mil(totalPersonas)} líderes y coordinadores y ` +
        `${mil(totalAfiliados)} afiliados (${hilos} a la vez; ~${gb((totalPersonas + totalAfiliados) * (FOTO_BYTES + MINIATURA_BYTES))}).`,
    )

    const tiempos = crearTiempos()
    const n = { personas: 0, afiliados: 0, fallas: 0, bytes: 0 }
    const errores = new Map()
    const anotar = (e) => {
      n.fallas++
      const m = tapar(e?.message ?? e)
      errores.set(m, (errores.get(m) ?? 0) + 1)
    }
    const inicio = Date.now()
    let parar = null
    const revisarFallas = () => {
      const hechas = n.personas + n.afiliados + n.fallas
      if (n.fallas >= 50 && n.fallas / hechas > 0.02) parar ??= `más del 2 % falla (${mil(n.fallas)} de ${mil(hechas)})`
    }
    const avance = setInterval(() => {
      const ms = Date.now() - inicio
      const hechas = n.personas + n.afiliados
      const porS = hechas / (ms / 1000)
      const quedan = totalPersonas + totalAfiliados - hechas - n.fallas
      log(
        `… ${min(ms)} · personas ${mil(n.personas)} de ${mil(totalPersonas)} · afiliados ${mil(n.afiliados)} de ${mil(totalAfiliados)}` +
          ` · ${porS.toFixed(1)} por segundo · fallas ${mil(n.fallas)}${porS > 0 ? ` · faltan ~${min((quedan / porS) * 1000)}` : ''}`,
      )
    }, 60_000)

    try {
      await enParalelo(hilos, deA(faltan(db, sqlPersonas, totalPersonas), LOTE_PERSONAS), async (cedulas) => {
        if (parar) return
        try {
          const r = await fotosDePersonas(eve, cedulas, { tiempos, fetchImpl })
          n.personas += r.subidas
          n.bytes += r.bytes
          for (let i = 0; i < r.fallas; i++) anotar('una foto de persona no se pudo subir o guardar')
        } catch (e) {
          for (let i = 0; i < cedulas.length; i++) anotar(e)
        }
        revisarFallas()
      })
      await enParalelo(hilos, faltan(db, sqlAfiliados, totalAfiliados), async (cedula) => {
        if (parar) return
        try {
          // Primero esperar y después sumar: «n.bytes += await …» lee n.bytes antes de esperar y pisa lo que los otros
          // hilos sumaron mientras tanto (el 7 dic dijo 1,46 GB por ~34 GB)
          const bytes = await fotoDeAfiliado(eve, cedula, { tiempos, fetchImpl })
          n.bytes += bytes
          n.afiliados++
        } catch (e) {
          anotar(e)
        }
        revisarFallas()
      })
    } finally {
      clearInterval(avance)
    }

    const ms = Date.now() - inicio
    log('')
    log('===== Fotos de prueba =====')
    log(
      `Duró ${min(ms)} · líderes y coordinadores ${mil(n.personas)} · afiliados ${mil(n.afiliados)} · fallas ${mil(n.fallas)} · ` +
        `${gb(n.bytes)} a Amazon (${((n.personas + n.afiliados) / (ms / 1000)).toFixed(1)} fotos por segundo)`,
    )
    log('')
    log('Por paso (ms)')
    log(tiempos.tabla())
    if (errores.size) {
      log('')
      log('Fallas:')
      for (const [m, k] of [...errores].sort((a, b) => b[1] - a[1]).slice(0, 10)) log(`  ${mil(k)} × ${m}`)
    }
    log('')
    if (parar) throw new Error(`Se detuvo: ${parar}. Lo subido queda; al volver a correr, sigue con lo que falta.`)
    log(
      n.fallas
        ? `RESULTADO: listo con ${mil(n.fallas)} fallas (al volver a correr, sigue con lo que falta)`
        : 'RESULTADO: listo, sin fallas',
    )
    return n
  } finally {
    await db.end()
  }
}
