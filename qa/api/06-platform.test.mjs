import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { get, getOk } from '../lib/api.mjs'

// Super Admin (plataforma): sus pantallas responden y, desde su sesión, no se
// ven los datos de ninguna campaña (para eso "entra" como su admin).

const skip = !CONFIGURED_ROLES.includes('superadmin') && 'sin usuario QA_SUPERADMIN'

describe('Super Admin', { skip }, () => {
  it('[sup-campanas] lista de campañas con tipo, estado y responsable', async () => {
    const list = await getOk('/platform/campaigns', 'superadmin')
    assert.ok(Array.isArray(list) && list.length > 0)
    for (const c of list) {
      assert.ok(c.id && c.name, 'campaña sin id o nombre')
      assert.ok(['concejal', 'edil'].includes(c.type), `tipo raro: ${c.type}`)
      assert.equal(typeof c.active, 'boolean')
    }
  })

  it('[sup-censo] estado del censo nacional', async () => {
    await getOk('/census/status', 'superadmin')
    await getOk('/platform/census/cross-stats', 'superadmin')
  })

  it('[sup-cruzar] cruzar dos campañas y la matriz de coincidencias', async () => {
    const list = await getOk('/platform/campaigns', 'superadmin')
    await getOk('/platform/compare/matrix', 'superadmin')
    if (list.length >= 2) {
      const r = await get(`/platform/compare?a=${list[0].id}&b=${list[1].id}`, { role: 'superadmin' })
      assert.ok(r.status === 200 || r.status === 400, `compare respondió ${r.status}`)
    }
  })

  it('[sup-resp] lista de respaldos', async () => {
    const list = await getOk('/platform/backups', 'superadmin')
    assert.ok(Array.isArray(list) || Array.isArray(list?.backups), 'la lista de respaldos no es una lista')
    // Las campañas de hoy: el filtro separa las eliminadas y «Restaurar personas» ofrece solo estas
    const campaigns = await getOk('/platform/campaigns', 'superadmin')
    assert.deepEqual(
      list.campaigns.map((c) => c.id).sort((a, b) => a - b),
      campaigns.map((c) => c.id).sort((a, b) => a - b),
    )
  })

  // Solo se consulta: ¿está una cédula en un respaldo? (no se restaura nada)
  it('[sup-personas] buscar una persona en un respaldo', async () => {
    const list = await getOk('/platform/backups', 'superadmin')
    const backup = (list.backups ?? list).find((b) => b.campaigns?.length)
    if (!backup) return
    const campaign = backup.campaigns[0].id
    const found = await getOk(`/platform/backups/${backup.id}/person?campaign=${campaign}&cedula=QA-NO-EXISTE`, 'superadmin')
    assert.equal(found.found, false, 'una cédula que no existe salió como encontrada')
    assert.ok(Array.isArray(found.roles) || found.inCampaign === false)
  })

  it('[sup-campanas] desde su sesión no ve datos de campañas', async () => {
    for (const path of ['/lookup/summary', '/affiliates/report-data', '/users', '/leaders']) {
      const { status } = await get(path, { role: 'superadmin' })
      assert.ok([401, 403].includes(status), `${path} respondió ${status}`)
    }
  })
})
