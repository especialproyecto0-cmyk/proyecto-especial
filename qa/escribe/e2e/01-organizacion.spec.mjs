import { expect, test } from '@playwright/test'
import { ficha, settle } from '../../e2e/lib.mjs'
import { RUN, enterAs, expectHealthy, getOk, ok, saved } from '../lib.mjs'

// Organización: grupos, ficha (editar y transferir) y buscar, cambiando datos de verdad en la copia.

test('[org-grupos-crear] Crea, edita y elimina un grupo de prueba', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const code = `QA${RUN}`
  const name = `GRUPO QA ${RUN}`

  // Cargas › Manual › Grupo
  await page.goto('/#/cargas/manual')
  await settle(page)
  await page.getByLabel('Código *').fill(code)
  await page.getByLabel('Nombre *').fill(name)
  const created = saved(page, /\/groups$/)
  await page.getByRole('button', { name: 'Crear Grupo' }).click()
  expect((await created).status()).toBeLessThan(300)
  await expect(page.getByText(`Grupo "${name}" creado`)).toBeVisible()

  // Organización › Grupos: lo busca, le cambia el nombre y lo elimina
  await page.goto('/#/organizacion/grupos')
  await settle(page)
  await page.getByPlaceholder('Buscar grupo...').fill(code)
  await page.getByRole('cell', { name: code, exact: true }).click()
  const modal = page.locator('[data-modal="entity-edit"]')
  await modal.getByLabel('Nombre').fill(`${name} EDITADO`)
  const edited = saved(page, new RegExp(`/groups/${code}$`), 'PATCH')
  await modal.getByRole('button', { name: 'Guardar cambios' }).click()
  expect((await edited).status()).toBeLessThan(300)
  await expect(page.getByRole('cell', { name: `${name} EDITADO`, exact: true })).toBeVisible()
  expect((await getOk(`/groups/${code}`, 'admin')).name).toBe(`${name} EDITADO`)

  await page.getByRole('cell', { name: code, exact: true }).click()
  await page.getByRole('button', { name: 'Eliminar' }).click()
  const removed = saved(page, new RegExp(`/groups/${code}$`), 'DELETE')
  await page.getByRole('button', { name: 'Sí, eliminar' }).click()
  expect((await removed).status()).toBeLessThan(300)
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeHidden()
  expect((await getOk('/groups', 'admin')).some((g) => g.code === code)).toBe(false)
  await expectHealthy(page, w)
})

// Un líder con coordinador, y otro coordinador a donde moverlo
async function leaderToMove() {
  const leaders = await getOk('/leaders', 'admin')
  const coordinators = await getOk('/coordinators', 'admin')
  const leader = leaders.find((l) => l.coordinatorCedula)
  const other = coordinators.find((c) => c.personCedula !== leader.coordinatorCedula)
  return { leader, other }
}
const editButton = (f) => f.getByRole('button', { name: /^Editar( como Líder)?$/ })

test('[fic-editar] Como Admin, usa Editar en la ficha y cambia un dato', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const { leader } = await leaderToMove()
  const phone2 = `605${RUN.padStart(7, '0').slice(-7)}`
  await page.goto(`/#/organizacion/lideres?ficha=${leader.personCedula}`)
  await settle(page)
  await editButton(ficha(page)).click()
  const modal = page.locator('[data-modal="entity-edit"]')
  await modal.getByLabel('Teléfono fijo').fill(phone2)
  const edited = saved(page, new RegExp(`/leaders/${leader.personCedula}$`), 'PATCH')
  await modal.getByRole('button', { name: 'Guardar cambios' }).click()
  expect((await edited).status()).toBeLessThan(300)
  await expect(modal).toBeHidden()
  // La ficha y el servidor ya tienen el dato nuevo
  await expect(page.getByText(phone2).first()).toBeVisible()
  expect((await getOk(`/lookup/person/${leader.personCedula}`, 'admin')).person.phone2).toBe(phone2)
  await expectHealthy(page, w)
})

test('[fic-transferir] Transfiere un líder a otro coordinador desde su ficha', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const { leader, other } = await leaderToMove()
  await page.goto(`/#/organizacion/lideres?ficha=${leader.personCedula}`)
  await settle(page)
  await editButton(ficha(page)).click()
  const modal = page.locator('[data-modal="entity-edit"]')
  await modal.getByLabel(/Transferir — Coordinador/).selectOption(other.personCedula)
  await expect(modal.getByText(/Se moverá al guardar — con todos sus afiliados/)).toBeVisible()
  const moved = saved(page, new RegExp(`/leaders/${leader.personCedula}$`), 'PATCH')
  await modal.getByRole('button', { name: 'Guardar cambios' }).click()
  expect((await moved).status()).toBeLessThan(300)
  await expect(modal).toBeHidden()
  expect((await getOk(`/lookup/person/${leader.personCedula}`, 'admin')).leader.coordinator.cedula).toBe(other.personCedula)
  // Con sus afiliados: siguen con el mismo líder
  const affiliates = await getOk(`/affiliates/by-leader/${leader.personCedula}`, 'admin')
  expect(affiliates.every((a) => a.leaderCedula === leader.personCedula)).toBe(true)
  await expectHealthy(page, w)
  // Se devuelve a su coordinador, para las pruebas que siguen
  await ok('PATCH', `/leaders/${leader.personCedula}`, 'admin', { coordinatorCedula: leader.coordinatorCedula })
})
