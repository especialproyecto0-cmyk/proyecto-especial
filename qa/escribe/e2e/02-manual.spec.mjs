import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, cedulaOf, enterAs, expectHealthy, getOk, saved } from '../lib.mjs'

// Cargas › Manual: un grupo, un coordinador (con foto), un líder (sin foto) y un afiliado (con la
// dirección por partes y un celular con +57), y después buscarlos. Se crean en la copia.

const P = {
  group: { code: `QM${RUN}`, name: `GRUPO MANUAL ${RUN}` },
  coordinator: { cedula: cedulaOf(12, 1), firstName: 'COORDINADORA', lastName: `MANUAL ${RUN}` },
  leader: { cedula: cedulaOf(12, 2), firstName: 'LIDER', lastName: `MANUAL ${RUN}` },
  affiliate: { cedula: cedulaOf(12, 3), firstName: 'AFILIADA', lastName: `MANUAL ${RUN}` },
}
const photo = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[0], 'base64') }
const selectAfter = (page, label) => page.locator(`label:text-is("${label}") + select`)

async function typeTab(page, name) {
  await page.getByRole('button', { name, exact: true }).first().click()
}
async function person(page, p) {
  await page.getByLabel('Cédula *').fill(p.cedula)
  await page.getByLabel('Nombres *').fill(p.firstName)
  await page.getByLabel('Apellidos *').fill(p.lastName)
}

test.describe.configure({ mode: 'serial' })

test('[car-manual] [car-manualfoto] En Manual crea un grupo, un coordinador con foto, un líder sin foto y un afiliado', async ({
  page,
}) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/manual')
  await settle(page)

  // Grupo
  await page.getByLabel('Código *').fill(P.group.code)
  await page.getByLabel('Nombre *').fill(P.group.name)
  await page.getByRole('button', { name: 'Crear Grupo' }).click()
  await expect(page.getByText(`Grupo "${P.group.name}" creado`)).toBeVisible()

  // Coordinador en ese grupo, con foto
  await typeTab(page, 'Coordinador')
  await person(page, P.coordinator)
  await selectAfter(page, 'Grupo').selectOption(P.group.code)
  await page.getByLabel('Escoger la foto de este coordinador').setInputFiles(photo)
  const coordinator = saved(page, /\/coordinators$/)
  await page.getByRole('button', { name: 'Crear Coordinador' }).click()
  expect((await coordinator).status()).toBeLessThan(300)
  await expect(page.getByText(`Coordinador nuevo creado: ${P.coordinator.firstName} ${P.coordinator.lastName}`)).toBeVisible()
  await expect(page.getByText('📷 Con foto.')).toBeVisible({ timeout: 30_000 })

  // Líder de ese coordinador, sin foto
  await typeTab(page, 'Líder')
  await person(page, P.leader)
  await selectAfter(page, 'Coordinador *').selectOption(P.coordinator.cedula)
  await page.getByRole('button', { name: 'Crear Líder' }).click()
  await expect(page.getByText(`Líder nuevo creado: ${P.leader.firstName} ${P.leader.lastName}`)).toBeVisible()

  // Afiliado de ese líder
  await typeTab(page, 'Afiliado')
  await selectAfter(page, 'Filtrar por Coordinador (opcional)').selectOption(P.coordinator.cedula)
  await selectAfter(page, 'Líder *').selectOption(P.leader.cedula)
  await person(page, P.affiliate)
  await page.getByRole('button', { name: 'Crear Afiliado' }).click()
  await expect(page.getByText(`Afiliado nuevo creado: ${P.affiliate.firstName} ${P.affiliate.lastName}`)).toBeVisible()

  // La cadena quedó armada en el servidor, y solo la coordinadora tiene foto
  const c = await getOk(`/lookup/person/${P.coordinator.cedula}`, 'admin')
  const l = await getOk(`/lookup/person/${P.leader.cedula}`, 'admin')
  const a = await getOk(`/lookup/person/${P.affiliate.cedula}`, 'admin')
  expect(c.coordinator.group.code).toBe(P.group.code)
  expect(l.leader.coordinator.cedula).toBe(P.coordinator.cedula)
  expect(a.affiliate.leader.cedula).toBe(P.leader.cedula)
  const image = async (cedula) => (await getOk(`/person-photos/${cedula}/image`, 'admin')).image ?? null
  expect(await image(P.coordinator.cedula), 'la coordinadora quedó con foto').toMatch(/^data:image\//)
  expect(await image(P.leader.cedula), 'el líder no tiene foto').toBeNull()
  await expectHealthy(page, w)
})

test('[car-direccion] Escribe una dirección por partes y un celular con espacios y +57', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const p = { cedula: cedulaOf(12, 4), firstName: 'DIRECCION', lastName: `PRUEBA ${RUN}` }
  await page.goto('/#/cargas/manual')
  await settle(page)
  await typeTab(page, 'Afiliado')
  await selectAfter(page, 'Filtrar por Coordinador (opcional)').selectOption(P.coordinator.cedula)
  await selectAfter(page, 'Líder *').selectOption(P.leader.cedula)
  await person(page, p)
  await page.getByLabel('Tipo de vía').selectOption('CARRERA')
  await page.getByLabel('N° de la vía').fill('45b')
  await page.getByLabel('Número después del #').fill('23')
  await page.getByLabel('Número de la placa').fill('10')
  await page.getByLabel('Complemento de la dirección').fill('apto 301')
  const phone = page.getByLabel('Teléfono celular')
  await phone.fill('+57 300 123 4567')
  await phone.blur()
  await expect(phone).toHaveValue('3001234567')
  await page.getByRole('button', { name: 'Crear Afiliado' }).click()
  await expect(page.getByText(`Afiliado nuevo creado: ${p.firstName} ${p.lastName}`)).toBeVisible()
  const saved_ = (await getOk(`/lookup/person/${p.cedula}`, 'admin')).person
  expect(saved_.address).toMatch(/^CARRERA 45B #23-10/)
  expect(saved_.address).toMatch(/APTO 301$/i)
  expect(saved_.phone).toBe('3001234567')
  await expectHealthy(page, w)
})

// Punto 70: «no me deja poner Calle 68 #72… me dice que tengo que llenar el otro campo»
test('[car-esquina] Una dirección sin placa (una esquina) se guarda: «CALLE 68 #72»', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const p = { cedula: cedulaOf(12, 5), firstName: 'ESQUINA', lastName: `PRUEBA ${RUN}` }
  await page.goto('/#/cargas/manual')
  await settle(page)
  await typeTab(page, 'Afiliado')
  await selectAfter(page, 'Filtrar por Coordinador (opcional)').selectOption(P.coordinator.cedula)
  await selectAfter(page, 'Líder *').selectOption(P.leader.cedula)
  await person(page, p)
  await page.getByLabel('Tipo de vía').selectOption('CALLE')
  await page.getByLabel('N° de la vía').fill('68')
  await page.getByLabel('Número después del #').fill('72')
  await expect(page.getByText('Queda así: CALLE 68 #72')).toBeVisible()
  await expect(page.getByText(/Falta el número después del -/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Crear Afiliado' }).click()
  await expect(page.getByText(`Afiliado nuevo creado: ${p.firstName} ${p.lastName}`)).toBeVisible()
  expect((await getOk(`/lookup/person/${p.cedula}`, 'admin')).person.address).toBe('CALLE 68 #72')
  await expectHealthy(page, w)
})

test('[bus-buscar] Busca por nombre y por cédula a los que se acaban de crear', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/buscar')
  await settle(page)
  const box = page.getByPlaceholder(/Buscar persona/).first()
  await box.fill(`${P.affiliate.firstName} ${P.affiliate.lastName}`)
  await expect(page.getByText(P.affiliate.cedula).first()).toBeVisible()
  await box.fill(P.leader.cedula)
  await expect(page.getByText(`${P.leader.firstName} ${P.leader.lastName}`).first()).toBeVisible()
  await expectHealthy(page, w)
})
