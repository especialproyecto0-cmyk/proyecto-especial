import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, accountFor, cedulaOf, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, putPersonPhoto, sqlCopy } from '../lib.mjs'
const require = createRequire(new URL('../../../backend-eve/package.json', import.meta.url))

// Fotos (hallazgos n.º 42, 43, 103 y 104; docs/contexto.md, puntos 53 y 90), en una campaña nueva de la copia, con el
// simulador de fotos. Maneja pases y permisos de subida: sin capturas, ni videos, ni trazas. Cada prueba va por su lado.
test.use(PRIVATE)

const F = 76
const camp = {}
let A, c, l, leader, coordinator

const schema = () => `campaign_${Number(camp.id)}`
const jpeg = (i) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const as = (token, method, path, body) => request(method, path, { token, body })
const hasS3 = () => Boolean(process.env.S3_BUCKET_IMAGENES && process.env.S3_ENDPOINT)

// Subir directo al simulador con un permiso firmado, como lo hace el celular
async function postWith(part, bytes) {
  const form = new FormData()
  for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
  form.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'foto.jpg')
  return (await fetch(part.url, { method: 'POST', body: form })).status
}

function simulator() {
  const { S3Client } = require('@aws-sdk/client-s3')
  return new S3Client({
    region: process.env.AWS_REGION,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
  })
}

function photoExists(Key) {
  const { HeadObjectCommand } = require('@aws-sdk/client-s3')
  return simulator()
    .send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET_IMAGENES, Key }))
    .then(
      () => true,
      () => false,
    )
}

// Lo que hay guardado en esa llave (para ver cuál foto quedó)
async function photoBytes(Key) {
  const { GetObjectCommand } = require('@aws-sdk/client-s3')
  const out = await simulator().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET_IMAGENES, Key }))
  return Buffer.from(await out.Body.transformToByteArray())
}

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA FOTOS'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l = await makeLeader(F, 2, c.cedula, { as: A })
  leader = await accountFor(A, l.cedula, 'leader')
  coordinator = await accountFor(A, c.cedula, 'coordinator')
  const until = new Date(Date.now() + 86_400_000).toISOString()
  await ok('PATCH', '/coordinator-access', A, { cedulas: [c.cedula], set: { digitEnabled: true, digitUntil: until } })
})

test('[fot-aprobada] Una foto de volante aprobada no la cambia el líder con un permiso que pidió antes (n.º 42)', async () => {
  test.skip(!hasS3(), 'necesita el simulador de fotos')
  const a = await makeAffiliate(F, 3, l.cedula, { as: A })
  const ticket = await ok('GET', `/affiliates/${a.cedula}/upload-signature`, leader)
  for (const part of [ticket.photo, ticket.thumb]) expect(await postWith(part, jpeg(0))).toBeLessThan(300)
  await ok('PATCH', `/affiliates/${a.cedula}/upload-photo`, leader, { photoUrl: ticket.key })
  await ok('PATCH', `/affiliates/${a.cedula}/review`, A, { decision: 'approved' })

  // Con el permiso de antes (vale 10 minutos) el líder sube otra directo a Amazon
  for (const part of [ticket.photo, ticket.thumb]) await postWith(part, jpeg(1))
  const { url } = await ok('GET', `/affiliates/${a.cedula}/photo-url`, A)
  const seen = Buffer.from(await (await fetch(url)).arrayBuffer())
  expect(seen.equals(jpeg(0)), 'la aprobada sigue siendo la que se revisó').toBe(true)
  expect(sqlCopy(`SELECT "photoStatus" FROM ${schema()}.affiliates WHERE "personCedula" = '${a.cedula}'`)).toBe('approved')
  // Y por la app tampoco la puede cambiar
  expect((await as(leader.token, 'GET', `/affiliates/${a.cedula}/upload-signature`)).status).toBe(403)
})

test('[fot-coordinador] El coordinador no puede borrar la foto de su líder que solo el Admin cambia (n.º 43)', async () => {
  test.skip(!hasS3(), 'necesita el simulador de fotos')
  await putPersonPhoto(l.cedula, jpeg(2), A)
  const key = sqlCopy(`SELECT "photoPath" FROM ${schema()}.persons WHERE cedula = '${l.cedula}'`)
  expect(await photoExists(key), 'el líder tiene su foto').toBe(true)

  // El coordinador «guarda» como foto nueva la que ya tiene el líder
  const r = await as(coordinator.token, 'POST', `/coordinator-digit/person-photo/${l.cedula}`, { photoPath: key })
  expect(r.status).toBe(409)
  expect(r.data?.message).toBe('Ya tiene foto. Para cambiarla, comunícate con el admin.')
  expect(await photoExists(key), 'la foto del líder sigue en Amazon').toBe(true)
  expect(sqlCopy(`SELECT "photoPath" FROM ${schema()}.persons WHERE cedula = '${l.cedula}'`)).toBe(key)
})

test('[fot-traspaso] Al pasar un afiliado a otro líder, el anterior no le cambia la foto con un permiso que pidió antes (n.º 104)', async () => {
  test.skip(!hasS3(), 'necesita el simulador de fotos')
  const l2 = await makeLeader(F, 4, c.cedula, { as: A })
  const leader2 = await accountFor(A, l2.cedula, 'leader')
  const a = await makeAffiliate(F, 5, l.cedula, { as: A })
  const first = await ok('GET', `/affiliates/${a.cedula}/upload-signature`, leader)
  for (const part of [first.photo, first.thumb]) expect(await postWith(part, jpeg(0))).toBeLessThan(300)
  await ok('PATCH', `/affiliates/${a.cedula}/upload-photo`, leader, { photoUrl: first.key })
  expect(await photoExists(first.key), 'lo subido pasa a la foto del afiliado y la subida no queda').toBe(false)

  // Pide otro permiso y, antes de usarlo, el Admin pasa el afiliado a otro líder
  const kept = await ok('GET', `/affiliates/${a.cedula}/upload-signature`, leader)
  await ok('PATCH', `/affiliates/${a.cedula}`, A, { leaderCedula: l2.cedula })
  // Con el permiso de antes sube otra directo a Amazon: queda en su camino de subida, no en la foto del afiliado
  for (const part of [kept.photo, kept.thumb]) await postWith(part, jpeg(1))
  const { url } = await ok('GET', `/affiliates/${a.cedula}/photo-url`, leader2)
  const seen = Buffer.from(await (await fetch(url)).arrayBuffer())
  expect(seen.equals(jpeg(0)), 'el líder nuevo sigue viendo la que se subió antes del traspaso').toBe(true)
  // Y no la puede registrar
  expect((await as(leader.token, 'PATCH', `/affiliates/${a.cedula}/upload-photo`, { photoUrl: kept.key })).status).toBe(403)
})

test('[fot-registro] La foto de un registro ya verificado no la cambia el coordinador con un permiso que pidió antes (n.º 103)', async () => {
  test.skip(!hasS3(), 'necesita el simulador de fotos')
  const asC = (method, path, body) => as(coordinator.token, method, path, body)
  const r = await asC('POST', '/coordinator-digit/affiliates', {
    leaderCedula: l.cedula,
    cedula: cedulaOf(F, 6),
    firstName: `REGISTRO ${F}6`,
    lastName: `QA ${RUN}`,
    phone: '3001234506',
    address: 'CALLE 6 #6-10',
  })
  expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
  const id = Number(r.data.id)
  const first = (await asC('GET', `/coordinator-digit/drafts/${id}/photo-ticket`)).data
  for (const part of [first.photo, first.thumb]) expect(await postWith(part, jpeg(0))).toBeLessThan(300)
  expect((await asC('POST', `/coordinator-digit/drafts/${id}/photo`, { photoPath: first.key })).status).toBeLessThan(300)
  const saved = sqlCopy(`SELECT "photoPath" FROM ${schema()}.digitizer_drafts WHERE id = ${id}`)
  expect(saved, 'el registro guarda su propia copia, no la llave del permiso').not.toBe(first.key)

  // Pide otro permiso y, antes de usarlo, el Admin verifica el registro
  const kept = (await asC('GET', `/coordinator-digit/drafts/${id}/photo-ticket`)).data
  await ok('POST', `/coordinator-verify/drafts/${id}`, A, { decision: 'ok' })
  for (const part of [kept.photo, kept.thumb]) await postWith(part, jpeg(1))
  expect((await photoBytes(saved)).equals(jpeg(0)), 'la verificada sigue siendo la que se revisó').toBe(true)
  expect((await asC('POST', `/coordinator-digit/drafts/${id}/photo`, { photoPath: kept.key })).status).toBe(403)
})
