import { test } from '@playwright/test'
import { CONFIGURED_ROLES, EDIL_ADMIN } from '../lib/env.mjs'
import { menuFor } from '../../frontend-eve/src/utils/navigation.js'
import { ITEM_SLUGS, SUB_SLUGS } from '../../frontend-eve/src/utils/hashRoute.js'
import { enterAs, settle, expectHealthy, resetWatch } from './lib.mjs'

// Admin, Supervisor y Visor (y el admin de una Edil): cada opción de SU menú
// — la misma lista que pinta la app, importada de navigation.js — abre sin
// errores, sin que el servidor rechace nada, sin intentar guardar y sin
// salirse de la pantalla. Las pantallas con pestañas se recorren todas.

// Ids del checklist por pantalla
const TAGS = {
  home: 'ini-cifras',
  organization: 'org-coord',
  search: 'bus-buscar',
  uploads: 'car-export',
  review: 'fot-lista',
  census: 'cen-estado',
  externalCross: 'ext-subir',
  reports: 'inf-catalogo',
  graphs: 'gra-filtros',
  pedagogy: 'ped-lideres',
  calls: 'lla-lista',
  transport: 'tra-coord',
  map: 'map-puestos',
  credentials: 'cre-filtros',
  settings: 'con-ubic',
}

const roles = [
  ...['admin', 'supervisor', 'viewer'].filter((r) => CONFIGURED_ROLES.includes(r)).map((r) => ({ role: r, campaignType: 'concejal' })),
  ...(EDIL_ADMIN ? [{ role: 'edil_admin', menuRole: 'admin', campaignType: 'edil' }] : []),
]

for (const { role, menuRole = role, campaignType } of roles) {
  const items = menuFor(menuRole, { campaignType })
  test.describe(`Pantallas de ${role}`, () => {
    for (const item of items) {
      const subs = SUB_SLUGS[item.id] ? Object.values(SUB_SLUGS[item.id]) : [null]
      test(`[ent-menu] [${TAGS[item.id] ?? item.id}] ${role} · ${item.label}`, async ({ page }) => {
        const w = await enterAs(page, role)
        for (const sub of subs) {
          resetWatch(w)
          await page.goto(`/#/${ITEM_SLUGS[item.id]}${sub ? `/${sub}` : ''}`)
          await settle(page, item.id === 'map' ? 1500 : 600)
          await test.step(sub ? `${item.label} › ${sub}` : item.label, () => expectHealthy(page, w))
        }
      })
    }
  })
}
