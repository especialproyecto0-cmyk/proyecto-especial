import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import {
  PRIVATE,
  RUN,
  enterAs,
  expectHealthy,
  finishIntegration,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  putPersonPhoto,
  saved,
  sqlCopy,
} from '../lib.mjs'

// Super Admin › Integrar: toda una campaña de prueba dentro de otra (vista previa con los motivos de
// lo que no entra, y repetirla solo agrega lo nuevo), las fotos (pasan a quien no tenía; quien ya
// tenía se queda con la suya) y personas específicas. Dos campañas nuevas en la copia.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 32
const photo = (i) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const S = {} // origen
const D = {} // destino
const people = {}
const shared = {}

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA ORIGEN'))
  Object.assign(D, await makeCampaign('QA DESTINO'))
  const [sa, da] = [S.admin, D.admin]
  await ok('POST', '/groups', sa, { code: `O${RUN}`, name: `GRUPO ORIGEN ${RUN}` })
  await ok('POST', '/groups', da, { code: `D${RUN}`, name: `GRUPO DESTINO ${RUN}` })
  // Destino: un líder que ya tiene a una persona que también está en el origen (con su propia foto)
  const cD = await makeCoordinator(F, 20, { as: da })
  const lD = await makeLeader(F, 21, cD.cedula, { as: da })
  const taken = await makeAffiliate(F, 6, lD.cedula, { as: da, firstName: 'YA ESTABA' })
  await putPersonPhoto(taken.cedula, photo(2), da)
  // Origen: un coordinador, dos líderes y sus afiliados (dos con foto)
  const cS = await makeCoordinator(F, 1, { as: sa })
  const lS1 = await makeLeader(F, 2, cS.cedula, { as: sa })
  const lS2 = await makeLeader(F, 3, cS.cedula, { as: sa })
  const a1 = await makeAffiliate(F, 4, lS1.cedula, { as: sa })
  const a2 = await makeAffiliate(F, 5, lS1.cedula, { as: sa, firstName: 'CON FOTO' })
  const a3 = await makeAffiliate(F, 6, lS2.cedula, { as: sa, firstName: 'YA ESTABA' })
  const a4 = await makeAffiliate(F, 7, lS2.cedula, { as: sa })
  await putPersonPhoto(a2.cedula, photo(0), sa)
  await putPersonPhoto(a3.cedula, photo(1), sa)
  Object.assign(people, { cD, lD, cS, lS1, lS2, a1, a2, a3, a4 })
})

const inD = (table, where) => Number(sqlCopy(`select count(*) from campaign_${D.id}.${table} where ${where}`))
const photoInD = (cedula) => sqlCopy(`select coalesce("photoPath", '') from campaign_${D.id}.persons where cedula = '${cedula}'`)

async function openIntegrate(page) {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Integrar' }).click()
  await page.getByLabel('Origen', { exact: true }).selectOption(String(S.id))
  await page.getByLabel('Destino', { exact: true }).selectOption(String(D.id))
  return w
}
const line = (box, text) => box.locator('li').filter({ hasText: text })

test('[sup-integrar] Integra toda una campaña en otra: vista previa con los motivos, y repetirla solo agrega lo nuevo', async ({
  page,
}) => {
  const { a1, a2, a3, a4, lD, cS, lS1, lS2 } = people
  shared.destinationPhotoBefore = photoInD(a3.cedula)
  const w = await openIntegrate(page)
  await expect(page.getByRole('radio', { name: 'Toda la campaña' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Ver qué pasaría' }).click()

  // La vista previa: todavía no cambia nada, y dice qué no entra y por qué
  const box = page.locator('div.rounded-lg.shadow').filter({ hasText: 'Vista previa — todavía no se ha cambiado nada' })
  await expect(box).toBeVisible()
  await expect(line(box, 'ya eran de otro líder en el destino: no se mueven (quedan como «Cruzado no ingresado»)')).toContainText('1 ')
  await expect(line(box, 'coordinadores nuevos')).toContainText(`1 coordinadores nuevos (en el grupo «${S.name}»)`)
  await expect(line(box, 'líderes nuevos')).toContainText('2 líderes nuevos')
  await expect(line(box, '📷')).toContainText('La foto de cada persona pasa también')
  expect(inD('affiliates', `"personCedula" = '${a1.cedula}'`), 'la vista previa no cambia nada').toBe(0)

  // Integrar pregunta antes
  await box.getByRole('button', { name: 'Integrar', exact: true }).click()
  const ask = page.getByRole('dialog', { name: `¿Integrar «${S.name}» dentro de «${D.name}»?` })
  await expect(ask.getByText(`«${S.name}» no cambia.`, { exact: false })).toBeVisible()
  const done = saved(page, /\/platform\/integrate\/start$/)
  await ask.getByRole('button', { name: 'Integrar', exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
  await finishIntegration(page)
  const result = page.locator('div.rounded-lg.shadow').filter({ hasText: `Listo: «${S.name}» dentro de «${D.name}»` })
  await expect(result).toBeVisible({ timeout: 60_000 })
  shared.photosText = (
    await line(result, '📷')
      .innerText()
      .catch(() => '')
  ).replace(/\s+/g, ' ')

  // En el destino: el coordinador en un grupo con el nombre del origen, sus líderes y afiliados;
  // el que ya era de otro líder se queda donde estaba
  const group = sqlCopy(
    `select g.name from campaign_${D.id}.coordinators c join campaign_${D.id}.groups g on g.code = c."groupCode" where c."personCedula" = '${cS.cedula}'`,
  )
  expect(group, 'el coordinador, en el grupo con el nombre del origen').toBe(S.name)
  expect(inD('leaders', `"personCedula" in ('${lS1.cedula}','${lS2.cedula}') and "coordinatorCedula" = '${cS.cedula}'`)).toBe(2)
  expect(inD('affiliates', `"personCedula" in ('${a1.cedula}','${a2.cedula}') and "leaderCedula" = '${lS1.cedula}'`)).toBe(2)
  expect(inD('affiliates', `"personCedula" = '${a4.cedula}' and "leaderCedula" = '${lS2.cedula}'`)).toBe(1)
  expect(inD('affiliates', `"personCedula" = '${a3.cedula}' and "leaderCedula" = '${lD.cedula}'`), 'el que ya estaba no se mueve').toBe(1)
  // El origen no cambia
  expect(
    Number(sqlCopy(`select count(*) from campaign_${S.id}.affiliates where "personCedula" = '${a3.cedula}'`)),
    'el origen no cambia',
  ).toBe(1)

  // Otra vez: ya no hay nada nuevo
  await page.getByRole('button', { name: 'Ver qué pasaría' }).click()
  const again = page.locator('div.rounded-lg.shadow').filter({ hasText: 'Vista previa — todavía no se ha cambiado nada' })
  await expect(line(again, 'afiliados entran nuevos')).toContainText('0 afiliados entran nuevos')
  await expect(line(again, 'líderes nuevos')).toContainText('0 líderes nuevos')
  await expectHealthy(page, w)
})

test('[sup-integrarfotos] Las fotos pasan a quien no tenía; quien ya tenía foto en el destino se queda con la suya', async () => {
  test.skip(shared.destinationPhotoBefore === undefined, 'necesita la integración de [sup-integrar]')
  const { a2, a3 } = people
  expect(shared.photosText, 'al terminar dice cuántas fotos se están copiando').toMatch(/Se están copiando 1 fotos? de/)
  // Se copian en segundo plano: en unos segundos la foto está en la ficha del destino
  await expect
    .poll(() => photoInD(a2.cedula), { message: 'la foto llegó al destino', timeout: 90_000, intervals: [1000, 2000, 5000] })
    .not.toBe('')
  const copied = photoInD(a2.cedula)
  expect(copied.startsWith(`c${D.id}/`), 'la foto copiada es del destino (no apunta a la del origen)').toBe(true)
  const image = await ok('GET', `/person-photos/${a2.cedula}/image`, D.admin)
  expect(image.image, 'la ficha del destino la muestra').toBeTruthy()
  expect(photoInD(a3.cedula), 'quien ya tenía foto se queda con la suya').toBe(shared.destinationPhotoBefore)
})

test('[sup-integrar] Personas específicas: marca por cédula, escoge dónde entra y confirma', async ({ page }) => {
  test.skip(shared.destinationPhotoBefore === undefined, 'necesita la integración de [sup-integrar]')
  const { lS1, lD } = people
  // Alguien nuevo en el origen, después de integrar
  const late = await makeAffiliate(F, 9, lS1.cedula, { as: S.admin, firstName: 'LLEGO DESPUES' })
  const w = await openIntegrate(page)
  await page.getByRole('radio', { name: 'Personas específicas' }).click()

  // 1. A quién: pegando su cédula
  await page.getByRole('button', { name: /O pegar una lista de cédulas/ }).click()
  await page.getByLabel('Cédulas pegadas').fill(late.cedula)
  await page.getByRole('button', { name: 'Marcarlas' }).click()
  await expect(page.getByText('Llevas 1 afiliado', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Siguiente: dónde entra cada uno →' }).click()

  // 2. Dónde entra: con un líder del destino
  const leaderSearch = page.getByPlaceholder(`Buscar el líder de ${D.name}...`).first()
  if (await leaderSearch.isVisible().catch(() => false)) {
    await leaderSearch.fill(lD.cedula)
    await page
      .getByRole('option', { name: new RegExp(lD.cedula) })
      .or(page.getByRole('button', { name: new RegExp(lD.cedula) }))
      .first()
      .click()
  }
  await expect(page.getByText('Todos tienen dónde entrar. Todavía no se ha cambiado nada.')).toBeVisible()
  await page.getByRole('button', { name: 'Ver qué pasaría →' }).click()

  // 3. Revisar y confirmar
  const done = saved(page, /\/platform\/integrate\/selected$/)
  await page.getByRole('button', { name: `Integrar en «${D.name}»` }).click()
  const ask = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /Integrar/ }) })
  if (await ask.isVisible().catch(() => false))
    await ask
      .getByRole('button', { name: /Integrar/ })
      .last()
      .click()
  expect((await done).status()).toBeLessThan(300)
  await expect(page.getByText(`Así quedó en «${D.name}»`)).toBeVisible({ timeout: 60_000 })
  expect(inD('affiliates', `"personCedula" = '${late.cedula}'`), 'entró al destino').toBe(1)
  await expectHealthy(page, w)
})
