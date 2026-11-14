import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import {
  PRIVATE,
  RUN,
  enterAs,
  enterWith,
  expectHealthy,
  fullName,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  sqlCopy,
} from '../lib.mjs'

// «Historial de lo delicado» (docs/contexto.md, punto 11; ADR 0012), en una campaña nueva de la copia: la vista previa
// avisa cada descarga (cuántas filas y qué columnas, nunca los datos); el Admin ve en Administración › Historial quién
// descargó, borró o cambió permisos y Configuración; el aviso de descargas grandes sale en su Inicio y «Entendido» lo
// quita; lo del Super Admin (entrar como soporte y lo que haga adentro) no le sale al Admin, solo al Super Admin.
// Pasa por el panel del Super Admin y crea una campaña con su código: sin capturas (PRIVATE)
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 58
const camp = {}
let A // el Admin de la campaña de la prueba
let S // su Supervisora (cuenta nueva)
let c, l, affs

const history = async (who, params = {}) => ok('GET', `/history?${new URLSearchParams({ from: '2000-01-01', ...params })}`, who)
const titles = (page) => page.entries.map((e) => e.title)
// En lo que se guarda, cualquier número de 6 cifras o más queda tapado (cédulas, celulares… y el número de la corrida)
const masked = (t) => t.replace(/\d{6,}/g, '…')

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA HISTORIAL'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l = await makeLeader(F, 2, c.cedula, { as: A })
  affs = []
  for (const n of [3, 4, 5])
    affs.push(await makeAffiliate(F, n, l.cedula, { as: A, phone: `310555${F}${n}0`, address: `CALLE ${F} # ${n}-10` }))
  const sup = await ok('POST', '/users/supervisores', A, { firstName: 'SARA', lastName: `HISTORIAL ${RUN}` })
  const login = await loginAs(sup.username, sup.password)
  expect(login.status, 'la Supervisora nueva entra').toBeLessThan(300)
  S = { token: login.body.access_token, user: login.body.user, cedula: sup.personCedula }
})

test('[his-descarga] [his-ver] [his-excel] la Supervisora descarga un informe; el Admin lo ve en su Historial con filas, columnas y equipo', async ({
  page,
}) => {
  // 1) La Supervisora descarga el Directorio en Excel desde la vista previa
  let w = await enterWith(page, S.token, S.user)
  await page.goto('/#/informes?informe=directorio')
  await settle(page, 800)
  await page
    .locator('main')
    .getByRole('button', { name: /^Ver Excel/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog', { name: 'Vista previa' })
  await expect(dialog.getByText('Preparando…')).toBeHidden({ timeout: 90_000 })
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/history/exports') && r.method() === 'POST'),
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Descargar Excel' }).click(),
  ])
  const sent = JSON.parse(req.postData() ?? '{}')
  expect(sent).toMatchObject({ format: 'excel', action: 'descargar', screen: 'Informes' })
  expect(sent.rows, 'cuántas filas').toBeGreaterThan(0)
  expect(JSON.stringify(sent), 'nunca los datos: ni cédulas ni celulares').not.toMatch(/\d{6,}/)
  await expectHealthy(page, w)

  // 2) El Admin: Administración › Historial
  const p2 = await page.context().newPage()
  w = await enterWith(p2, A.token, A.user)
  await p2.goto('/#/historial')
  await settle(p2, 1000)
  await expect(p2.getByRole('heading', { name: 'Historial', exact: true })).toBeVisible()
  const list = p2.getByRole('region', { name: 'Acciones' })
  const row = list.getByRole('button', { name: /Descargó «Directorio/ }).first()
  await expect(row).toBeVisible()
  await expect(row).toContainText(`SARA HISTORIAL ${RUN}`)
  await expect(row).toContainText('Supervisor')
  await row.click()
  const detail = p2.getByRole('complementary', { name: 'Detalle de la acción' })
  await expect(detail).toContainText('Columnas')
  await expect(detail).toContainText('Desde la pantalla')
  await expect(detail).toContainText('Esta anotación no se puede borrar ni cambiar.')
  // El Excel del historial
  const [download] = await Promise.all([
    p2.waitForEvent('download'),
    p2.getByRole('button', { name: 'Descargar el historial (Excel)' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^historial.*\.xlsx$/)
  await expectHealthy(p2, w)
})

test('[his-aviso] una descarga grande con celular de otra persona: aviso en el Inicio del Admin; «Entendido» lo quita', async ({
  page,
}) => {
  await ok('POST', '/history/exports', S, {
    fileName: `General_de_Afiliados_${RUN}.xlsx`,
    format: 'excel',
    action: 'descargar',
    rows: 12430,
    columns: ['Nombre', 'Cédula', 'Celular', 'Dirección'],
    screen: 'Informes',
  })
  // Lo del mismo Admin no le avisa
  await ok('POST', '/history/exports', A, {
    fileName: 'Mio.xlsx',
    format: 'excel',
    action: 'descargar',
    rows: 5000,
    columns: ['Nombre', 'Celular'],
  })
  const { alerts } = await ok('GET', '/history/alerts', A)
  expect(alerts.map((a) => a.title)).toEqual([masked(`Descargó «General de Afiliados ${RUN}» en Excel`)])

  const w = await enterWith(page, A.token, A.user)
  await page.goto('/#/inicio')
  await settle(page, 1000)
  const alert = page.getByRole('region', { name: 'Aviso de descarga grande' })
  await expect(alert).toContainText(`SARA HISTORIAL ${RUN} descargó 12.430 personas con celular y dirección`)
  await alert.getByRole('button', { name: 'Ver en el historial' }).click()
  await settle(page, 1000)
  await expect(page.getByRole('complementary', { name: 'Detalle de la acción' })).toContainText(masked(`General de Afiliados ${RUN}`))
  await page.goto('/#/inicio')
  await settle(page, 1000)
  await page.getByRole('region', { name: 'Aviso de descarga grande' }).getByRole('button', { name: 'Entendido' }).click()
  await page.reload()
  await settle(page, 1500)
  await expect(page.getByRole('region', { name: 'Aviso de descarga grande' })).toHaveCount(0)
  await expectHealthy(page, w)
})

test('[his-config] [his-cuentas] [his-borrar] Configuración, permisos, cuentas y borrados quedan con nombres, nunca con cédulas', async () => {
  await ok('PATCH', '/system/settings', A, { bigDownloadAlert: 5000 })
  expect((await ok('GET', '/system/settings', A)).bigDownloadAlert).toBe(5000)
  await ok('PATCH', '/coordinator-access', A, { cedulas: [c.cedula], set: { showLeaders: true } })
  // Nadie más que el Admin lo ve (antes de suspenderla: suspender cierra sus sesiones)
  expect((await request('GET', '/history', { token: S.token })).status).toBe(403)
  await ok('POST', '/users/suspend', A, { cedulas: [S.cedula] })
  await ok('POST', '/users/reactivate', A, { cedulas: [S.cedula] })
  await ok('DELETE', '/system/wipe-affiliates-by-cedulas', A, {
    cedulas: [affs[0].cedula, affs[1].cedula],
    specialCode: camp.code,
    reason: 'repetido',
  })

  const page = await history(A)
  const all = titles(page)
  expect(all).toContain('Cambió «Avisarme de descargas grandes»')
  expect(all).toContain(masked(`Le prendió «Mis Líderes» a ${fullName(c)}`))
  expect(all).toContain(masked(`Suspendió la cuenta de SARA HISTORIAL ${RUN} (Supervisor)`))
  expect(all).toContain(masked(`Reactivó la cuenta de SARA HISTORIAL ${RUN} (Supervisor)`))
  const wipe = page.entries.find((e) => e.title === 'Borrar afiliados por lista de cédulas')
  expect(wipe?.tags).toEqual(expect.arrayContaining(['2 afiliados borrados', 'Motivo: Repetido o error', 'Quedó un respaldo']))
  // Por tipo
  expect(titles(await history(A, { kind: 'borrado' }))).toEqual(['Borrar afiliados por lista de cédulas'])
  // En la tabla no queda ninguna cédula ni celular de la campaña
  const stored = sqlCopy(
    `SELECT string_agg(title || tags::text || facts::text || coalesce("fileName", ''), ' ') FROM public.sensitive_log WHERE "campaignId" = ${camp.id}`,
  )
  for (const p of [c, l, ...affs]) expect(stored).not.toContain(p.cedula)
  expect(stored).not.toMatch(/310555/)
  await ok('PATCH', '/system/settings', A, { bigDownloadAlert: 1000 })
})

test('[his-sin-super] [his-super] lo del Super Admin (entrar como soporte y lo que haga adentro) no le sale al Admin; al Super Admin sí', async ({
  page,
}) => {
  const support = await ok('POST', `/platform/campaigns/${camp.id}/enter`, 'superadmin')
  await ok('PATCH', '/system/settings', { token: support.access_token }, { requireLocation: false })
  // El Admin: nada de soporte ni de lo que hizo el Super Admin
  const admin = await history(A)
  expect(admin.entries.some((e) => e.kind === 'soporte')).toBe(false)
  expect(titles(admin)).not.toContain('Apagó «Exigir ubicación a los Pedagogos»')
  expect(admin.actors.map((a) => a.role)).not.toContain('superadmin')
  // El Super Admin: todo, también lo suyo
  const platform = await ok('GET', `/platform/history?${new URLSearchParams({ campaignId: camp.id, from: '2000-01-01' })}`, 'superadmin')
  const mine = platform.entries.filter((e) => e.bySuperAdmin)
  expect(mine.map((e) => e.title)).toEqual(
    expect.arrayContaining(['Entró a la campaña como soporte', 'Apagó «Exigir ubicación a los Pedagogos»']),
  )
  expect(platform.campaigns.map((x) => x.id)).toContain(camp.id)
  expect((await request('GET', '/platform/history', { token: A.token })).status).toBe(403)

  // En la pantalla: Seguridad › Historial de las campañas, con la campaña escogida
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page
    .getByRole('tab', { name: 'Seguridad' })
    .or(page.getByRole('button', { name: 'Seguridad' }))
    .first()
    .click()
  await page.getByRole('tab', { name: 'Historial de las campañas' }).click()
  await page.getByLabel('Campaña').selectOption(String(camp.id))
  await settle(page, 1000)
  const list = page.getByRole('region', { name: 'Acciones' })
  await expect(list.getByRole('button', { name: /Entró a la campaña como soporte/ }).first()).toContainText('Solo lo ves tú')
  await expectHealthy(page, w)
})
