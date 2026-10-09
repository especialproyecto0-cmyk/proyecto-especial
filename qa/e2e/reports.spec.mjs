import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { REPORT_CATALOG } from '../../frontend-eve/src/utils/reportCatalog.js'
import { SUGGESTED_FORMATS } from '../../frontend-eve/src/utils/reportFormats.js'
import { enterAs, settle, expectHealthy, resetWatch } from './lib.mjs'

// Informes: cada uno de los informes del catálogo (la misma lista de la app)
// abre, y su "Ver PDF" y "Ver Excel" arman la vista previa sin descargar nada.
// Cada formato sugerido abre su informe ya armado.

const reports = REPORT_CATALOG.flatMap((c) => c.reports)
const role = 'admin'

async function openPreview(page, kind) {
  const button = page.getByRole('button', { name: new RegExp(`^Ver ${kind}`) }).first()
  if (!(await button.count()) || !(await button.isEnabled())) return 'sin botón activo (pide elegir algo primero)'
  const started = Date.now()
  await button.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible({ timeout: 120_000 })
  // Armada: el botón de descargar se activa (o dice que no hay datos)
  await expect(dialog.getByText('Preparando…')).toBeHidden({ timeout: 90_000 })
  const ready = dialog.getByRole('button', { name: `Descargar ${kind}` }).or(dialog.getByText('No hay datos con esta selección'))
  await expect(ready.first()).toBeVisible()
  // En un informe grande la vista previa sale primero y "Descargar" espera el archivo completo
  if (await dialog.getByRole('button', { name: `Descargar ${kind}` }).count()) {
    await expect(dialog.getByRole('button', { name: `Descargar ${kind}` }).last()).toBeEnabled({ timeout: 150_000 })
  }
  const meta = `${((Date.now() - started) / 1000).toFixed(1)} s · ` + (await dialog.innerText()).split('\n').slice(0, 4).join(' · ')
  await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
  await expect(dialog).toBeHidden()
  return meta
}

test.describe('Informes', () => {
  test.skip(!CONFIGURED_ROLES.includes(role), 'sin usuario Admin')

  for (const r of reports) {
    test(`[inf-total] [vp-abrir] ${r.label}`, async ({ page }, info) => {
      const w = await enterAs(page, role)
      await page.goto(`/#/informes?informe=${r.slug}`)
      await settle(page, 800)
      await expectHealthy(page, w)
      // Lo de abajo cambia de tamaño en el celular; la vista previa se prueba en el computador
      if (info.project.name !== 'computador') return
      for (const kind of ['PDF', 'Excel']) {
        resetWatch(w)
        const meta = await openPreview(page, kind)
        info.annotations.push({ type: kind, description: meta })
        await expectHealthy(page, w)
      }
    })
  }

  test('[fmt-sug] los formatos sugeridos abren su informe ya armado', async ({ page }) => {
    const w = await enterAs(page, role)
    for (const f of SUGGESTED_FORMATS) {
      resetWatch(w)
      await page.goto('/#/informes')
      await settle(page)
      await page.getByRole('button', { name: f.name, exact: true }).click()
      await settle(page, 800)
      const query = new URL(page.url().replace('#/', '')).searchParams
      expect(query.get('informe'), f.name).toBe(f.reportSlug)
      for (const [k, v] of Object.entries(f.params)) expect(query.get(k), `${f.name}: ${k}`).toBe(v)
      await expectHealthy(page, w)
    }
  })

  test('[inf-orden-url] el orden queda en el link y al abrirlo sale igual', async ({ page }) => {
    const w = await enterAs(page, role)
    await page.goto('/#/informes?informe=directorio&orden=cedula-desc&orden2=ninguno')
    await settle(page, 800)
    await expect(page.getByLabel('Ordenar por', { exact: true })).toHaveValue('cedula')
    await expect(page.getByRole('group', { name: 'Sentido de Ordenar por' }).getByRole('button', { pressed: true })).toHaveText(/9 → 1/)
    await page.reload()
    await settle(page, 800)
    await expect(page.getByLabel('Ordenar por', { exact: true })).toHaveValue('cedula')
    await expectHealthy(page, w)
  })
})
