import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { get, getOk, session } from '../lib/api.mjs'

// Alcance de los roles de campo: además de "puede usar esta ruta", que solo
// vea lo suyo. Un Líder no ve los afiliados de otro líder; un Coordinador, los
// de líderes que no son suyos; un Pedagogo, las notas de líderes que no tiene
// asignados.

const has = (role) => CONFIGURED_ROLES.includes(role)
let leaders = []

before(async () => {
  if (has('admin')) leaders = await getOk('/leaders', 'admin')
})

const foreignLeader = (exceptCoordinator, exceptLeader) =>
  leaders.find((l) => l.coordinatorCedula !== exceptCoordinator && l.personCedula !== exceptLeader)?.personCedula

describe('Alcance: cada rol de campo ve solo lo suyo', () => {
  it('[lid-lista] Líder: ve sus afiliados y los de otro líder no', { skip: !has('leader') && 'sin usuario Líder' }, async () => {
    const me = (await session('leader')).user.personCedula
    const mine = await getOk(`/affiliates/by-leader/${me}`, 'leader')
    assert.ok(
      mine.every((a) => a.leaderCedula === me),
      'le llegan afiliados de otro líder',
    )
    const other = foreignLeader(null, me)
    assert.equal((await get(`/affiliates/by-leader/${other}`, { role: 'leader' })).status, 403)
    assert.equal((await get(`/affiliates/claims/by-leader/${other}`, { role: 'leader' })).status, 403)
  })

  it('[lid-lista] Líder: en el mapa solo cuenta a los suyos', { skip: !has('leader') && 'sin usuario Líder' }, async () => {
    const me = (await session('leader')).user.personCedula
    const mine = await getOk(`/affiliates/by-leader/${me}`, 'leader')
    const map = await getOk('/map/voting-places', 'leader')
    assert.ok(map.summary.total <= mine.length, `el mapa le muestra ${map.summary.total} y él tiene ${mine.length}`)
    const other = foreignLeader(null, me)
    assert.equal((await get(`/map/voting-places?leaderCedula=${other}`, { role: 'leader' })).status, 403)
  })

  it(
    '[coo-lideres] Coordinador: ve sus líderes y los de otro coordinador no',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      const me = (await session('coordinator')).user.personCedula
      const mine = await getOk(`/leaders/by-coordinator/${me}`, 'coordinator')
      assert.ok(mine.length > 0, 'el coordinador de prueba no tiene líderes')
      const otherCoordinator = leaders.find((l) => l.coordinatorCedula && l.coordinatorCedula !== me)?.coordinatorCedula
      assert.equal((await get(`/leaders/by-coordinator/${otherCoordinator}`, { role: 'coordinator' })).status, 403)
      assert.equal((await get(`/affiliates/progress/by-coordinator/${otherCoordinator}`, { role: 'coordinator' })).status, 403)
      assert.equal((await get(`/affiliates/claims/by-coordinator/${otherCoordinator}`, { role: 'coordinator' })).status, 403)
    },
  )

  it(
    '[coo-afil] Coordinador: no ve afiliados ni cruces de un líder ajeno',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      const me = (await session('coordinator')).user.personCedula
      const other = foreignLeader(me, null)
      assert.equal((await get(`/affiliates/by-leader/${other}`, { role: 'coordinator' })).status, 403, 'afiliados de un líder ajeno')
      assert.equal((await get(`/affiliates/claims/by-leader/${other}`, { role: 'coordinator' })).status, 403, 'cruces de un líder ajeno')
    },
  )

  it(
    '[coo-lideres] Coordinador: no puede bajar la lista completa de afiliados de la campaña',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      const r = await get('/affiliates', { role: 'coordinator' })
      assert.equal(r.status, 403, `GET /affiliates le entrega ${Array.isArray(r.data) ? r.data.length : '?'} afiliados de toda la campaña`)
    },
  )

  it(
    '[pdg-lista] Pedagogo: no ve notas de un líder que no tiene asignado',
    { skip: !has('pedagogo') && 'sin usuario Pedagogo' },
    async () => {
      const mine = await getOk('/pedagogy/my-leaders', 'pedagogo')
      const list = Array.isArray(mine) ? mine : (mine?.leaders ?? [])
      const assigned = new Set(list.map((l) => l.personCedula ?? l.cedula))
      const other = leaders.find((l) => !assigned.has(l.personCedula))?.personCedula
      assert.equal((await get(`/pedagogy/leaders/${other}/notes`, { role: 'pedagogo' })).status, 403)
    },
  )

  for (const role of ['reviewer', 'llamador', 'pedagogo', 'pedagogo_afiliados']) {
    it(
      `[permisos] ${role}: no ve el mapa ni baja su Excel con todos los afiliados`,
      { skip: !has(role) && `sin usuario ${role}` },
      async () => {
        for (const path of ['/map/voting-places', '/map/export.xlsx', '/map/unlocated/noCensus']) {
          const { status } = await get(path, { role })
          assert.equal(status, 403, `${role} → ${path} respondió ${status}`)
        }
      },
    )
  }
})
