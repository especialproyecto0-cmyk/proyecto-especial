import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { request, session } from '../../lib/api.mjs'
import { API_URL } from '../../lib/env.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, getOk, makeCampaign, makeCoordinator, makeLeader, ok, putPersonPhoto, sqlCopy, upload } from '../lib.mjs'
const require = createRequire(new URL('../../../backend-eve/package.json', import.meta.url))

// Código y respaldos (hallazgos n.º 40, 41 y 44; docs/contexto.md, punto 53, tanda 3), en campañas nuevas de la copia.
// Maneja el código de seguridad de esas campañas: sin capturas, ni videos, ni trazas. Cada prueba va por su lado.
test.use(PRIVATE)

const F = 75
const backupsOf = async (campaignId, reason) =>
  (await getOk('/platform/backups', 'superadmin')).backups.filter(
    (b) => (!reason || b.reason === reason) && (b.campaigns ?? []).some((c) => c.id === campaignId),
  )
const clearCodeAttempts = (id) => sqlCopy(`DELETE FROM public.login_attempts WHERE key LIKE '%codigo-seguridad:${Number(id)}:%'`)

async function campaignWithLeader(label, n) {
  const C = await makeCampaign(label)
  await ok('POST', '/groups', C.admin, { code: `R${n}${RUN}`, name: `GRUPO ${n} ${RUN}` })
  const c = await makeCoordinator(F, n, { as: C.admin })
  const l = await makeLeader(F, n + 1, c.cedula, { as: C.admin })
  return { C, c, l }
}

test('[res-codigo-espacios] Con el código bien pero con espacios (como al pegarlo), el borrado igual deja su respaldo antes (n.º 40)', async () => {
  const { C, l } = await campaignWithLeader('QA RESPALDO CODIGO', 1)
  const reason = 'Borrar un líder con sus afiliados'
  expect(await backupsOf(C.id, reason)).toHaveLength(0)
  await ok('DELETE', `/system/wipe-leader/${l.cedula}`, C.admin, { specialCode: ` ${C.code} ` })
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.leaders`)), 'se borró').toBe(0)
  expect(await backupsOf(C.id, reason), 'con su respaldo de antes').toHaveLength(1)
})

test('[res-sin-codigo] Sin el código, o con uno malo, no se borra nada y tampoco se guarda un respaldo (n.º 41)', async () => {
  const { C, c } = await campaignWithLeader('QA RESPALDO SIN CODIGO', 11)
  try {
    for (const [method, path, body] of [
      ['DELETE', '/system/wipe-all', {}],
      ['DELETE', `/system/wipe-coordinator/${c.cedula}`, { specialCode: 'no-es-el-codigo' }],
      ['DELETE', '/system/wipe-affiliates-by-cedulas', { cedulas: [c.cedula] }],
      ['POST', '/calls/bulk-delete', { ids: [1] }],
    ]) {
      const r = await request(method, path, { token: C.admin.token, body })
      expect(r.status, `${method} ${path}`).toBe(400)
    }
  } finally {
    clearCodeAttempts(C.id)
  }
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.coordinators`)), 'no se borró nada').toBe(1)
  expect(await backupsOf(C.id), 'ningún respaldo para nada').toHaveLength(0)
})

test('[res-copia-subida] Borrar la copia subida de un respaldo no se lleva las fotos de la campaña eliminada (n.º 44)', async () => {
  test.skip(!process.env.S3_BUCKET_IMAGENES || !process.env.S3_ENDPOINT, 'necesita el simulador de fotos')
  const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3')
  const s3 = new S3Client({
    region: process.env.AWS_REGION,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
  })
  const exists = (Key) =>
    s3.send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET_IMAGENES, Key })).then(
      () => true,
      () => false,
    )

  const { C, c } = await campaignWithLeader('QA RESPALDO FOTOS', 21)
  await putPersonPhoto(c.cedula, Buffer.from(FOTOS[0], 'base64'), C.admin)
  const key = sqlCopy(`SELECT "photoPath" FROM campaign_${Number(C.id)}.persons WHERE cedula = '${c.cedula}'`)
  expect(await exists(key), 'la foto está').toBe(true)

  // Se elimina la campaña: queda el respaldo de antes, con el que se puede traer de vuelta (y sus fotos)
  await ok('PATCH', `/platform/campaigns/${C.id}`, 'superadmin', { active: false })
  await ok('DELETE', `/platform/campaigns/${C.id}`, 'superadmin', { confirmName: C.name })
  const [stored] = (await getOk('/platform/backups', 'superadmin')).backups.filter((b) => b.reason === `Eliminar la campaña "${C.name}"`)
  expect(stored, 'el respaldo de antes de eliminarla').toBeTruthy()
  expect(await exists(key), 'mientras esté ese respaldo, la foto se queda').toBe(true)

  // El Super Admin lo baja, lo sube para revisarlo y borra esa copia subida
  const sa = await session('superadmin')
  const file = Buffer.from(
    await (await fetch(`${API_URL}/platform/backups/${stored.id}/download?for=excel`, { headers: { authorization: `Bearer ${sa.token}` } })).arrayBuffer(),
  )
  const up = await upload('/platform/backups/upload', 'superadmin', { name: 'respaldo.gz', type: 'application/gzip', bytes: file })
  expect(up.status, 'se subió').toBeLessThan(300)
  expect(up.data.meta.id).not.toBe(stored.id)
  await ok('DELETE', `/platform/backups/${up.data.meta.id}`, 'superadmin')
  expect(await exists(key), 'borrar la copia subida no se lleva la foto').toBe(true)

  // Borrar el respaldo guardado (ya no hay cómo traerla): ahí sí se van sus fotos, como cuando vence
  await ok('DELETE', `/platform/backups/${stored.id}`, 'superadmin')
  expect(await exists(key), 'sin respaldo, la foto se va').toBe(false)
})
