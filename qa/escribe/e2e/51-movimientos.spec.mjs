import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  cedulaOf,
  downloaded,
  enterAs,
  expectHealthy,
  getOk,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  sqlCopy,
  upload,
} from '../lib.mjs'

// «Movimientos» de cada campaña (ADR 0010), en una campaña nueva solo para esta prueba:
// - el Admin crea gente a mano, sube un Excel, borra por lista (con motivo), «Borrar TODO» y vuelve a subir;
// - un digitador digita uno;
// - el Super Admin ve el mes en el calendario, el día con cada movimiento (archivo, motivo, quién) y lo uno por uno, la
//   curva de afiliados, y baja el Excel; el Admin de la campaña no lo ve;
// - lo que se guarda no lleva cédulas.
// Usa el código de seguridad (para borrar) y abre el panel del Super Admin (sus tarjetas muestran los códigos): sin
// capturas automáticas, ni videos, ni trazas. Con QA_CAPTURAS, solo se captura el panel de Movimientos.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 51
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const C = {}
const p = {}
const xlsx = (rows) => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const movements = async () => (await getOk(`/platform/campaigns/${C.id}/movements/day`, 'superadmin')).movements
// Solo el panel de Movimientos (nunca las tarjetas de las campañas, que muestran los códigos)
const panelShot = async (page, name) => {
  if (process.env.QA_CAPTURAS) await page.getByTestId('movimientos').screenshot({ path: `${process.env.QA_CAPTURAS}/${name}.png` })
}

test.beforeAll(async () => {
  Object.assign(C, await makeCampaign('QA MOVIMIENTOS'))
  await ok('POST', '/groups', C.admin, { code: `M${RUN}`, name: `GRUPO MOVIMIENTOS ${RUN}` })
  p.coord = await makeCoordinator(F, 1, { as: C.admin, firstName: 'COORD MOVIMIENTOS' })
  p.leader = await makeLeader(F, 2, p.coord.cedula, { as: C.admin, firstName: 'LIDER MOVIMIENTOS' })
  p.a = await makeAffiliate(F, 10, p.leader.cedula, { as: C.admin, firstName: 'A MANO' })
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-quota`, 'superadmin', { quota: 2 })
})

test('[sup-mov-registro] Cada carga, borrado y lo uno por uno queda anotado, con quién, el archivo y el motivo, sin cédulas', async () => {
  // Un Excel: 2 nuevos, 1 que ya estaba y 1 con un líder que no existe
  const up = await upload('/affiliates/bulk-upload', C.admin, {
    name: 'afiliados_sur.xlsx',
    type: XLSX_TYPE,
    bytes: xlsx([
      { LIDER: p.leader.cedula, CEDULA: cedulaOf(F, 20), NOMBRES: 'EXCEL 20', APELLIDOS: `QA ${RUN}` },
      { LIDER: p.leader.cedula, CEDULA: cedulaOf(F, 21), NOMBRES: 'EXCEL 21', APELLIDOS: `QA ${RUN}` },
      { LIDER: p.leader.cedula, CEDULA: p.a.cedula, NOMBRES: 'A MANO', APELLIDOS: `QA ${RUN}` },
      { LIDER: '1999999999', CEDULA: cedulaOf(F, 22), NOMBRES: 'SIN LIDER', APELLIDOS: `QA ${RUN}` },
    ]),
  })
  expect(up.status, JSON.stringify(up.data)?.slice(0, 200)).toBeLessThan(300)

  // Un digitador digita uno (modo directo)
  const d = await ok('POST', '/digitizers', C.admin, { firstName: 'DIGITA MOVIMIENTOS', lastName: `QA ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${d.personCedula ?? d.cedula}/assignments`, C.admin, { leaderCedulas: [p.leader.cedula] })
  await ok('PATCH', '/digitizers/mode', C.admin, { mode: 'direct' })
  const login = await loginAs(d.username, d.password)
  const typed = await request('POST', '/digitizer/affiliates', {
    token: login.body.access_token,
    body: { leaderCedula: p.leader.cedula, cedula: cedulaOf(F, 30), firstName: 'DIGITADO 30', lastName: `QA ${RUN}` },
  })
  expect(typed.status, JSON.stringify(typed.data)?.slice(0, 200)).toBeLessThan(300)

  // Borrar por lista con motivo, «Borrar TODO» y volver a subir
  await ok('DELETE', '/system/wipe-affiliates-by-cedulas', C.admin, {
    cedulas: [cedulaOf(F, 20), cedulaOf(F, 21)],
    specialCode: C.code,
    reason: 'repetido',
    note: `Es de otra persona ${cedulaOf(F, 99)}`,
  })
  await ok('DELETE', '/system/wipe-all', C.admin, { specialCode: C.code })
  await ok('POST', '/groups', C.admin, { code: `N${RUN}`, name: `GRUPO OTRA VEZ ${RUN}` })
  p.coord2 = await makeCoordinator(F, 3, { as: C.admin, firstName: 'COORD OTRA VEZ', groupCode: `N${RUN}` })
  p.leader2 = await makeLeader(F, 4, p.coord2.cedula, { as: C.admin, firstName: 'LIDER OTRA VEZ' })
  const again = await upload('/affiliates/bulk-upload', C.admin, {
    name: 'afiliados_otra_vez.xlsx',
    type: XLSX_TYPE,
    bytes: xlsx([{ LIDER: p.leader2.cedula, CEDULA: cedulaOf(F, 40), NOMBRES: 'OTRA VEZ 40', APELLIDOS: `QA ${RUN}` }]),
    fields: { leaderCedula: p.leader2.cedula },
  })
  expect(again.status).toBeLessThan(300)

  const list = await movements()
  expect(list.map((m) => m.title)).toEqual([
    'Subió un Excel de afiliados',
    'Borrar afiliados por lista de cédulas',
    'Borrar TODO',
    'Subió un Excel de afiliados',
  ])
  const [first, byList, wipe, second] = list
  expect(first).toMatchObject({ kind: 'carga', fileName: 'afiliados_sur.xlsx', added: 2, removed: 0, actorRole: 'Admin' })
  expect(first.actorName).toMatch(/^ADMIN QA MOVIMIENTOS/)
  expect(first.summary).toBe('2 afiliados nuevos · 1 ya estaba · 1 con error')
  expect(byList).toMatchObject({ kind: 'borrado', removed: 2, summary: '2 afiliados borrados', detail: 'Motivo: Repetido o error' })
  // «Borrar TODO»: lo que había (2 a mano y el líder con su propio afiliado, el digitado; 1 líder y 1 coordinador)
  expect(wipe).toMatchObject({ kind: 'borrado', summary: expect.stringMatching(/^3 afiliados borrados · 1 líder borrado · 1 coordinador borrado · 1 grupo/) })
  expect(second).toMatchObject({ fileName: 'afiliados_otra_vez.xlsx', added: 1, detail: 'Todos para el líder LIDER OTRA VEZ QA ' + RUN })

  // Lo uno por uno: a mano (el Admin) y lo que digitó el digitador
  const day = await getOk(`/platform/campaigns/${C.id}/movements/day`, 'superadmin')
  const texts = day.activity.map((l) => l.text)
  expect(texts.some((t) => /^DIGITA MOVIMIENTOS QA \S+ digitó 1 afiliado$/.test(t))).toBe(true)
  expect(texts.some((t) => /^ADMIN QA MOVIMIENTOS \S+ creó a mano 3 afiliados, 2 líderes y 2 coordinadores$/.test(t))).toBe(true)
  // Al final: el líder nuevo (que también es su propio afiliado) y el que se volvió a subir
  expect(day.totals).toMatchObject({ affiliates: 2, leaders: 1, coordinators: 1 })

  // El mes: lo de hoy suma todo
  const month = await getOk(`/platform/campaigns/${C.id}/movements/month`, 'superadmin')
  const today = month.days.find((x) => x.day === month.today)
  expect(today.kinds.carga).toMatchObject({ n: 2, added: 3 })
  expect(today.kinds.borrado).toMatchObject({ n: 2 })
  expect(month.summary).toMatchObject({ uploads: 2, deletions: 2 })

  // Lo guardado: sin cédulas (ni la que venía en la nota del borrado)
  const stored = sqlCopy(
    `SELECT concat_ws('|', title, "actorName", "fileName", counts::text, detail) FROM public.campaign_movements WHERE "campaignId" = ${C.id}
     UNION ALL SELECT "actorName" FROM public.campaign_day_activity WHERE "campaignId" = ${C.id}`,
  )
  expect(stored).not.toMatch(/\d{7,}/)

  // Solo el Super Admin
  expect((await request('GET', `/platform/campaigns/${C.id}/movements/month`, { token: C.admin.token })).status).toBe(403)
})

test('[sup-mov-calendario] [sup-mov-dia] [sup-mov-excel] El Super Admin lo ve en el calendario, abre el día y baja el Excel', async ({ page }) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  // Desde la tarjeta de la campaña: «Movimientos ›» abre la pestaña con ella escogida
  const cardEl = page.locator('div', { has: page.getByText(C.name, { exact: true }) }).filter({ has: page.getByRole('button', { name: 'Movimientos ›' }) }).last()
  await cardEl.getByRole('button', { name: 'Movimientos ›' }).click()
  await settle(page, 800)
  const panel = page.getByTestId('movimientos')
  await expect(panel.getByRole('combobox')).toHaveValue(String(C.id))
  await expect(panel.getByTestId('resumen-mes')).toHaveText(/^Entraron [\d.]+ · Salieron [\d.]+ · 2 cargas de Excel · 2 borrados$/)
  await expect(panel.getByText('Afiliados, día por día')).toBeVisible()

  // Hoy, abierto solo: cada movimiento con su hora, el archivo, el motivo y quién
  const detail = panel.getByTestId('detalle-dia')
  await expect(detail.getByText('Lo que se hizo de una vez')).toBeVisible()
  await expect(detail.getByText('«afiliados_sur.xlsx»', { exact: false })).toBeVisible()
  await expect(detail.getByText('Motivo: Repetido o error')).toBeVisible()
  await expect(detail.getByText('Borrar TODO', { exact: true })).toBeVisible()
  await expect(detail.getByText(/digitó 1 afiliado$/)).toBeVisible()
  await expect(detail.getByText(/^Ahora: 2 afiliados/)).toBeVisible()
  await panelShot(page, 'mov-pc-dia')

  // Dentro del día, qué ver con cuántos hay de cada cosa, y la lista baja sola (punto 83, n.º 5)
  const dayPills = detail.getByRole('group', { name: 'Qué ver de este día' })
  await expect(dayPills.getByRole('button', { name: /^Borrados · 2$/ })).toBeVisible()
  await expect(detail.getByLabel('Lo de este día')).toHaveCSS('overflow-y', 'auto')
  await dayPills.getByRole('button', { name: /^Uno por uno · \d+$/ }).click()
  await expect(detail.getByText('Lo que se hizo de una vez')).toHaveCount(0)
  await expect(detail.getByText(/digitó 1 afiliado$/)).toBeVisible()
  await expect(panel.getByRole('tab', { name: 'Uno por uno' }), 'el de arriba del calendario va igual').toHaveAttribute('aria-selected', 'true')
  await dayPills.getByRole('button', { name: /^Todo · \d+$/ }).click()

  // Solo los borrados
  await panel.getByRole('tab', { name: 'Borrados' }).click()
  await expect(detail.getByText('Subió un Excel de afiliados')).toHaveCount(0)
  await expect(detail.getByText('Borrar TODO', { exact: true })).toBeVisible()
  await expect(detail.getByText('Uno por uno, durante el día')).toHaveCount(0)
  await panel.getByRole('tab', { name: 'Todo' }).click()

  // El Excel del mes: por día, cada movimiento y lo uno por uno; sin cédulas
  await panel.getByRole('button', { name: '⬇ Excel' }).click()
  const sheet = page.getByRole('dialog', { name: 'Bajar los movimientos en Excel' })
  await expect(sheet.getByLabel(/^Este mes/)).toBeChecked()
  const file = await downloaded(page, () => sheet.getByRole('button', { name: 'Bajar el Excel' }).click())
  expect(file.name).toMatch(/^movimientos-qa-movimientos-.+-\d{4}-\d{2}-01-a-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const book = XLSX.read(file.bytes, { type: 'buffer' })
  expect(book.SheetNames).toEqual(['Por día', 'Movimientos', 'Uno por uno'])
  const rows = XLSX.utils.sheet_to_json(book.Sheets['Movimientos'])
  expect(rows.map((r) => r['Qué pasó'])).toEqual(['Subió un Excel de afiliados', 'Borrar afiliados por lista de cédulas', 'Borrar TODO', 'Subió un Excel de afiliados'])
  expect(rows[0]).toMatchObject({ Tipo: 'Carga de Excel', Archivo: 'afiliados_sur.xlsx', Entraron: 2 })
  expect(JSON.stringify(rows)).not.toMatch(/\d{7,}/)
  await expect(sheet).toBeHidden()

  // En el celular: la lista de días y el día en una ventana
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page, 400)
  const todayRow = panel.getByRole('button', { name: /hoy, entraron/ })
  await expect(todayRow).toBeVisible()
  await todayRow.click()
  const dayDialog = page.getByRole('dialog', { name: /· hoy$/ })
  await expect(dayDialog.getByText('«afiliados_otra_vez.xlsx»', { exact: false })).toBeVisible()
  if (process.env.QA_CAPTURAS) await dayDialog.screenshot({ path: `${process.env.QA_CAPTURAS}/mov-cel-dia.png` })
  await dayDialog.getByRole('button', { name: /Cerrar/ }).click()
  await panelShot(page, 'mov-cel-lista')
  await expectHealthy(page, w)
})
