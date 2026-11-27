import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, accountFor, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, putPersonPhoto, sqlCopy } from '../lib.mjs'
const require = createRequire(new URL('../../../backend-eve/package.json', import.meta.url))

// Fotos (hallazgos n.º 42 y 43; docs/contexto.md, punto 53, tanda 4), en una campaña nueva de la copia, con el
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

function photoExists(Key) {
  const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3')
  const s3 = new S3Client({
    region: process.env.AWS_REGION,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
  })
  return s3.send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET_IMAGENES, Key })).then(
    () => true,
    () => false,
  )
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
