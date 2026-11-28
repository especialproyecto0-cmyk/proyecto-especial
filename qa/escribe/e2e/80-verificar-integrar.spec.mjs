import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { PRIVATE, RUN, loginAs, makeCampaign, makeCoordinator, ok, sqlCopy } from '../lib.mjs'

// Verificar otra campaña e integrar (los «por validar» 6 y 7 de la pasada 1 de la fase 4 de seguridad;
// docs/contexto.md, punto 53), en campañas nuevas de la copia: lo que debe pasar. Maneja pases: sin capturas, ni
// videos, ni trazas. Cada prueba va por su lado; los respaldos que crea se borran al final.
test.use(PRIVATE)

const F = 80
const as = (token, method, path, body) => request(method, path, { token, body })
const inCampaign = (id, table, cedula) =>
  Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(id)}.${table} WHERE "personCedula" = '${cedula}'`))

// Origen con un coordinador, destino con su verificador (digitador con «Verificar»), la verificación prendida y el
// coordinador asignado a ese verificador
async function verifying(label, n) {
  const S = await makeCampaign(`QA ${label} ORIGEN`)
  const D = await makeCampaign(`QA ${label} DESTINO`)
  await ok('POST', '/groups', S.admin, { code: `O${n}${RUN}`.slice(0, 12), name: `GRUPO ORIGEN ${RUN}` })
  const c = await makeCoordinator(F, n, { as: S.admin })
  const V = await verifierOf(D, n)
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: D.id, enabled: true })
  await ok('PATCH', '/platform/verify/assignments', 'superadmin', {
    sourceId: S.id,
    coordinators: [c.cedula],
    verifierUsername: V.username,
  })
  return { S, D, c, V }
}

async function verifierOf(D, n) {
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  const d = await ok('POST', '/digitizers', D.admin, { firstName: 'VERIFICADOR', lastName: `${n} ${RUN}`, scope: { verify: true } })
  const login = await loginAs(d.username, d.password)
  return { username: d.username, token: login.body.access_token }
}

const approve = (S, V, cedula) => ok('POST', `/campaign-verify/${S.id}/records/${cedula}`, V, { decision: 'ok' })

test('[val-verif-destino] Lo aprobado para un destino no entra a otro si se cambia el destino de la verificación', async () => {
  const { S, D, c, V } = await verifying('VERIF DESTINO', 1)
  await approve(S, V, c.cedula)
  // El Super Admin pasa la verificación a otra campaña destino, que nunca revisó a nadie
  const B = await makeCampaign('QA VERIF OTRO DESTINO')
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: B.id, enabled: true })
  await ok('POST', '/platform/integrate', 'superadmin', { sourceId: S.id, destinationId: B.id })
  expect(inCampaign(B.id, 'coordinators', c.cedula), 'lo aprobado para el otro destino no entra').toBe(0)
  expect(inCampaign(D.id, 'coordinators', c.cedula)).toBe(0)
})

test('[val-verif-suspendida] Con la campaña de origen suspendida, quien la verifica ya no la ve ni la cambia', async () => {
  const { S, c, V } = await verifying('VERIF SUSPENDIDA', 2)
  expect((await as(V.token, 'GET', `/campaign-verify/${S.id}/records/${c.cedula}`)).status, 'antes, sí').toBeLessThan(300)
  await ok('PATCH', `/platform/campaigns/${S.id}`, 'superadmin', { active: false })
  expect((await as(V.token, 'GET', `/campaign-verify/${S.id}/records/${c.cedula}`)).status, 'su ficha').toBeGreaterThanOrEqual(400)
  expect(
    (await as(V.token, 'POST', `/campaign-verify/${S.id}/records/${c.cedula}`, { decision: 'ok' })).status,
    'decidir',
  ).toBeGreaterThanOrEqual(400)
  const sources = await ok('GET', '/campaign-verify/sources', V)
  expect(JSON.stringify(sources), 'no le sale en su lista').not.toContain(S.name)
})

test('[val-verif-restaurada] Una campaña de origen eliminada y restaurada no vuelve a quedar abierta para quien la verificaba', async () => {
  const { S, c, V } = await verifying('VERIF RESTAURADA', 3)
  await ok('PATCH', `/platform/campaigns/${S.id}`, 'superadmin', { active: false })
  await ok('DELETE', `/platform/campaigns/${S.id}`, 'superadmin', { confirmName: S.name })
  const [b] = (await ok('GET', '/platform/backups', 'superadmin')).backups.filter((x) => x.reason === `Eliminar la campaña "${S.name}"`)
  try {
    await ok('POST', `/platform/backups/${b.id}/restore`, 'superadmin', { campaignIds: [S.id], includeShared: false, confirm: 'RESTAURAR' })
    await ok('PATCH', `/platform/campaigns/${S.id}`, 'superadmin', { active: true })
    expect((await as(V.token, 'GET', `/campaign-verify/${S.id}/records/${c.cedula}`)).status, 'su ficha').toBeGreaterThanOrEqual(400)
    expect(
      sqlCopy(`SELECT count(*) FROM public.campaign_verify_setups WHERE "sourceId" = ${Number(S.id)} AND enabled`),
      'la verificación quedó apagada',
    ).toBe('0')
  } finally {
    for (const x of (await ok('GET', '/platform/backups', 'superadmin')).backups.filter((x) => x.campaigns?.some((k) => k.id === S.id)))
      await ok('DELETE', `/platform/backups/${x.id}`, 'superadmin')
  }
})

test('[val-verif-huella] Lo que cambia después de verificar (nacimiento, sexo, foto) vuelve a quedar por verificar y no entra', async () => {
  const { S, D, c, V } = await verifying('VERIF HUELLA', 4)
  await approve(S, V, c.cedula)
  // Después de aprobarlo, en la campaña de origen le cambian el nacimiento y el sexo
  sqlCopy(`UPDATE campaign_${Number(S.id)}.persons SET "birthDate" = '1951-02-03', sex = 'X' WHERE cedula = '${c.cedula}'`)
  await ok('POST', '/platform/integrate', 'superadmin', { sourceId: S.id, destinationId: D.id })
  expect(inCampaign(D.id, 'coordinators', c.cedula), 'no entra con datos que nadie verificó').toBe(0)
  // Se vuelve a verificar y entonces sí
  await approve(S, V, c.cedula)
  await ok('POST', '/platform/integrate', 'superadmin', { sourceId: S.id, destinationId: D.id })
  expect(inCampaign(D.id, 'coordinators', c.cedula)).toBe(1)
})

test('[val-verif-huella-vieja] Al pasar a la huella nueva, lo ya aprobado sin cambios sigue aprobado y lo cambiado vuelve a verificarse', async () => {
  const rules = await import(new URL('../../../backend-eve/dist/campaign-verify/verify-rules.js', import.meta.url).href)
  const { S, D, c, V } = await verifying('VERIF HUELLA VIEJA', 5)
  const l = await ok('POST', '/leaders', S.admin, {
    cedula: `9${F}${RUN.slice(-5)}06`,
    firstName: 'LIDER',
    lastName: `HUELLA ${RUN}`,
    coordinatorCedula: c.cedula,
  })
  await approve(S, V, c.cedula)
  await approve(S, V, `9${F}${RUN.slice(-5)}06`)
  const schema = `"campaign_${Number(S.id)}"`
  // Como quedaron las decisiones de antes de este cambio: con la huella vieja
  sqlCopy(
    `UPDATE ${schema}.campaign_verify_records v SET fingerprint = ${rules.personFingerprintV1Sql('p')} FROM ${schema}.persons p WHERE p.cedula = v.cedula`,
  )
  // Al líder le cambiaron el celular después de aprobarlo (con la huella vieja, ya no coincide)
  sqlCopy(`UPDATE ${schema}.persons SET phone = '3009998877' WHERE cedula = '9${F}${RUN.slice(-5)}06'`)
  // Lo que corre el servidor al arrancar
  sqlCopy(rules.fingerprintUpgradeSql(schema))
  await ok('POST', '/platform/integrate', 'superadmin', { sourceId: S.id, destinationId: D.id })
  expect(inCampaign(D.id, 'coordinators', c.cedula), 'el coordinador sin cambios sigue aprobado y entra').toBe(1)
  expect(inCampaign(D.id, 'leaders', `9${F}${RUN.slice(-5)}06`), 'al líder cambiado hay que verificarlo otra vez').toBe(0)
  expect(l).toBeTruthy()
})
