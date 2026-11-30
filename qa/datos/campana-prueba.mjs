// Llena la campaña de prueba de la QA (la de los usuarios de qa/.env.qa) con lo que las pruebas del
// navegador necesitan ver para probar algo de verdad: el censo cruzado (puestos, mesas y localidades),
// fotos de personas y de volantes (aprobadas, rechazadas y por revisar), llamadas, cédulas cruzadas
// entre líderes, cumpleaños, visitas del pedagogo y afiliados marcados para eliminar.
//
// ESTE SÍ ESCRIBE: solo con QA_DATOS=1, la API y la base en localhost. Nunca contra la real.
// Se corre una vez sobre la base de prueba y después se guarda una copia de esa base:
//
//   QA_DATOS=1 QA_DATABASE_URL=postgres://…@localhost/evesim node datos/campana-prueba.mjs
//
// El censo se sube como Super Admin (como en la app): reemplaza el censo de toda la base local.
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API_URL } from '../lib/env.mjs'
import { request, session } from '../lib/api.mjs'
import { FOTOS } from './fotos-prueba.mjs'

const DB_URL = process.env.QA_DATABASE_URL ?? ''
const isLocal = (url) => /^[a-z]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)
if (process.env.QA_DATOS !== '1' || !isLocal(API_URL) || !isLocal(DB_URL)) {
  console.error('Esto escribe: solo con QA_DATOS=1, la API y QA_DATABASE_URL en localhost.')
  process.exit(1)
}

const req = createRequire(new URL('../../backend-eve/package.json', import.meta.url))
const { Client } = req('pg')
const { DBFFile } = req('dbffile')
const XLSX = req('xlsx')
const db = new Client({ connectionString: DB_URL })
await db.connect()

const photo = (i) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(role, method, path, body) {
  const r = await request(method, path, { role, body })
  if (r.status >= 300) throw new Error(`${method} ${path} como ${role}: HTTP ${r.status} ${JSON.stringify(r.data)?.slice(0, 300)}`)
  return r.data
}

async function upload(role, path, fields) {
  const token = (await session(role)).token
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v.blob ?? v, v.name)
  const res = await fetch(API_URL + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`POST ${path} como ${role}: HTTP ${res.status} ${JSON.stringify(data)?.slice(0, 300)}`)
  return data
}

// Sube la foto y su miniatura a Amazon (aquí, el simulador local) con el permiso firmado
async function putPhoto(ticket, i) {
  for (const part of [ticket.photo, ticket.thumb]) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([photo(i)], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`Amazon respondió ${res.status} al subir una foto (¿está prendido el simulador?)`)
  }
}

const admin = await session('admin')
if (!admin) throw new Error('Falta QA_ADMIN en qa/.env.qa')
const campaignId = admin.user.campaign?.id ?? admin.user.campaignId
const schema = `campaign_${Number(campaignId)}`
const { rows: coordinators } = await db.query(`SELECT "personCedula" AS c FROM ${schema}.coordinators ORDER BY 1`)
const { rows: leaders } = await db.query(`SELECT "personCedula" AS c, "coordinatorCedula" AS coord FROM ${schema}.leaders ORDER BY 1`)
const { rows: affiliates } = await db.query(`SELECT "personCedula" AS c, "leaderCedula" AS leader FROM ${schema}.affiliates ORDER BY 1`)
console.log(`Campaña de prueba ${campaignId}: ${coordinators.length} coordinadores, ${leaders.length} líderes, ${affiliates.length} afiliados`)
const done = []

// 1. Censo: 12 puestos en 4 localidades; 6 de cada 7 afiliados están en el censo
{
  const dir = mkdtempSync(join(tmpdir(), 'qa-censo-'))
  const LOCALIDADES = ['NORTE CENTRO HISTORICO', 'RIOMAR', 'SUROCCIDENTE', 'METROPOLITANA']
  const puestos = Array.from({ length: 12 }, (_, k) => ({
    DIVDEP: '08',
    DIVMUN: '001',
    DIVZON: String(Math.floor(k / 4) + 1).padStart(2, '0'),
    DIVPUE: String((k % 4) + 1).padStart(2, '0'),
    DIVNOMDEP: 'ATLANTICO',
    DIVNOMMUN: 'BARRANQUILLA',
    DIVNOMPUE: `COLEGIO DE PRUEBA ${k + 1}`,
    DIVDIRPUE: `CALLE ${40 + k} # ${20 + k}-${10 + k}`,
    DIVNOMLOC: LOCALIDADES[k % LOCALIDADES.length],
  }))
  const divipol = await DBFFile.create(join(dir, 'divipol.dbf'), [
    { name: 'DIVDEP', type: 'C', size: 2 },
    { name: 'DIVMUN', type: 'C', size: 3 },
    { name: 'DIVZON', type: 'C', size: 2 },
    { name: 'DIVPUE', type: 'C', size: 2 },
    { name: 'DIVNOMDEP', type: 'C', size: 30 },
    { name: 'DIVNOMMUN', type: 'C', size: 30 },
    { name: 'DIVNOMPUE', type: 'C', size: 60 },
    { name: 'DIVDIRPUE', type: 'C', size: 60 },
    { name: 'DIVNOMLOC', type: 'C', size: 30 },
  ])
  await divipol.appendRecords(puestos)
  const censo = await DBFFile.create(join(dir, 'censo.dbf'), [
    { name: 'CENCED', type: 'C', size: 15 },
    { name: 'CENDEP', type: 'C', size: 2 },
    { name: 'CENMUN', type: 'C', size: 3 },
    { name: 'CENZON', type: 'C', size: 2 },
    { name: 'CENPUE', type: 'C', size: 2 },
    { name: 'CENMESA', type: 'C', size: 4 },
  ])
  const people = [...new Set([...coordinators, ...leaders, ...affiliates].map((p) => p.c))]
  const inCenso = people.filter((_, i) => i % 7 !== 3)
  await censo.appendRecords(
    inCenso.map((cedula, i) => {
      const p = puestos[i % puestos.length]
      return { CENCED: cedula, CENDEP: '08', CENMUN: '001', CENZON: p.DIVZON, CENPUE: p.DIVPUE, CENMESA: String((i % 9) + 1) }
    }),
  )
  const file = (name) => ({ blob: new Blob([readFileSync(join(dir, name))]), name })
  await upload('superadmin', '/census/upload', { censoFile: file('censo.dbf'), divipolFile: file('divipol.dbf') })
  rmSync(dir, { recursive: true })
  // La importación corre aparte: se espera a que termine con los registros en la base
  for (let i = 0; i < 120; i++) {
    await sleep(1000)
    const s = await call('admin', 'GET', '/census/censo-import-status')
    if (!s.running && s.recordsInDb > 0) break
  }
  const cross = await call('admin', 'POST', '/census/cross')
  done.push(`censo: ${puestos.length} puestos; cruce: ${JSON.stringify(cross)}`)
}

// 2. Fotos de personas (las pone el Admin): los coordinadores, 2 de cada 3 líderes y la mitad de los afiliados
{
  const cedulas = [
    ...coordinators.map((p) => p.c),
    ...leaders.filter((_, i) => i % 3 !== 2).map((p) => p.c),
    ...affiliates.filter((_, i) => i % 2 === 0).map((p) => p.c),
  ]
  let saved = 0
  for (let i = 0; i < cedulas.length; i += 50) {
    const { tickets } = await call('admin', 'POST', '/person-photos/bulk/tickets', { cedulas: cedulas.slice(i, i + 50) })
    const items = []
    for (const [k, t] of tickets.entries()) {
      await putPhoto(t, i + k)
      items.push({ cedula: t.cedula, photoPath: t.key })
    }
    const s = await call('admin', 'POST', '/person-photos/bulk/save', { items, replace: false })
    saved += (s.results ?? []).filter((x) => x.status === 'saved').length
  }
  done.push(`fotos de personas: ${saved}`)
}

// 3. Fotos de volantes: el líder de prueba las sube; el Admin aprueba unas, rechaza otras y deja otras por revisar
{
  const me = (await session('leader'))?.user?.personCedula
  const mine = affiliates.filter((a) => a.leader === me)
  const states = { approved: 0, rejected: 0, uploaded: 0 }
  for (const [i, a] of mine.slice(0, 6).entries()) {
    const ticket = await call('leader', 'GET', `/affiliates/${a.c}/upload-signature`)
    await putPhoto(ticket, i + 1)
    await call('leader', 'PATCH', `/affiliates/${a.c}/upload-photo`, { photoUrl: ticket.key })
    const decision = ['approved', 'approved', 'rejected', 'uploaded', 'approved', 'uploaded'][i]
    if (decision !== 'uploaded') await call('admin', 'PATCH', `/affiliates/${a.c}/review`, { decision })
    states[decision]++
  }
  done.push(`fotos de volantes del líder de prueba: ${JSON.stringify(states)}`)
}

// 4. Llamadas: el llamador de prueba llama a los primeros de su lista con distintos resultados.
// Un llamador solo ve lo que le asignan: si no tiene nada, se le dan los líderes del primer coordinador.
{
  const mine = await call('llamador', 'GET', '/calls/my-assignments')
  if (!mine.coordinators && !mine.leaders) {
    const caller = (await session('llamador')).user.personCedula
    await call('admin', 'POST', '/calls/assignments', { callerCedula: caller, coordinatorCedulas: [coordinators[0].c] })
    done.push('al llamador se le asignó un coordinador')
  }
  const page = await call('llamador', 'GET', '/calls/affiliates/page?limit=20&offset=0')
  const list = page.items ?? page.rows ?? []
  const RESULTS = ['confirmado', 'no_contesta', 'volver_a_llamar', 'confirmado', 'numero_equivocado', 'buzon', 'confirmado', 'otro_compromiso']
  let n = 0
  for (const [i, a] of list.slice(0, RESULTS.length).entries()) {
    const cedula = a.personCedula ?? a.cedula
    const result = RESULTS[i]
    const body = { personCedula: cedula, result, note: 'Llamada de prueba (QA)' }
    if (result === 'volver_a_llamar') body.callbackAt = new Date(Date.now() + 2 * 86400000).toISOString()
    await call('llamador', 'POST', '/calls', body)
    n++
  }
  done.push(`llamadas: ${n}`)
}

// 5. Cédulas cruzadas: un Excel con 3 afiliados que ya son de otro líder (quedan como cruces, no entran).
// Van con su mismo nombre: hoy la carga le pone a la persona el nombre de la fila aunque no entre.
{
  const staff = new Set([...coordinators, ...leaders].map((p) => p.c))
  const picked = affiliates.filter((a) => !staff.has(a.c)).slice(0, 3)
  const { rows: names } = await db.query(`SELECT cedula, "firstName", "lastName" FROM ${schema}.persons WHERE cedula = ANY($1)`, [picked.map((a) => a.c)])
  const nameOf = new Map(names.map((p) => [p.cedula, p]))
  const others = picked.map((a) => {
    const other = leaders.find((l) => l.c !== a.leader)
    return [other.c, a.c, nameOf.get(a.c).firstName, nameOf.get(a.c).lastName]
  })
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS'], ...others]), 'Afiliados')
  const file = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  const r = await upload('admin', '/affiliates/bulk-upload', { file: { blob: new Blob([file]), name: 'cruces.xlsx' } })
  done.push(`cruces: ${(Array.isArray(r) ? r : []).filter((x) => !x.success).length} cédulas que ya eran de otro líder`)
}

// 6. Cumpleaños: hoy, esta semana, este mes y el que viene (fechas con años distintos para las edades)
{
  const today = new Date(Date.now() - 5 * 3600000)
  const people = [...new Set([...coordinators, ...leaders, ...affiliates].map((p) => p.c))]
  const offsets = [0, 0, 3, 5, 12, 20, 34, 40, 75, 200]
  let n = 0
  for (const [i, cedula] of people.entries()) {
    const d = new Date(today.getTime() + offsets[i % offsets.length] * 86400000)
    const birth = `${1955 + ((i * 7) % 50)}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d.getUTCDate(), 28)).padStart(2, '0')}`
    await db.query(`UPDATE ${schema}.persons SET "birthDate" = $1 WHERE cedula = $2 AND "birthDate" IS NULL`, [birth, cedula])
    n++
  }
  done.push(`cumpleaños: ${n} personas`)
}

// 7. Pedagogía: visitas del pedagogo a sus líderes (bien, volver a ver y para eliminar)
{
  const myLeaders = async () => {
    const mine = (await call('pedagogo', 'GET', '/pedagogy/my-leaders').catch(() => [])) ?? []
    return Array.isArray(mine) ? mine : (mine.leaders ?? [])
  }
  let list = await myLeaders()
  if (list.length < 4) {
    // Con pocos líderes no alcanzan los tres resultados: se le asigna un coordinador más
    const pedagogoCedula = (await session('pedagogo')).user.personCedula
    const mineSet = new Set(list.map((l) => l.personCedula ?? l.cedula))
    const other = coordinators.find((c) => !leaders.some((l) => l.coord === c.c && mineSet.has(l.c)))
    if (other) await call('admin', 'POST', '/pedagogy/assignments', { pedagogoCedula, coordinatorCedula: other.c })
    list = await myLeaders()
  }
  const STATUS = ['ok', 'revisit', 'ok', 'flagged']
  let n = 0
  let photos = 0
  for (const [i, l] of list.slice(0, STATUS.length).entries()) {
    const note = await call('pedagogo', 'POST', '/pedagogy/notes', {
      leaderCedula: l.personCedula ?? l.cedula,
      status: STATUS[i],
      hasPublicity: i % 2 === 0,
      addressCorrect: true,
      phoneCorrect: i !== 1,
      ...(i === 1 ? { suggestedPhone: '3009998877' } : {}),
      notes: 'Visita de prueba (QA)',
    })
    n++
    // La primera visita lleva la foto del líder y la de la casa (así su ficha tiene varias fotos)
    if (i === 0 && note?.id) {
      for (const [k, type] of ['leader', 'house'].entries()) {
        const ticket = await call('pedagogo', 'GET', `/pedagogy/notes/${note.id}/upload-signature?type=${type}`)
        await putPhoto(ticket, k)
        await call('pedagogo', 'PATCH', `/pedagogy/notes/${note.id}/photo`, { type, photoPath: ticket.key })
        photos++
      }
    }
  }
  done.push(`visitas del pedagogo: ${n} (con ${photos} fotos)`)
}

// 8. Pedagogía de afiliados: una ronda y dos afiliados marcados para eliminar
{
  const rounds = await call('admin', 'GET', '/affiliate-pedagogy/rounds')
  const round = (Array.isArray(rounds) ? rounds : (rounds.rounds ?? []))[0] ?? (await call('admin', 'POST', '/affiliate-pedagogy/rounds', { name: 'Ronda de prueba' }))
  const listOf = (x) => (Array.isArray(x) ? x : (x?.leaders ?? []))
  let myLeaders = listOf(await call('pedagogo_afiliados', 'GET', `/affiliate-pedagogy/my-leaders?roundId=${round.id}`))
  if (!myLeaders.length) {
    // Sin líderes asignados en esta ronda: se le asignan los dos primeros
    const pedagogoCedula = (await session('pedagogo_afiliados')).user.personCedula
    await call('admin', 'POST', '/affiliate-pedagogy/assignments/bulk', { roundId: round.id, pedagogoCedula, leaderCedulas: leaders.slice(0, 2).map((l) => l.c) })
    myLeaders = listOf(await call('pedagogo_afiliados', 'GET', `/affiliate-pedagogy/my-leaders?roundId=${round.id}`))
  }
  let n = 0
  if (myLeaders.length) {
    const first = myLeaders[0].personCedula ?? myLeaders[0].cedula
    const list = await call('pedagogo_afiliados', 'GET', `/affiliate-pedagogy/leaders/${first}/affiliates?roundId=${round.id}`)
    const items = Array.isArray(list) ? list : (list.affiliates ?? list.items ?? [])
    for (const [i, a] of items.slice(0, 2).entries()) {
      await call('pedagogo_afiliados', 'PATCH', `/affiliate-pedagogy/affiliates/${a.personCedula ?? a.cedula}/flag`, {
        roundId: round.id,
        reason: ['no_vive_aqui', 'no_ubicado'][i],
        comment: 'Marca de prueba (QA)',
      })
      n++
    }
  }
  done.push(`ronda de pedagogía de afiliados «${round.name}»: ${n} marcados para eliminar`)
}

// 9. Los puestos de prueba ubicados en el mapa, en Barranquilla (en la app los ubica el Super Admin)
{
  const r = await db.query(
    `UPDATE public.voting_places
        SET lat = 10.955 + (substring(name from '[0-9]+$')::int % 4) * 0.015,
            lng = -74.84 + (substring(name from '[0-9]+$')::int / 4) * 0.02,
            precision = 'exacto'
      WHERE name LIKE 'COLEGIO DE PRUEBA %' AND lat IS NULL`,
  )
  done.push(`puestos ubicados en el mapa: ${r.rowCount}`)
}

// 10. Dos afiliados nuevos del líder de prueba, todavía sin cruzar con el censo (entraron después del cruce)
{
  const me = (await session('leader'))?.user?.personCedula
  let n = 0
  for (const [i, name] of [['SOFIA', 'NUEVA CRUCE'], ['MATEO', 'NUEVO CRUCE']].entries()) {
    const cedula = `10990000${String(i + 1).padStart(2, '0')}`
    const exists = await db.query(`SELECT 1 FROM ${schema}.affiliates WHERE "personCedula" = $1`, [cedula])
    if (exists.rowCount) continue
    await call('admin', 'POST', '/affiliates', { cedula, firstName: name[0], lastName: name[1], phone: `30099900${i}${i}`, leaderCedula: me })
    n++
  }
  done.push(`afiliados sin cruzar del líder de prueba: ${n}`)
}

await db.end()
console.log(done.map((d) => `✓ ${d}`).join('\n'))
