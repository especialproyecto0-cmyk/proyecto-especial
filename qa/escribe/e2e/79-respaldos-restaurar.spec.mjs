import { expect, test } from '@playwright/test'
import { gunzipSync, gzipSync } from 'node:zlib'
import { API_URL } from '../../lib/env.mjs'
import { request, session } from '../../lib/api.mjs'
import { PRIVATE, RUN, accountFor, loginAs, makeCampaign, makeCoordinator, ok, sqlCopy, upload } from '../lib.mjs'

// Respaldos (los «por validar» 4 y 5 de la pasada 1 de la fase 4 de seguridad; docs/contexto.md, punto 53), en
// campañas nuevas de la copia: lo que debe pasar al restaurar. Maneja contraseñas y códigos de prueba: sin capturas,
// ni videos, ni trazas. Los respaldos que crea se borran al final.
test.use(PRIVATE)

const as = (token, method, path, body) => request(method, path, { token, body })
const login = async (username, password) => (await loginAs(username, password)).status
const restore = (id, campaignIds) =>
  ok('POST', `/platform/backups/${id}/restore`, 'superadmin', { campaignIds, includeShared: false, confirm: 'RESTAURAR' })
const myBackups = async (campaignId) =>
  (await ok('GET', '/platform/backups', 'superadmin')).backups.filter((b) => b.campaigns?.some((c) => c.id === campaignId))
const download = async (id) => {
  const sa = await session('superadmin')
  const res = await fetch(`${API_URL}/platform/backups/${id}/download?for=excel`, { headers: { authorization: `Bearer ${sa.token}` } })
  return Buffer.from(await res.arrayBuffer())
}

// Un respaldo de solo esa campaña: el que se guarda antes de «Borrar TODO» (y lo borrado se vuelve a poner con él)
async function backupOf(C) {
  await ok('DELETE', '/system/wipe-all', C.admin, { specialCode: C.code })
  const [b] = (await myBackups(C.id)).filter((x) => x.campaigns.length === 1)
  expect(b, 'el respaldo de antes de borrar').toBeTruthy()
  return b
}

test('[val-restaurar-acceso] Restaurar un respaldo no devuelve contraseñas viejas, cuentas quitadas ni el código de seguridad de antes', async () => {
  const C = await makeCampaign('QA RESTAURAR ACCESO')
  const P = await ok('POST', '/users/pedagogos', C.admin, { firstName: 'PAULA', lastName: `PEDAGOGA ${RUN}` })
  const L = await ok('POST', '/users/llamadores', C.admin, { firstName: 'LUIS', lastName: `LLAMADOR ${RUN}` })
  const S = await ok('POST', '/users/supervisores', C.admin, { firstName: 'SARA', lastName: `SUPERVISORA ${RUN}` })
  const b = await backupOf(C)
  try {
    // Después del respaldo: a la pedagoga se le cambia la contraseña (se filtró), al llamador se le quita la cuenta,
    // a la supervisora se la suspende y el Super Admin cambia el código de seguridad
    const P2 = await ok('PATCH', `/users/by-cedula/${P.personCedula}/reset-password`, C.admin, {})
    await ok('DELETE', `/users/by-cedula/${L.personCedula}`, C.admin)
    await ok('POST', '/users/suspend', C.admin, { cedulas: [S.personCedula] })
    const newCode = `N${RUN}x`
    await ok('PATCH', `/platform/campaigns/${C.id}`, 'superadmin', { securityCode: newCode })

    await restore(b.id, [C.id])

    expect(await login(P.username, P.password), 'la contraseña vieja de la pedagoga no vuelve').toBe(401)
    expect(await login(P.username, P2.password), 'entra con la de hoy').toBeLessThan(300)
    expect(await login(L.username, L.password), 'la cuenta quitada vuelve suspendida: no entra hasta que el Admin la reactive').toBe(403)
    expect(await login(S.username, S.password), 'la suspendida sigue suspendida').toBe(403)
    expect(
      sqlCopy(`SELECT "securityCode" = '${newCode}' FROM public.campaigns WHERE id = ${Number(C.id)}`),
      'el código de hoy se queda',
    ).toBe('t')
  } finally {
    for (const x of await myBackups(C.id)) await ok('DELETE', `/platform/backups/${x.id}`, 'superadmin')
  }
})

// El archivo de un respaldo, con su campaña cambiada a otro número (como si alguien lo hubiera alterado)
function withCampaignNumber(gz, from, to) {
  const out = []
  let keep = true
  let inUsers = false
  for (const line of gunzipSync(gz).toString('utf8').split('\n')) {
    if (line.startsWith('#')) {
      const obj = JSON.parse(line.slice(1))
      if (obj.header) obj.header.campaigns = obj.header.campaigns.filter((c) => c.id === from).map((c) => ({ ...c, id: to }))
      if (obj.table) {
        keep = obj.table.section === from || obj.table.section === 'global'
        inUsers = obj.table.section === from && obj.table.name === 'users'
        if (obj.table.section === from) obj.table.section = to
      }
      if (obj.table && !keep) continue
      out.push(`#${JSON.stringify(obj)}`)
    } else if (keep) {
      // Con otros usuarios (si no, choca con los de la campaña de verdad y no llega a restaurar)
      const row = line.startsWith('{') && inUsers ? JSON.parse(line) : null
      if (row?.username) row.username = `${row.username}.alt${String(to).replace('-', 'm')}`
      out.push(row ? JSON.stringify(row) : line)
    }
  }
  return gzipSync(Buffer.from(out.join('\n')))
}

test('[val-restaurar-numero] Un respaldo alterado con un número de campaña raro no se sube ni se restaura', async () => {
  const C = await makeCampaign('QA RESPALDO NUMERO')
  const b = await backupOf(C)
  const gz = await download(b.id)
  const campaignsBefore = sqlCopy('SELECT count(*) FROM public.campaigns')
  try {
    for (const weird of [0, -3, 2147483000]) {
      const up = await upload('/platform/backups/upload', 'superadmin', {
        name: 'respaldo.gz',
        type: 'application/gzip',
        bytes: withCampaignNumber(gz, C.id, weird),
      })
      if (up.status < 300) {
        // Si se aceptó, tampoco se debe poder restaurar
        const r = await request('POST', `/platform/backups/${up.data.meta.id}/restore`, {
          role: 'superadmin',
          body: { campaignIds: [weird], includeShared: false, confirm: 'RESTAURAR' },
        })
        await ok('DELETE', `/platform/backups/${up.data.meta.id}`, 'superadmin')
        expect(r.status, `restaurar la campaña n.º ${weird}`).toBe(400)
      }
      expect(up.status, `subir un respaldo con la campaña n.º ${weird}`).toBe(400)
    }
    expect(sqlCopy('SELECT count(*) FROM public.campaigns'), 'no quedó ninguna campaña a medias').toBe(campaignsBefore)
    // Y se siguen creando campañas (el contador no saltó al final)
    const next = await makeCampaign('QA RESPALDO DESPUES')
    expect(next.id).toBeGreaterThan(C.id)
  } finally {
    for (const x of await myBackups(C.id)) await ok('DELETE', `/platform/backups/${x.id}`, 'superadmin')
  }
})

test('[val-restaurar-eliminada] Una campaña eliminada vuelve con su respaldo, con sus cuentas y su código como estaban', async () => {
  const C = await makeCampaign('QA RESTAURAR ELIMINADA')
  const P = await ok('POST', '/users/pedagogos', C.admin, { firstName: 'PEDRO', lastName: `PEDAGOGO ${RUN}` })
  await ok('PATCH', `/platform/campaigns/${C.id}`, 'superadmin', { active: false })
  await ok('DELETE', `/platform/campaigns/${C.id}`, 'superadmin', { confirmName: C.name })
  const [b] = (await myBackups(C.id)).filter((x) => x.reason === `Eliminar la campaña "${C.name}"`)
  expect(b, 'el respaldo de antes de eliminarla').toBeTruthy()
  try {
    const r = await restore(b.id, [C.id])
    expect(r.created, 'se volvió a crear con su mismo número').toEqual([C.id])
    await ok('PATCH', `/platform/campaigns/${C.id}`, 'superadmin', { active: true })
    // No hay un «hoy» para ella: vuelve como estaba (sus contraseñas y su código)
    expect(await login(P.username, P.password), 'la pedagoga entra').toBeLessThan(300)
    expect(sqlCopy(`SELECT "securityCode" = '${C.code.replace(/'/g, "''")}' FROM public.campaigns WHERE id = ${Number(C.id)}`)).toBe('t')
  } finally {
    for (const x of await myBackups(C.id)) await ok('DELETE', `/platform/backups/${x.id}`, 'superadmin')
  }
})

test('[val-restaurar-persona-cuenta] «Restaurar personas» con su cuenta: no vuelve a entrar con su contraseña de antes', async () => {
  const C = await makeCampaign('QA RESTAURAR PERSONA')
  await ok('POST', '/groups', C.admin, { code: `G${RUN}`, name: `GRUPO PERSONA ${RUN}` })
  const c = await makeCoordinator(79, 1, { as: C.admin })
  const account = await accountFor(C.admin, c.cedula, 'coordinator')
  const b = await backupOf(C)
  try {
    // Hoy ya no tiene cuenta (se la quitaron); se pide que vuelva la persona con su cuenta del respaldo
    await as(C.admin.token, 'DELETE', `/users/by-cedula/${c.cedula}`)
    expect(
      Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.users WHERE username = '${account.username}'`)),
      'hoy no tiene cuenta',
    ).toBe(0)
    await ok('POST', `/platform/backups/${b.id}/people/restore`, 'superadmin', {
      campaignId: C.id,
      cedulas: [c.cedula],
      choice: { data: true, place: true, account: true },
    })
    // Hoy la cuenta no vuelve (su usuario sigue apartado para la campaña; ver hallazgo n.º 8); si algún día vuelve,
    // vuelve suspendida (person-restore.service.ts). Por cualquiera de los dos, no entra con su contraseña de antes.
    expect(await login(account.username, account.password), 'no entra con su contraseña de antes').toBeGreaterThanOrEqual(400)
  } finally {
    for (const x of await myBackups(C.id)) await ok('DELETE', `/platform/backups/${x.id}`, 'superadmin')
  }
})
