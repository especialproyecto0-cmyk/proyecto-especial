import { expect, test } from '@playwright/test'
import { session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { enterAs, expectHealthy, getOk, makeAffiliate, saved } from '../lib.mjs'

// En el celular del líder: subir la foto de un afiliado (queda «Por validar»).

test('[lid-foto] El líder sube la foto de un afiliado desde el celular', async ({ page }) => {
  const leader = (await session('leader')).user.personCedula
  const a = await makeAffiliate(20, 1, leader)
  const w = await enterAs(page, 'leader')
  await page.goto('/')
  await settle(page, 800)
  await page.getByLabel('Buscar por nombre o cédula').fill(a.cedula)
  const input = page.getByLabel(/^Elegir la foto de .+ de la galería$/i).first()
  const done = saved(page, new RegExp(`/affiliates/${a.cedula}/upload-photo$`), 'PATCH')
  await input.setInputFiles({ name: 'volante.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[1], 'base64') })
  expect((await done).status()).toBeLessThan(300)
  await expect(page.getByText('Por validar').first()).toBeVisible()
  const mine = await getOk(`/affiliates/by-leader/${leader}`, 'leader')
  expect(mine.find((x) => x.personCedula === a.cedula)?.photoStatus).toBe('uploaded')
  await expectHealthy(page, w)
})
