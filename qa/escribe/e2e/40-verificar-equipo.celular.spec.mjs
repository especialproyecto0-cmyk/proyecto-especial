import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import {
  RUN,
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
} from '../lib.mjs'

// Verificar otra campaña en el celular: el verificador ve su paquete en tarjetas (con los mismos
// botones), abre «Ver los N» desde la tarjeta, y la campaña de origen ve su resumen. Campañas nuevas
// en la copia.

test.describe.configure({ mode: 'serial' })

const F = 40
const S = {}
const D = {}
const p = {}
const V = {}

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA EQUIPO CEL ORIGEN'))
  Object.assign(D, await makeCampaign('QA EQUIPO CEL DESTINO'))
  await ok('POST', '/groups', S.admin, { code: `K${RUN}`, name: `GRUPO CEL ${RUN}` })
  p.c = await makeCoordinator(F, 1, { as: S.admin, firstName: 'COORD CEL' })
  p.l = await makeLeader(F, 2, p.c.cedula, { as: S.admin, firstName: 'LIDER CEL' })
  for (const n of [3, 4, 5]) {
    p[`a${n}`] = await makeAffiliate(F, n, p.l.cedula, {
      as: S.admin,
      firstName: `MISMA DIR ${n}`,
      address: 'CRA 40 # 10-20',
      phone: `31500000${n}0`,
    })
  }
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 1 })
  const d = await ok('POST', '/digitizers', D.admin, { firstName: 'VERIFICADOR', lastName: `CELULAR ${RUN}`, scope: { verify: true } })
  const login = await loginAs(d.username, d.password)
  Object.assign(V, { username: d.username, token: login.body.access_token, user: login.body.user })
  // Los avisos de repetidos, con los números de la destino: celular desde 2 y dirección desde 3
  await ok('PATCH', '/coordinator-access/settings', D.admin, { alerts: { phoneMin: 2, addressMin: 3 } })
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: D.id, enabled: true })
  await ok('PATCH', `/campaign-verify-team/${S.id}/team`, D.admin, { usernames: [V.username], member: true })
  // El coordinador y su líder ya verificados: el paquete que le llega es el de los afiliados
  await ok('GET', `/campaign-verify/${S.id}/pending`, V)
  await ok('POST', `/campaign-verify/${S.id}/decide`, V, { cedulas: [p.c.cedula, p.l.cedula], decision: 'ok' })
})

test('[car-verificar-paquete] En el celular: su paquete en tarjetas, «Ver los 3» desde la tarjeta y decidir', async ({ page }) => {
  const w = await enterWith(page, V.token, V.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('button', { name: new RegExp(`^Campaña ${S.name}`) }).click()
  await expect(page.getByRole('region', { name: 'Tu paquete' })).toContainText('Líder Lider Cel')
  await page.getByRole('tab', { name: 'Tabla' }).click()
  const cards = page.getByRole('list', { name: 'Personas por verificar' })
  await expect(cards.getByRole('listitem')).toHaveCount(3)
  // Sin foto de la persona, cada tarjeta lo dice
  await expect(cards.getByText('Sin foto')).toHaveCount(3)
  await shot(page, 'p25-celular-verificador-tarjetas')

  // «Ver los 3» desde la tarjeta: devolverlos de una vez (la dirección)
  await cards
    .getByRole('listitem')
    .first()
    .getByRole('button', { name: /^Dirección ×3/ })
    .click()
  const group = page.getByRole('dialog', { name: /^La misma dirección: / })
  await expect(group.getByText('3 marcadas')).toBeVisible()
  // En «No entra» está el motivo de la foto; y en «Devolver», «La foto»
  await group.getByRole('button', { name: '✗ No entra…' }).click()
  await expect(group.getByRole('radio', { name: 'La foto es falsa o repetida' })).toBeVisible()
  await group.getByRole('button', { name: 'Cancelar' }).click()
  await group.getByRole('button', { name: '↩ Devolver…' }).click()
  await expect(group.getByRole('checkbox', { name: /^La foto/ })).toBeVisible()
  await group.getByRole('checkbox', { name: /La dirección/ }).check()
  const back = saved(page, /\/campaign-verify\/\d+\/return$/)
  await group.getByRole('button', { name: '↩ Devolver 3' }).click()
  expect((await back).status()).toBeLessThan(300)
  await expect(group.getByText(/Devolviste 3 a «/)).toBeVisible()
  await shot(page, 'p25-celular-ver-los-n')
  await expectHealthy(page, w)
})

test('[ver-origen-verificacion] En el celular: la campaña de origen ve su resumen y lo que le devolvieron', async ({ page }) => {
  const w = await enterWith(page, S.admin.token, S.admin.user)
  await page.goto('/#/verificacion')
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: `Verificación de «${D.name}»` })).toBeVisible()
  await expect(page.getByText('Te devolvieron 3 para corregir.')).toBeVisible()
  await shot(page, 'p25-celular-origen-resumen')
  await page.getByRole('button', { name: 'Corregir ahora' }).click()
  await expect(page.getByText(/Esto te lo devolvió «/)).toBeVisible()
  await expectHealthy(page, w)
})
