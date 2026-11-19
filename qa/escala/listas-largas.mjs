// Prueba de escala: listas de más de 65.535 cédulas en cada camino que las
// manda a la base (ver backend-eve/src/shared/in-parts.ts). A diferencia del
// resto de qa/, ESTA SÍ ESCRIBE: sube 70.000 afiliados, 70.000 llamadas, 5.000
// líderes con cuenta… y los borra al final. Solo corre contra un servidor y
// una base locales, y solo con QA_ESCALA=1:
//
//   QA_ESCALA=1 QA_DATABASE_URL=postgres://postgres@localhost:5433/evesim npm run escala
//
// Deja cambios que no se pueden deshacer solos: el cruce con el censo vuelve a
// cruzar a TODOS los afiliados de la campaña, y las acciones de borrar dejan
// su respaldo automático. Usarla en una base de prueba que se restaure después.
import { createRequire } from 'node:module'
import { existsSync, rmSync } from 'node:fs'
import { request, session } from '../lib/api.mjs'
import { API_URL } from '../lib/env.mjs'

const BACKEND = new URL('../../backend-eve/', import.meta.url)
const req = createRequire(new URL('package.json', BACKEND))
const DB_URL = process.env.QA_DATABASE_URL ?? ''
const isLocal = (url) => /^[a-z]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
if (process.env.QA_ESCALA !== '1' || !isLocal(API_URL) || !isLocal(DB_URL)) {
  console.error('Esta prueba escribe miles de registros: solo con QA_ESCALA=1 y con la API y QA_DATABASE_URL en localhost.')
  process.exit(1)
}

const XLSX = req('xlsx')
const { Client } = req('pg')
const { DBFFile } = req('dbffile')
const { LEGACY_SECURITY_CODE } = await import(new URL('dist/tenancy/campaign.entity.js', BACKEND))

const N = 70_000
const results = []
const ok = (area, cond, msg) => {
  results.push(cond)
  console.log(`${cond ? 'OK ' : 'FALLA'}  [${area}] ${msg}`)
}
const s = (ms) => (ms / 1000).toFixed(1) + ' s'
const n = (v) => Number(v ?? 0).toLocaleString('es-CO')
const msg = (r) => (r.data?.message ? ` «${String(r.data.message).slice(0, 90)}»` : '')
const book = (rows) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Hoja1')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true })
}
async function upload(path, token, rows) {
  const fd = new FormData()
  fd.append('file', new Blob([book(rows)]), 'lista.xlsx')
  const t = Date.now()
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd })
  return { status: res.status, data: await res.json().catch(() => null), ms: Date.now() - t }
}
async function call(method, path, token, body) {
  const t = Date.now()
  const res = await request(method, path, { token, body })
  return { ...res, ms: Date.now() - t }
}

const db = new Client({ connectionString: DB_URL })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
const adminSession = await session('admin')
const admin = adminSession.token
const superadmin = (await session('superadmin')).token
const campaignId = adminSession.user.campaignId ?? 1
const S = `campaign_${campaignId}`
const code = (await q('SELECT "securityCode" FROM public.campaigns WHERE id = $1', [campaignId]))[0]?.securityCode ?? LEGACY_SECURITY_CODE

// Todo bajo el coordinador con más líderes (para Transporte por coordinador)
const top = (await q(`SELECT "coordinatorCedula" AS c FROM ${S}.leaders GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`))[0].c
const leaders = (await q(`SELECT "personCedula" FROM ${S}.leaders WHERE "coordinatorCedula" = $1 ORDER BY 1`, [top])).map(
  (r) => r.personCedula,
)
const cedulas = Array.from({ length: N }, (_, i) => String(1_100_000_000 + i))
const extra = Array.from({ length: 15_000 }, (_, i) => String(1_200_000_000 + i))
const newLeaders = Array.from({ length: 5_000 }, (_, i) => String(1_400_000_000 + i))
const DIVIPOL = new URL('uploads/census/divipol.dbf', BACKEND)
const ownDivipol = !existsSync(DIVIPOL)
const ROUND = 'Ronda listas largas (prueba de escala)'
console.log(`   ${n(N)} cédulas en la campaña ${campaignId}, bajo el coordinador ${top} (${leaders.length} líderes)`)

try {
  // Marca de Pedagogía guardada de una cédula que todavía no es afiliado: la carga debe reconectarla
  await q(
    `INSERT INTO ${S}.affiliate_pedagogy_flags ("affiliateCedula", reason, "flaggedAt", "flaggedByCedula") VALUES ($1, 'no_vive_aqui', now(), $2)`,
    [cedulas[N - 1], leaders[0]],
  )

  // 1. Carga de afiliados
  let r = await upload('/affiliates/bulk-upload', admin, [
    ['CEDULA', 'NOMBRES', 'APELLIDOS', 'LIDER', 'DIRECCION'],
    ...cedulas.map((c, i) => [c, 'NOMBRE ' + i, 'PRUEBA ESCALA', leaders[i % leaders.length], `CALLE ${i % 90} # ${i % 40}-${i % 20}`]),
  ])
  const loaded = Array.isArray(r.data) ? r.data.filter((x) => x.success).length : 0
  ok('carga', r.status === 201 && loaded === N, `afiliados: ${r.status}, ${n(loaded)} entraron en ${s(r.ms)}${msg(r)}`)
  await new Promise((done) => setTimeout(done, 3000))
  const flag = (await q(`SELECT "pedagogyFlagReason" AS r FROM ${S}.affiliates WHERE "personCedula" = $1`, [cedulas[N - 1]]))[0]
  ok('carga', flag?.r === 'no_vive_aqui', `la marca de Pedagogía se reconectó tras una carga de ${n(N)} nuevos`)

  // 2. Cruce con el censo: 40.000 de las cédulas en el censo (y un divipol de prueba si no hay uno)
  if (ownDivipol) {
    const fields = [
      ['DIVDEP', 2],
      ['DIVMUN', 3],
      ['DIVZON', 2],
      ['DIVPUE', 2],
      ['DIVNOMDEP', 30],
      ['DIVNOMMUN', 30],
      ['DIVNOMPUE', 50],
      ['DIVDIRPUE', 50],
      ['DIVNOMLOC', 30],
    ]
    const dbf = await DBFFile.create(
      DIVIPOL.pathname,
      fields.map(([name, size]) => ({ name, type: 'C', size })),
    )
    await dbf.appendRecords(
      Array.from({ length: 5 }, (_, p) => ({
        DIVDEP: '52',
        DIVMUN: '001',
        DIVZON: '01',
        DIVPUE: String(p + 1).padStart(2, '0'),
        DIVNOMDEP: 'NARIÑO',
        DIVNOMMUN: 'PASTO',
        DIVNOMPUE: `PUESTO PRUEBA ${p + 1}`,
        DIVDIRPUE: `CALLE ${p + 1}`,
        DIVNOMLOC: 'COMUNA 1',
      })),
    )
  }
  await q(
    `INSERT INTO public.census_records (cedula, "depCode", "munCode", "zonCode", "pueCode", mesa, "importRunId")
     SELECT c, '52', '001', '01', lpad(((i % 5) + 1)::text, 2, '0'), ((i % 20) + 1)::text, 'prueba-escala'
     FROM unnest($1::text[]) WITH ORDINALITY AS t(c, i) ON CONFLICT (cedula) DO NOTHING`,
    [cedulas.slice(0, 40_000)],
  )
  r = await call('POST', '/census/cross', admin)
  ok(
    'censo',
    r.status === 201 && r.data?.total >= N && r.data?.found >= 40_000,
    `cruce con el censo de ${n(r.data?.total)} afiliados: ${r.status}, ${n(r.data?.found)} encontrados en ${s(r.ms)}${msg(r)}`,
  )
  if (ownDivipol) {
    const placed = (await q(`SELECT count(*)::int AS n FROM ${S}.affiliates WHERE "votingPlace" LIKE 'PUESTO PRUEBA%'`))[0].n
    ok('censo', placed === 40_000, `con puesto y mesa: ${n(placed)}`)
  }

  // 3. Registros extra del censo: 15.000 filas, más una cédula repetida (queda la última)
  r = await upload('/census/extra-records/upload', superadmin, [
    ['CEDULA', 'DEPARTAMENTO', 'MUNICIPIO', 'PUESTO', 'DIRECCION', 'MESA'],
    ...extra.map((c) => [c, 'NARIÑO', 'PASTO', 'PUESTO EXTRA', 'CALLE 9', '3']),
    [extra[10], 'NARIÑO', 'PASTO', 'PUESTO EXTRA BIS', 'CALLE 9', '4'],
  ])
  const bis = (await q(`SELECT "placeName" AS p FROM public.census_extra_records WHERE cedula = $1`, [extra[10]]))[0]
  ok(
    'censo',
    r.status === 201 && r.data?.saved === 15_000 && bis?.p === 'PUESTO EXTRA BIS',
    `registros extra: ${r.status}, ${n(r.data?.saved)} guardados en ${s(r.ms)} (la repetida: ${bis?.p})${msg(r)}`,
  )

  // 4. Comparar base externa: 60.000 de los afiliados + 10.000 que no están
  const external = [...cedulas.slice(0, 60_000), ...Array.from({ length: 10_000 }, (_, i) => String(1_300_000_000 + i))]
  r = await upload('/external-cross', admin, [['CEDULA'], ...external.map((c) => [c])])
  ok(
    'comparar',
    r.status === 201 && r.data?.totalExterno === 70_000 && r.data?.totalCoincidencias === 60_000,
    `Comparar ${n(70_000)}: ${r.status}, ${n(r.data?.totalCoincidencias)} coinciden en ${s(r.ms)}${msg(r)}`,
  )

  // 5. Llamadas: carga de 70.000 y la lista
  r = await upload('/calls/bulk-upload', admin, [
    ['CEDULA', 'RESULTADO'],
    ...cedulas.map((c, i) => [c, i % 2 ? 'No contestó' : 'no_contesta']),
  ])
  const called = Array.isArray(r.data) ? r.data.filter((x) => x.success).length : 0
  ok('llamadas', r.status === 201 && called === N, `carga de llamadas: ${r.status}, ${n(called)} entraron en ${s(r.ms)}${msg(r)}`)
  // El historial del Admin va por páginas (punto 58): la primera página y el total
  r = await call('GET', '/calls?limit=50', admin)
  ok(
    'llamadas',
    r.status === 200 && r.data?.total >= N && r.data?.rows?.length === 50,
    `historial de llamadas por páginas: ${r.status}, ${n(r.data?.total)} en total en ${s(r.ms)}${msg(r)}`,
  )
  const callIds = (await q(`SELECT id FROM ${S}.call_logs WHERE "personCedula" = ANY($1::text[])`, [cedulas])).map((x) => x.id)

  // 6. Fotos: URLs de 70.000
  r = await call('POST', '/affiliates/photo-urls', admin, { cedulas })
  ok('fotos', r.status === 201, `URLs de fotos de ${n(N)}: ${r.status} en ${s(r.ms)}${msg(r)}`)

  // 7. Transporte: la distancia a pie de un coordinador con 70.000 (solo mira:
  // nunca «Calcular», que gasta Google). El resumen cuadra y la última página carga.
  r = await call('GET', `/transport/walk/summary?coordinators=${top}&threshold=1000`, admin)
  const counted = Object.values(r.data?.counts ?? {}).reduce((sum, v) => sum + v, 0)
  ok(
    'transporte',
    r.status === 200 && r.data?.total >= N && counted === r.data.total,
    `distancia a pie, resumen de ${n(r.data?.total)}: ${r.status} en ${s(r.ms)}${msg(r)}`,
  )
  r = await call('GET', `/transport/walk/report?coordinators=${top}&threshold=1000&page=${Math.ceil(N / 100)}`, admin)
  ok('transporte', r.status === 200 && r.data?.rows?.length > 0, `distancia a pie, la página ${n(Math.ceil(N / 100))} de la lista: ${r.status} en ${s(r.ms)}${msg(r)}`)

  // 8. Quitar fotos de una ronda a 70.000 afiliados
  const round = await call('POST', '/affiliate-pedagogy/rounds', admin, { name: ROUND })
  r = await call('DELETE', `/affiliate-pedagogy/rounds/${round.data?.id}/photos`, admin, { affiliateCedulas: cedulas, specialCode: code })
  ok('fotos', r.status === 200 && r.data?.removed === 0, `quitar fotos de una ronda a ${n(N)}: ${r.status} en ${s(r.ms)}${msg(r)}`)

  // 9. Borrar: las llamadas, y los afiliados por lista de cédulas
  r = await call('POST', '/calls/bulk-delete', admin, { ids: callIds, specialCode: code })
  ok(
    'borrar',
    r.status === 201 && r.data?.deleted === callIds.length,
    `borrar ${n(callIds.length)} llamadas: ${r.status} en ${s(r.ms)}${msg(r)}`,
  )
  r = await call('POST', '/system/wipe-affiliates-by-cedulas/preview', admin, { cedulas })
  ok(
    'borrar',
    r.status === 201 && r.data?.found === N,
    `vista previa de borrar ${n(N)}: ${r.status}, ${n(r.data?.found)} encontrados${msg(r)}`,
  )
  r = await call('DELETE', '/system/wipe-affiliates-by-cedulas', admin, { cedulas, specialCode: code })
  ok(
    'borrar',
    r.status === 200 && r.data?.deleted === N,
    `borrar ${n(N)} por lista: ${r.status}, ${n(r.data?.deleted)} en ${s(r.ms)}${msg(r)}`,
  )

  // 10. Limpiar personas sin uso (las 70.000 quedaron sueltas)
  await q(`UPDATE ${S}.persons SET "geocodedAt" = now() WHERE cedula = ANY($1)`, [cedulas])
  const preview = await call('GET', '/system/orphaned-persons/preview-delete', admin)
  r = await call('DELETE', '/system/orphaned-persons', admin, { specialCode: code })
  ok(
    'borrar',
    r.status === 200 && preview.data?.persons >= N && r.data?.deleted === preview.data?.persons,
    `limpiar personas sin uso: ${r.status}, ${n(r.data?.deleted)} en ${s(r.ms)}${msg(r)}`,
  )

  // 11. Generar cuentas: 5.000 líderes nuevos (3 partes de 2.000)
  r = await upload('/leaders/bulk-upload', admin, [
    ['CEDULA', 'NOMBRES', 'APELLIDOS', 'COORDINA'],
    ...newLeaders.map((c, i) => [c, 'LIDER ' + i, 'ESCALA', top]),
  ])
  ok('cuentas', r.status === 201, `${n(newLeaders.length)} líderes: ${r.status} en ${s(r.ms)}${msg(r)}`)
  r = await call('POST', '/users/bulk-generate', admin, {
    candidates: newLeaders.map((personCedula) => ({ personCedula, role: 'leader' })),
  })
  const accounts = (await q(`SELECT count(*)::int AS n FROM ${S}.users WHERE "personCedula" = ANY($1)`, [newLeaders]))[0].n
  ok(
    'cuentas',
    r.status === 201 && accounts === newLeaders.length,
    `cuentas de ${n(newLeaders.length)} líderes: ${r.status}, ${n(accounts)} guardadas en ${s(r.ms)}${msg(r)}`,
  )
} finally {
  // Lo que creó la prueba (lo demás ya lo borró ella misma). Cada paso por
  // separado: si uno falla, avisa y sigue con los demás.
  const people = [...cedulas, ...newLeaders]
  const cleanup = [
    [`DELETE FROM ${S}.call_logs WHERE "personCedula" = ANY($1)`, [cedulas]],
    [`DELETE FROM ${S}.affiliate_claim_attempts WHERE "personCedula" = ANY($1)`, [people]],
    // Cada líder es también afiliado de sí mismo
    [`DELETE FROM ${S}.affiliates WHERE "personCedula" = ANY($1) OR "leaderCedula" = ANY($2)`, [people, newLeaders]],
    [`DELETE FROM ${S}.affiliate_pedagogy_flags WHERE "affiliateCedula" = ANY($1)`, [cedulas]],
    [`DELETE FROM ${S}.users WHERE "personCedula" = ANY($1)`, [newLeaders]],
    [`DELETE FROM ${S}.leaders WHERE "personCedula" = ANY($1)`, [newLeaders]],
    [`DELETE FROM ${S}.persons WHERE cedula = ANY($1)`, [people]],
    [`DELETE FROM ${S}.affiliate_pedagogy_rounds WHERE name = $1`, [ROUND]],
    [`DELETE FROM public.census_records WHERE "importRunId" = 'prueba-escala'`, []],
    [`DELETE FROM public.census_extra_records WHERE cedula = ANY($1)`, [extra]],
  ]
  for (const [sql, params] of cleanup) {
    try {
      await q(sql, params)
    } catch (err) {
      console.log(`No se pudo limpiar (${sql.slice(0, 60)}…): ${err.message}`)
    }
  }
  if (ownDivipol) rmSync(DIVIPOL, { force: true })
  await db.end()
}

console.log(`\n${results.filter(Boolean).length}/${results.length} OK`)
process.exit(results.every(Boolean) ? 0 : 1)
