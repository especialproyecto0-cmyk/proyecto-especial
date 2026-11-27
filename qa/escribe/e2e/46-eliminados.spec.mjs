import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { API_URL, QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { ficha, settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  accountFor,
  cedulaOf,
  enterWith,
  expectHealthy,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
  shot,
  sqlCopy,
  upload,
} from '../lib.mjs'

// El rastro de los afiliados eliminados a propósito (ADR 0008), en una campaña nueva solo para esta prueba:
// - se elimina uno desde su ficha (con motivo), con una lista de cédulas y en Pedagogía de Afiliados; borrar a un líder
//   con su gente no deja rastro;
// - si otro lo vuelve a digitar, quien digita (coordinador o digitador) no ve nada; el verificador y el Admin, sí;
// - lo que entra sin verificación le sale al Admin en Validación › Afiliados eliminados › «Por revisar»; lo que vuelve a subir el
//   Admin, no;
// - al integrar, los que ya se habían eliminado no entran salvo que el Admin los marque (punto 77); Validación ›
//   Afiliados eliminados con sus pestañas, su Excel y «Eliminar otra vez» a varios; el modo planilla queda al prenderlo y pasar a
//   directo pide el código;
// - «Borrar TODO» lo vacía.
// Usa el código de seguridad de la campaña: sin capturas, ni videos, ni trazas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 46
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const C = {}
const p = {}
const trace = (cedula) =>
  sqlCopy(
    `SELECT concat_ws('|', source, coalesce(reason, '-'), coalesce("returnedVia", '-'), ("reviewedAt" IS NOT NULL)::text)
       FROM campaign_${C.id}.affiliate_removals WHERE "personCedula" = '${cedula}' ORDER BY id`,
  )
    .split('\n')
    .filter(Boolean)
const isAffiliate = async (cedula) => (await ok('GET', `/lookup/person/${cedula}`, C.admin)).affiliate != null
const historyTitles = async () => (await ok('GET', `/history?${new URLSearchParams({ from: '2000-01-01' })}`, C.admin)).entries.map((e) => e.title)
const modeOf = async () => (await ok('GET', '/platform/digitizer-requests', 'superadmin')).campaigns.find((c) => c.id === C.id)?.mode
const xlsx = (rows) => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}
// Los textos del rastro («Ya se eliminó como afiliado…», «ya se había eliminado») y sus campos
const noRemovalText = (data, who) =>
  expect(JSON.stringify(data), `${who} no ve nada de lo eliminado`).not.toMatch(/se eliminó como afiliado|se había eliminado|removed_before|affiliate_removals/i)

test.beforeAll(async () => {
  Object.assign(C, await makeCampaign('QA ELIMINADOS'))
  await ok('POST', '/groups', C.admin, { code: `E${RUN}`, name: `GRUPO ELIMINADOS ${RUN}` })
  p.coord = await makeCoordinator(F, 1, { as: C.admin, firstName: 'COORD ELIMINADOS' })
  p.leader = await makeLeader(F, 2, p.coord.cedula, { as: C.admin, firstName: 'LIDER ELIMINADOS' })
  p.other = await makeLeader(F, 3, p.coord.cedula, { as: C.admin, firstName: 'LIDER BORRADO' })
  p.ficha = await makeAffiliate(F, 10, p.leader.cedula, { as: C.admin, firstName: 'FICHA' })
  p.lista = await makeAffiliate(F, 11, p.leader.cedula, { as: C.admin, firstName: 'LISTA' })
  p.ped = await makeAffiliate(F, 12, p.leader.cedula, { as: C.admin, firstName: 'PEDAGOGIA' })
  p.excel = await makeAffiliate(F, 13, p.leader.cedula, { as: C.admin, firstName: 'EXCEL' })
  p.cascade = await makeAffiliate(F, 15, p.other.cedula, { as: C.admin, firstName: 'EN CASCADA' })
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-quota`, 'superadmin', { quota: 3 })
})

test('[eli-motivo] Eliminar uno desde su ficha (con motivo), por lista y en Pedagogía deja rastro; borrar un líder con su gente, no', async ({
  page,
}) => {
  // Desde la ficha, en la ventana de la app: el motivo es opcional
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto(`/#/organizacion/afiliados?ficha=${p.ficha.cedula}`)
  await settle(page, 800)
  await ficha(page).getByRole('button', { name: /^Editar/ }).click()
  const modal = page.locator('[data-modal="entity-edit"]')
  await modal.getByRole('button', { name: 'Eliminar', exact: true }).click()
  const confirm = modal.getByTestId('delete-confirm')
  await expect(confirm.getByText('¿Por qué se elimina? (opcional)')).toBeVisible()
  await confirm.getByRole('button', { name: 'No vive aquí' }).click()
  await confirm.getByLabel('Nota sobre por qué se elimina').fill('Se fue a vivir a otra ciudad')
  await shot(page, 'eli-motivo-ficha')
  const deleted = saved(page, new RegExp(`/affiliates/${p.ficha.cedula}$`), 'DELETE')
  await confirm.getByRole('button', { name: 'Sí, eliminar' }).click()
  expect((await deleted).status()).toBeLessThan(300)
  await expect(modal).toBeHidden()
  expect(await isAffiliate(p.ficha.cedula)).toBe(false)
  expect(trace(p.ficha.cedula)).toEqual(['ficha|no_vive_aqui|-|false'])
  await expectHealthy(page, w)

  // Con una lista de cédulas: un motivo para todas
  await ok('DELETE', '/system/wipe-affiliates-by-cedulas', C.admin, { cedulas: [p.lista.cedula], specialCode: C.code, reason: 'repetido' })
  expect(trace(p.lista.cedula)).toEqual(['lista|repetido|-|false'])

  // En Pedagogía de Afiliados: el motivo que puso el pedagogo, la ronda y quién lo marcó
  const peda = await ok('POST', '/users/pedagogos-afiliados', C.admin, { firstName: 'PEDAGOGA', lastName: `ELIMINADOS ${RUN}` })
  const pedaLogin = await loginAs(peda.username, peda.password)
  const round = await ok('POST', '/affiliate-pedagogy/rounds', C.admin, { name: `RONDA ELIMINADOS ${RUN}` })
  await ok('POST', '/affiliate-pedagogy/assignments', C.admin, { roundId: round.id, pedagogoCedula: peda.personCedula, leaderCedula: p.leader.cedula })
  const flag = await request('PATCH', `/affiliate-pedagogy/affiliates/${p.ped.cedula}/flag`, {
    token: pedaLogin.body.access_token,
    body: { roundId: round.id, reason: 'fallecio', comment: 'Lo contó la familia' },
  })
  expect(flag.status, JSON.stringify(flag.data)?.slice(0, 200)).toBeLessThan(300)
  const form = new FormData()
  form.append('file', new Blob([xlsx([{ CEDULA: p.ped.cedula }])]), 'eliminar.xlsx')
  const res = await fetch(`${API_URL}/affiliate-pedagogy/flagged/confirm-delete?roundId=${round.id}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${C.admin.token}`, 'x-security-code': C.code },
    body: form,
  })
  expect(res.status, (await res.clone().text()).slice(0, 200)).toBeLessThan(300)
  expect(await isAffiliate(p.ped.cedula)).toBe(false)
  expect(trace(p.ped.cedula)).toEqual(['pedagogia|fallecio|-|false'])
  const [{ text }] = (await ok('GET', `/affiliate-removals/person/${p.ped.cedula}`, C.admin)).history
  expect(text).toMatch(new RegExp(`^Ya se eliminó como afiliado el .+ · Pedagogía de Afiliados \\(RONDA ELIMINADOS ${RUN}\\): Falleció: Lo contó la familia · lo marcó PEDAGOGA`))

  // Borrar a un líder con su gente no deja rastro de sus afiliados
  await ok('DELETE', `/system/wipe-leader/${p.other.cedula}`, C.admin, { specialCode: C.code })
  expect(await isAffiliate(p.cascade.cedula)).toBe(false)
  expect(trace(p.cascade.cedula)).toEqual([])
})

test('[eli-verificar] Un coordinador vuelve a digitar a uno eliminado: él no ve nada; el verificador ve «Ya se eliminó…» y el motivo para rechazarlo', async ({
  page,
}) => {
  const coordinator = await accountFor(C.admin, p.coord.cedula, 'coordinator')
  const d = await ok('POST', '/digitizers', C.admin, { firstName: 'VERIFICA ELIMINADOS', lastName: `QA ${RUN}`, scope: { verify: true } })
  await ok('PATCH', '/coordinator-access/settings', C.admin, { photoRequired: false })
  await ok('PATCH', '/coordinator-access', C.admin, {
    cedulas: [p.coord.cedula],
    set: { digitEnabled: true, digitUntil: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(), verifier: d.username, showRejected: true },
  })
  const asCoordinator = (method, path, body) => request(method, path, { token: coordinator.token, body })

  // El coordinador revisa la cédula y la digita: nada le dice que se había eliminado
  const check = await asCoordinator('GET', `/coordinator-digit/check?cedula=${p.ficha.cedula}&leader=${p.leader.cedula}`)
  expect(check.status).toBeLessThan(300)
  noRemovalText(check.data, 'el coordinador al revisar la cédula')
  const typed = await asCoordinator('POST', '/coordinator-digit/affiliates', {
    leaderCedula: p.leader.cedula,
    cedula: p.ficha.cedula,
    firstName: 'FICHA 10',
    lastName: `QA ${RUN}`,
    phone: '3001234510',
    address: 'CALLE 10 #10-10',
  })
  expect(typed.status, JSON.stringify(typed.data)?.slice(0, 200)).toBeLessThan(300)
  const drafts = await asCoordinator('GET', `/coordinator-digit/leaders/${p.leader.cedula}/drafts`)
  expect(drafts.status).toBeLessThan(300)
  noRemovalText(drafts.data, 'el coordinador en su planilla')

  // El verificador: la alerta con cuándo, dónde, por qué y quién
  const login = await loginAs(d.username, d.password)
  const view = await request('GET', `/coordinator-verify/drafts/${typed.data.id}`, { token: login.body.access_token })
  expect(view.status).toBeLessThan(300)
  const alert = view.data.record.alerts.find((a) => a.kind === 'removed_before')
  expect(alert?.text).toMatch(/^Ya se eliminó como afiliado el .+ · eliminado desde su ficha: No vive aquí: Se fue a vivir a otra ciudad · lo eliminó /)

  const w = await enterWith(page, login.body.access_token, login.body.user)
  await page.goto('/')
  await settle(page, 800)
  const record = page.getByRole('article', { name: /^Registro de / })
  await expect(record.getByText(/^Ya se eliminó como afiliado el /)).toBeVisible()
  await shot(page, 'eli-verificar')
  await record.getByRole('button', { name: /^✗ No entra/ }).click()
  await expect(record.getByRole('radiogroup', { name: 'Motivo' }).getByText('Ya se había eliminado como afiliado')).toBeVisible()
  // En la Tabla, la etiqueta con el detalle al pasar el mouse
  await page.getByRole('tab', { name: 'Tabla' }).click()
  const table = page.getByRole('region', { name: 'Lo que falta verificar' })
  await expect(table.getByText('Ya se había eliminado como afiliado').first()).toHaveAttribute('title', /^Ya se eliminó como afiliado el /)
  await expectHealthy(page, w)

  // Lo deja entrar: el Admin ve la marca en la planilla y, al integrar, ya no le queda pendiente
  await ok('POST', `/coordinator-verify/drafts/${typed.data.id}`, { token: login.body.access_token }, { decision: 'ok' })
  const sheetId = Number(sqlCopy(`SELECT "sheetId" FROM campaign_${C.id}.digitizer_drafts WHERE id = ${typed.data.id}`))
  const sheets = await ok('GET', '/digitizers/sheets?source=coordinators', C.admin)
  expect(sheets.find((s) => s.id === sheetId)?.removedBefore).toBe(1)
  const [row] = await ok('POST', '/digitizers/sheets/rows', C.admin, { ids: [sheetId] })
  expect(row.removedBefore).toMatch(/^Ya se eliminó como afiliado el /)
  // La ventana «Integrar» (punto 77): lo aprobó otro verificador, así que le toca al Admin decidir
  const removed = await ok('POST', '/digitizers/sheets/removed', C.admin, { ids: [sheetId] })
  expect(removed.rows).toEqual([expect.objectContaining({ id: typed.data.id, mine: false, state: 'new', verifiedByName: expect.stringMatching(/VERIFICA ELIMINADOS/i) })])
  // «Que entre igual»: entra
  expect(await ok('POST', `/digitizers/sheets/${sheetId}/integrate`, C.admin, { letIn: [typed.data.id] })).toMatchObject({ new: 1, leftOut: 0 })
  expect(await isAffiliate(p.ficha.cedula)).toBe(true)
  expect(trace(p.ficha.cedula)).toEqual(['ficha|no_vive_aqui|digitado|true'])
  expect((await ok('GET', '/affiliate-removals/count', C.admin)).pending).toBe(0)
})

test('[eli-volvieron] [eli-planillas] [eli-ficha] Un digitador lo vuelve a meter: él no ve nada; el Admin lo ve en «Volvieron a entrar», en la planilla y en la ficha', async ({
  page,
}) => {
  const d = await ok('POST', '/digitizers', C.admin, { firstName: 'DIGITA ELIMINADOS', lastName: `QA ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${d.personCedula ?? d.cedula}/assignments`, C.admin, { leaderCedulas: [p.leader.cedula] })
  const login = await loginAs(d.username, d.password)
  p.digitizerToken = login.body.access_token
  const asDigitizer = (method, path, body) => request(method, path, { token: login.body.access_token, body })

  // En modo directo entra enseguida: el digitador no ve nada; al Admin le queda por revisar
  await ok('PATCH', '/digitizers/mode', C.admin, { mode: 'direct' })
  const check = await asDigitizer('GET', `/digitizer/check?kind=affiliate&cedula=${p.lista.cedula}&parent=${p.leader.cedula}`)
  expect(check.status).toBeLessThan(300)
  noRemovalText(check.data, 'el digitador al revisar la cédula')
  const created = await asDigitizer('POST', '/digitizer/affiliates', { leaderCedula: p.leader.cedula, cedula: p.lista.cedula, firstName: 'LISTA 11', lastName: `QA ${RUN}` })
  expect(created.status, JSON.stringify(created.data)?.slice(0, 200)).toBeLessThan(300)
  noRemovalText(created.data, 'el digitador al guardar')
  expect(await isAffiliate(p.lista.cedula)).toBe(true)
  expect((await ok('GET', '/affiliate-removals/count', C.admin)).pending).toBe(1)
  expect((await asDigitizer('GET', '/affiliate-removals/count')).status, 'solo el Admin').toBe(403)

  // El Admin: Validación › «Afiliados eliminados · 1», abre en «Por revisar»; «Eliminar otra vez» con el mismo motivo
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('button', { name: /^Afiliados eliminados\s*1$/ }).first().click()
  await settle(page, 600)
  await expect(page.getByRole('tab', { name: 'Por revisar (1)' })).toHaveAttribute('aria-selected', 'true')
  const item = page.getByTestId('removed-row')
  await expect(item).toHaveCount(1)
  await expect(item.getByText(/\d+ \w+ \d{4} · Lista de cédulas$/)).toBeVisible()
  await expect(item.getByText(/^Repetido o error · lo eliminó /)).toBeVisible()
  await expect(item.getByText('Digitado directo', { exact: true })).toBeVisible()
  await expect(item.getByText(/ · lo metió Digita Eliminados/)).toBeVisible()
  await expect(item.getByText(/^Ahora con el líder Lider Eliminados/)).toBeVisible()
  await shot(page, 'eli-volvieron')
  // En el celular: los botones debajo, sin salirse por el costado
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page, 400)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'nada se sale por el costado').toBe(true)
  await shot(page, 'eli-volvieron-celular')
  await page.setViewportSize({ width: 1366, height: 900 })
  await settle(page, 400)
  await item.getByRole('button', { name: 'Eliminar otra vez' }).click()
  const dialog = page.getByRole('dialog', { name: /^¿Eliminar otra vez a / })
  const removed = saved(page, /\/affiliate-removals\/returns\/\d+\/remove$/)
  await dialog.getByRole('button', { name: 'Eliminar otra vez' }).click()
  expect((await removed).status()).toBeLessThan(300)
  await expect(page.getByText(/se eliminó otra vez\.$/)).toBeVisible()
  await expect(page.getByText('No queda nadie por revisar.', { exact: false })).toBeVisible()
  expect(await isAffiliate(p.lista.cedula)).toBe(false)
  expect(trace(p.lista.cedula)).toEqual(['lista|repetido|digitado|true', 'otra_vez|repetido|-|false'])

  // En planilla: el digitador no ve la marca; el Admin sí (en la planilla, en la persona y antes de integrar).
  // Al prender el modo planilla, la campaña queda «En planilla» de una (punto 77)
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-sheets`, 'superadmin', { enabled: true })
  expect(await modeOf()).toBe('sheets')
  const draft = await asDigitizer('POST', '/digitizer/affiliates', { leaderCedula: p.leader.cedula, cedula: p.ped.cedula, firstName: 'PEDAGOGIA 12', lastName: `QA ${RUN}` })
  expect(draft.status, JSON.stringify(draft.data)?.slice(0, 200)).toBeLessThan(300)
  const mine = await asDigitizer('GET', '/digitizer/sheets')
  expect(mine.status).toBeLessThan(300)
  noRemovalText(mine.data, 'el digitador en sus planillas')
  expect(mine.data.sheets.every((s) => !s.removedBefore)).toBe(true)
  const sheet = mine.data.sheets[0]
  const rows = await asDigitizer('GET', `/digitizer/sheets/${sheet.id}/rows`)
  expect(rows.status).toBeLessThan(300)
  expect(rows.data.every((r) => !r.removedBefore)).toBe(true)
  noRemovalText(rows.data, 'el digitador en las filas de su planilla')

  await page.goto('/#/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Planillas/ }).click()
  await settle(page)
  await expect(page.getByText('⚠ 1 ya se había eliminado')).toBeVisible()
  await page.getByRole('button', { name: 'Ver', exact: true }).first().click()
  await expect(page.getByTestId('removed-before')).toContainText(`Pedagogía de Afiliados (RONDA ELIMINADOS ${RUN}): Falleció`)
  await shot(page, 'eli-planillas')
  await page.getByRole('checkbox', { name: /^Marcar la planilla de Lider Eliminados/i }).first().check()
  await page.getByRole('button', { name: 'Integrar a la base' }).click()
  const integrate = page.getByRole('dialog', { name: /^Integrar / })
  // Sin marcar no entra: el botón no lo cuenta; con «Que entre igual», sí
  await expect(integrate.getByTestId('integrate-removed')).toContainText('1 ya se había eliminado como afiliado')
  await expect(integrate.getByTestId('removed-to-integrate')).toContainText(`Pedagogía de Afiliados (RONDA ELIMINADOS ${RUN}): Falleció`)
  await expect(integrate.getByRole('button', { name: 'Integrar 0' })).toBeVisible()
  await integrate.getByRole('checkbox', { name: /Que entre igual/ }).check()
  await expect(integrate.getByRole('button', { name: 'Integrar 1' })).toBeVisible()
  await shot(page, 'eli-integrar')
  const done = saved(page, /\/digitizers\/sheets\/\d+\/integrate$/)
  await integrate.getByRole('button', { name: 'Integrar 1' }).click()
  const response = await done
  expect(response.status()).toBeLessThan(300)
  expect(response.request().postDataJSON()).toMatchObject({ letIn: [expect.any(Number)] })
  expect(await isAffiliate(p.ped.cedula)).toBe(true)
  expect((await ok('GET', '/affiliate-removals/count', C.admin)).pending).toBe(0)

  // La ficha: se eliminó antes y volvió a entrar
  await page.goto(`/#/organizacion/afiliados?ficha=${p.ped.cedula}`)
  await settle(page, 800)
  const history = ficha(page).getByTestId('removal-history')
  await expect(history).toContainText('⚠ Se eliminó antes como afiliado')
  await expect(history).toContainText(/volvió a entrar el .+ \(la volvió a digitar Digita Eliminados/)
  await shot(page, 'eli-ficha')
  await expectHealthy(page, w)
})

test('[eli-por-fuera] [eli-eliminados] [eli-modo] Al integrar, el eliminado se queda por fuera; Validación › Afiliados eliminados; pasar a directo pide el código', async ({
  page,
}) => {
  const asDigitizer = (method, path, body) => request(method, path, { token: p.digitizerToken, body })
  // Sigue en planilla (quedó así al prenderlo el Super Admin). Un eliminado que el digitador vuelve a digitar
  expect(await modeOf()).toBe('sheets')
  p.out = await makeAffiliate(F, 16, p.leader.cedula, { as: C.admin, firstName: 'POR FUERA' })
  await ok('DELETE', `/affiliates/${p.out.cedula}`, C.admin, { reason: 'no_ubicado' })
  const draft = await asDigitizer('POST', '/digitizer/affiliates', { leaderCedula: p.leader.cedula, cedula: p.out.cedula, firstName: 'POR FUERA 16', lastName: `QA ${RUN}` })
  expect(draft.status, JSON.stringify(draft.data)?.slice(0, 200)).toBeLessThan(300)
  const sheetId = Number(sqlCopy(`SELECT "sheetId" FROM campaign_${C.id}.digitizer_drafts WHERE "personCedula" = '${p.out.cedula}' AND pending`))
  const removed = await ok('POST', '/digitizers/sheets/removed', C.admin, { ids: [sheetId] })
  expect(removed.rows).toEqual([expect.objectContaining({ cedula: p.out.cedula, mine: false, state: 'new', fromCoordinator: false })])
  expect(removed.rows[0].removal).toMatch(/^Ya se eliminó como afiliado el .+ · eliminado desde su ficha: No lo ubican/)
  expect((await asDigitizer('POST', '/digitizers/sheets/removed', { ids: [sheetId] })).status, 'solo el Admin').toBe(403)

  // Integrar sin marcarlo: no entra, queda «No entró» y el rastro sigue abierto
  expect(await ok('POST', `/digitizers/sheets/${sheetId}/integrate`, C.admin, {})).toMatchObject({ new: 0, leftOut: 1 })
  expect(await isAffiliate(p.out.cedula)).toBe(false)
  expect(trace(p.out.cedula)).toEqual(['ficha|no_ubicado|-|false'])
  // El digitador ve «No entró» sin el porqué; el Admin, con el porqué
  const mineRows = await asDigitizer('GET', `/digitizer/sheets/${sheetId}/rows`)
  expect(mineRows.status).toBeLessThan(300)
  expect(mineRows.data.find((r) => r.cedula === p.out.cedula)).toMatchObject({ state: 'not-integrated', stateDetail: 'Lo dejó por fuera el Admin' })
  noRemovalText(mineRows.data, 'el digitador en lo que no entró')
  const [adminRow] = await ok('POST', '/digitizers/sheets/rows', C.admin, { ids: [sheetId] })
  expect(adminRow.stateDetail).toMatch(/^Lo dejaste por fuera: Ya se eliminó como afiliado el .+ No lo ubican/)

  // Validación › Afiliados eliminados: sin nada por revisar abre en «Volvieron a entrar»
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/afiliados-eliminados')
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: 'Afiliados eliminados' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Volvieron a entrar (2)' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Siguen eliminados (2)' })).toBeVisible()
  const rows = page.getByTestId('removed-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.getByText('Planilla integrada', { exact: true })).toBeVisible()
  await expect(rows.getByText('Verificado e integrado', { exact: true })).toBeVisible()
  await shot(page, 'eli-eliminados')
  // El buscador (palabra por palabra) y un filtro
  await page.getByRole('searchbox', { name: 'Buscar en Afiliados eliminados' }).fill('pedagogia')
  await expect(rows).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Buscar en Afiliados eliminados' }).fill('')
  await page.getByRole('combobox', { name: 'Cómo volvió' }).selectOption('coordinador')
  await expect(rows).toHaveCount(1)
  await expect(rows.getByRole('button', { name: /^Ficha\b/i })).toBeVisible()
  await page.getByRole('button', { name: 'Quitar filtros' }).click()
  await expect(rows).toHaveCount(2)
  // «Siguen eliminados»: el que se dejó por fuera y el que se eliminó otra vez
  await page.getByRole('tab', { name: /^Siguen eliminados/ }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.getByRole('button', { name: /^Por Fuera\b/i })).toBeVisible()
  await expect(rows.getByRole('checkbox')).toHaveCount(0)
  // En el celular: sin salirse por el costado
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page, 400)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'nada se sale por el costado').toBe(true)
  await shot(page, 'eli-eliminados-celular')
  await page.setViewportSize({ width: 1366, height: 900 })
  await settle(page, 400)

  // El Excel de lo que se ve, al Historial
  const excel = await fetch(`${API_URL}/affiliate-removals/export.xlsx?tab=siguen`, { headers: { authorization: `Bearer ${C.admin.token}` } })
  expect(excel.status).toBe(200)
  const book = XLSX.read(Buffer.from(await excel.arrayBuffer()), { type: 'buffer' })
  const sheetRows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])
  expect(sheetRows.map((r) => r['Cédula']).sort()).toEqual([p.lista.cedula, p.out.cedula].sort())
  expect(sheetRows.find((r) => r['Cédula'] === p.out.cedula)).toMatchObject({ Dónde: 'Su ficha', Motivo: 'No lo ubican' })
  expect((await historyTitles()).some((t) => t.includes('«Afiliados eliminados siguen»'))).toBe(true)

  // «Eliminar otra vez» a los dos que volvieron: el motivo de antes, el código de seguridad y un respaldo
  await page.getByRole('tab', { name: /^Volvieron a entrar/ }).click()
  await expect(rows).toHaveCount(2)
  await page.getByRole('checkbox', { name: 'Marcar a todos los de la lista' }).check()
  await page.getByRole('button', { name: 'Eliminar otra vez (2)' }).click()
  const sheet = page.getByRole('dialog', { name: '¿Eliminar otra vez a 2 afiliados?' })
  await expect(sheet.getByRole('radio', { name: /El mismo de la vez pasada/ })).toBeChecked()
  await sheet.getByRole('button', { name: 'Seguir' }).click()
  const codeDialog = page.getByRole('dialog', { name: '¿Eliminar otra vez a 2 afiliados?' })
  await codeDialog.getByLabel('Código de seguridad de la campaña').fill(C.code)
  const removedAgain = saved(page, /\/affiliate-removals\/remove-again$/)
  await codeDialog.getByRole('button', { name: 'Eliminar a los 2' }).click()
  expect((await removedAgain).status()).toBeLessThan(300)
  await expect(page.getByText('Se eliminaron otra vez 2 afiliados.')).toBeVisible()
  await page.getByRole('button', { name: 'Listo' }).click()
  expect(await isAffiliate(p.ficha.cedula)).toBe(false)
  expect(await isAffiliate(p.ped.cedula)).toBe(false)
  expect(trace(p.ficha.cedula).at(-1)).toBe('otra_vez|no_vive_aqui|-|false')
  expect(trace(p.ped.cedula).at(-1)).toBe('otra_vez|fallecio|-|false')
  await expect(page.getByRole('tab', { name: 'Siguen eliminados (4)' })).toBeVisible()
  expect((await historyTitles()).some((t) => t === 'Eliminar otra vez a afiliados que habían vuelto')).toBe(true)
  // Sin el código no se hace nada
  const noCode = await request('POST', '/affiliate-removals/remove-again', { token: C.admin.token, body: { cedulas: [p.out.cedula] } })
  expect(noCode.status).toBeGreaterThanOrEqual(400)

  // El modo: pasar a «Directo a la base» pide el código (con el equivocado no cambia); queda en el Historial
  await page.goto('/#/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Planillas/ }).click()
  await settle(page)
  const modeCard = page.getByRole('region', { name: '¿Cómo entra lo que digitan?' })
  await expect(modeCard.getByText('Pide el código de seguridad', { exact: true })).toBeVisible()
  await shot(page, 'eli-modo')
  await modeCard.getByRole('radio', { name: /^Directo a la base/ }).click()
  const modeDialog = page.getByRole('dialog', { name: '¿Pasar a «Directo a la base»?' })
  await modeDialog.getByLabel('Código de seguridad de la campaña').fill('000000')
  await modeDialog.getByRole('button', { name: 'Pasar a directo' }).click()
  await expect(modeDialog.getByRole('alert')).toBeVisible()
  expect(await modeOf()).toBe('sheets')
  await modeDialog.getByLabel('Código de seguridad de la campaña').fill(C.code)
  await modeDialog.getByRole('button', { name: 'Pasar a directo' }).click()
  await expect(modeDialog).toBeHidden()
  expect(await modeOf()).toBe('direct')
  await expect(modeCard.getByRole('radio', { name: /^Directo a la base/ })).toHaveAttribute('aria-checked', 'true')
  expect((await historyTitles()).some((t) => t === 'Cambió cómo entra lo que digitan: «Directo a la base»')).toBe(true)
  // Volver a planilla no lo pide
  await ok('PATCH', '/digitizers/mode', C.admin, { mode: 'sheets' })
  expect(await modeOf()).toBe('sheets')
  // El código equivocado se rechazó a propósito
  await expectHealthy(page, w, { allowRejected: [/^400 PATCH \/digitizers\/mode$/] })
})

test('[eli-excel] [eli-borrar-todo] El Admin lo vuelve a subir por Excel: «volvieron a entrar», sin alerta; «Borrar TODO» vacía el rastro', async ({
  page,
}) => {
  await ok('DELETE', `/affiliates/${p.excel.cedula}`, C.admin)
  expect(trace(p.excel.cedula)).toEqual(['ficha|-|-|false'])
  const r = await upload('/affiliates/bulk-upload', C.admin, {
    name: 'afiliados.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: xlsx([{ LIDER: p.leader.cedula, CEDULA: p.excel.cedula, NOMBRES: 'EXCEL 13', APELLIDOS: `QA ${RUN}` }]),
  })
  expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
  const [result] = r.data
  expect(result).toMatchObject({ success: true, isNew: true, returnedAfterRemoval: true })
  expect(trace(p.excel.cedula)).toEqual(['ficha|-|admin|true'])
  expect((await ok('GET', '/affiliate-removals/count', C.admin)).pending).toBe(0)

  // Configuración › Borrar por lista de cédulas: el mismo motivo opcional, para todas (aquí solo se mira)
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/configuracion')
  await settle(page, 800)
  const card = page.locator('div').filter({ has: page.getByText('Borrar Afiliados por lista de cédulas', { exact: true }) }).last()
  // Dos que son afiliados (el de Pedagogía ya se eliminó otra vez en la prueba anterior)
  const extra = await makeAffiliate(F, 17, p.leader.cedula, { as: C.admin, firstName: 'OTRO' })
  await card.getByRole('textbox').fill(`${p.excel.cedula}\n${extra.cedula}`)
  await card.getByRole('button', { name: 'Consultar' }).click()
  await expect(card.getByTestId('removal-reason')).toContainText('¿Por qué se eliminan? (opcional)')
  await expect(card.getByRole('button', { name: 'Falleció' })).toBeVisible()
  await shot(page, 'eli-motivo-lista')
  await expectHealthy(page, w)

  // «Borrar TODO»: si se sube la base otra vez, nadie sale como «ya se había eliminado»
  const before = Number(sqlCopy(`SELECT count(*) FROM campaign_${C.id}.affiliate_removals`))
  expect(before).toBeGreaterThan(0)
  const wiped = await ok('DELETE', '/system/wipe-all', C.admin, { specialCode: C.code })
  expect(wiped.deleted.removals).toBe(before)
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${C.id}.affiliate_removals`))).toBe(0)
})
