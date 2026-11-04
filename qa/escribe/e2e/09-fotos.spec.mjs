import { expect, test } from '@playwright/test'
import { session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { enterAs, expectHealthy, fullName, getOk, leaderUploadsPhoto, makeAffiliate, saved } from '../lib.mjs'

// Revisión de fotos (volantes que suben los líderes): el Admin y el revisor aprueban una y rechazan
// otra; el contador baja y el líder ve el estado nuevo.

const jpeg = (i) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')

// Dos afiliados nuevos del líder de prueba, con la foto subida (por validar)
async function twoToReview(kind) {
  const leader = (await session('leader')).user.personCedula
  const a = await makeAffiliate(19, kind * 10 + 1, leader)
  const b = await makeAffiliate(19, kind * 10 + 2, leader)
  await leaderUploadsPhoto(a.cedula, jpeg(0))
  await leaderUploadsPhoto(b.cedula, jpeg(1))
  return { leader, a, b }
}
const statusOf = async (leader, cedula) =>
  (await getOk(`/affiliates/by-leader/${leader}`, 'leader')).find((x) => x.personCedula === cedula)?.photoStatus

async function decide(page, person, button) {
  const row = page
    .locator('div')
    .filter({ has: page.getByText(new RegExp(`^${fullName(person)}$`, 'i')) })
    .filter({ has: page.getByRole('button', { name: button, exact: true }) })
    .last()
  const done = saved(page, new RegExp(`/affiliates/${person.cedula}/review$`), 'PATCH')
  await row.getByRole('button', { name: button, exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
}

async function reviewFlow(page, role, kind) {
  const { leader, a, b } = await twoToReview(kind)
  const w = await enterAs(page, role)
  await page.goto('/#/fotos')
  await settle(page, 800)
  // Agrupadas por coordinador y líder: se abre el coordinador y después el líder de prueba
  const l = await getOk(`/lookup/person/${leader}`, 'admin')
  const coordName = l.leader.coordinator.name
  const leaderName = `${l.person.firstName} ${l.person.lastName}`
  await page.getByRole('button', { name: new RegExp(`Coordinador: ${coordName}`, 'i') }).click()
  await page
    .getByRole('button', { name: new RegExp(`Líder: ${leaderName}`, 'i') })
    .first()
    .click()
  await expect(page.getByText(new RegExp(`^${fullName(a)}$`, 'i')).first()).toBeVisible()
  await decide(page, a, 'Aprobar')
  await decide(page, b, 'Rechazar')
  expect(await statusOf(leader, a.cedula), 'el líder la ve aprobada').toBe('approved')
  expect(await statusOf(leader, b.cedula), 'el líder la ve rechazada').toBe('rejected')
  await expectHealthy(page, w)
}

test('[fot-aprobar] El Admin aprueba una foto y rechaza otra', async ({ page }) => {
  await reviewFlow(page, 'admin', 1)
})

test('[rev-lista] [rev-aprobar] El revisor ve las fotos por validar agrupadas y aprueba y rechaza', async ({ page }) => {
  await reviewFlow(page, 'reviewer', 2)
})
