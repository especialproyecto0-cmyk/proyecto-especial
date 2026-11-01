import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIGURED_ROLES, EDIL_ADMIN } from '../lib/env.mjs'
import { get, getOk } from '../lib/api.mjs'

// Verificar una campaña antes de integrarla (Super Admin › Integrar ›
// «Verificar antes de integrar»; ver backend campaign-verify). Solo lee: el
// Super Admin ve cómo va, el admin de la campaña de origen su «Por
// corregir», y cada parte es solo de quien le toca.

const has = (role) => CONFIGURED_ROLES.includes(role)

describe('Verificar una campaña antes de integrarla', () => {
  it(
    '[sup-verificar] el Super Admin ve si está prendida y cómo va, para un origen y un destino',
    { skip: !has('superadmin') && 'sin QA_SUPERADMIN' },
    async () => {
      const list = await getOk('/platform/campaigns', 'superadmin')
      if (list.length < 2) return
      const data = await getOk(`/platform/verify?source=${list[0].id}&destination=${list[1].id}`, 'superadmin')
      assert.equal(typeof data.enabled, 'boolean')
      assert.equal(data.source.id, list[0].id)
      assert.equal(data.destination.id, list[1].id)
      if (data.enabled) {
        for (const k of ['total', 'ok', 'unlisted', 'rejected', 'returned', 'pending', 'ready'])
          assert.ok(Number.isInteger(data.totals[k]), `totals.${k}`)
        assert.ok(Array.isArray(data.coordinators) && Array.isArray(data.verifiers))
      }
      // La misma campaña de origen y destino no se puede
      const same = await get(`/platform/verify?source=${list[0].id}&destination=${list[0].id}`, { role: 'superadmin' })
      assert.equal(same.status, 400)
    },
  )

  it(
    '[cor-lista] el admin de la campaña de origen: si la están verificando y cuánto le devolvieron',
    { skip: !has('admin') && 'sin QA_ADMIN' },
    async () => {
      const status = await getOk('/verify-returns', 'admin')
      assert.equal(typeof status.active, 'boolean')
      assert.ok(Number.isInteger(status.returned))
      const list = await getOk('/verify-returns/list?limit=5', 'admin')
      assert.ok(Array.isArray(list.rows) && Number.isInteger(list.total))
    },
  )

  it('[cor-lista] también el de una campaña Edil', { skip: !EDIL_ADMIN && 'sin QA_EDIL_ADMIN' }, async () => {
    const r = await get('/verify-returns', { role: 'edil_admin' })
    assert.equal(r.status, 200)
  })

  it('[ver-campana] cada parte es solo de quien le toca', async () => {
    const forbidden = [
      ['/campaign-verify/sources', 'admin'],
      ['/campaign-verify/sources', 'coordinator'],
      ['/platform/verify?source=1&destination=2', 'admin'],
      ['/verify-returns', 'supervisor'],
      ['/verify-returns', 'viewer'],
      ['/verify-returns', 'coordinator'],
    ]
    for (const [path, role] of forbidden) {
      if (!has(role)) continue
      const { status } = await get(path, { role })
      assert.equal(status, 403, `${role} ${path} respondió ${status}`)
    }
  })
})
