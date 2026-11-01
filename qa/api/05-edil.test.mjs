import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EDIL_ADMIN } from '../lib/env.mjs'
import { get, session } from '../lib/api.mjs'

// Campaña Edil: el servidor le deja usar solo su lista blanca. Lo que su menú
// necesita debe responder; lo que no le corresponde (la foto del volante,
// credenciales, pedagogía, llamadas, transporte, censo) debe dar 403. La foto
// de cada persona sí la tiene (ficha, Manual y Cargas › Fotos de personas).

const skip = !EDIL_ADMIN && 'sin usuario QA_EDIL_ADMIN'

describe('Campaña Edil', { skip }, () => {
  it('[edi-menu] entra como admin de una campaña Edil', async () => {
    const s = await session('edil_admin')
    assert.equal(s.user.role, 'admin')
    assert.equal(s.user.campaign?.type ?? s.user.campaignType ?? 'edil', 'edil')
  })

  const needed = [
    '/lookup/summary',
    '/groups',
    '/coordinators',
    '/leaders',
    '/affiliates/page?limit=1',
    '/affiliates/report-data',
    '/affiliates/counts-by-leader',
    '/affiliates/claims',
    '/map/voting-places',
    '/system/settings',
    '/report-formats',
  ]
  for (const path of needed) {
    it(`[edi-informes] puede usar ${path}`, async () => {
      const { status } = await get(path, { role: 'edil_admin' })
      assert.equal(status, 200, `${path} respondió ${status}`)
    })
  }

  const forbidden = [
    '/affiliates/for-review',
    '/affiliates/review-summary',
    '/users',
    '/pedagogy/visits',
    '/affiliate-pedagogy/rounds',
    '/calls',
    '/transport/report?scope=coordinator&cedula=1',
    '/census/status',
    // Sin credenciales, sus coordinadores no entran: no hay coordinadores que digiten
    '/coordinator-access',
    '/coordinator-access/presence',
    // La foto del volante (Revisión de fotos y la de cada afiliado)
    '/affiliates/1/photo-url',
    '/lookup/person/1/photos',
  ]
  it('[edi-fotos] la foto de la persona sí: la de alguien de la campaña y las de Fotos de personas', async () => {
    const coordinators = await get('/coordinators', { role: 'edil_admin' })
    const cedula = coordinators.data?.[0]?.personCedula
    for (const path of ['/person-photos/recent', ...(cedula ? [`/person-photos/${cedula}`] : [])]) {
      const { status } = await get(path, { role: 'edil_admin' })
      assert.equal(status, 200, `${path} respondió ${status}`)
    }
    // Alguien que no está: no existe (404), pero la ruta está abierta (no 403)
    const { status } = await get('/person-photos/1', { role: 'edil_admin' })
    assert.equal(status, 404, `/person-photos/1 respondió ${status}`)
  })

  for (const path of forbidden) {
    it(`[edi-menu] no puede usar ${path.split('?')[0]}`, async () => {
      const { status } = await get(path, { role: 'edil_admin' })
      assert.equal(status, 403, `${path} respondió ${status}`)
    })
  }
})
