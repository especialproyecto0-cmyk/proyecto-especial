import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { coordinatorAccess, get, getOk, isFeatureGated, session } from '../lib/api.mjs'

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
    // Los cruces traen de quién es cada cédula: tampoco los suyos (hallazgo n.º 100)
    assert.equal((await get(`/affiliates/claims/by-leader/${me}`, { role: 'leader' })).status, 403, 'sus propios cruces')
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
      if ((await coordinatorAccess()).showLeaders) {
        const mine = await getOk(`/leaders/by-coordinator/${me}`, 'coordinator')
        assert.ok(mine.length > 0, 'el coordinador de prueba no tiene líderes')
      } else {
        // «Mis Líderes» apagado (lo decide el Admin): el servidor no le entrega ni los suyos
        const r = await get(`/leaders/by-coordinator/${me}`, { role: 'coordinator' })
        assert.ok(isFeatureGated('coordinator', r), `con «Mis Líderes» apagado recibió ${r.status}`)
        assert.ok((await getOk('/coordinator-digit/leaders', 'coordinator')).length > 0, 'el coordinador de prueba no tiene líderes')
      }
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
      // Ni los de sus propios líderes ni los suyos: traen de quién es cada cédula (hallazgo n.º 100)
      const mine = leaders.find((l) => l.coordinatorCedula === me)?.personCedula
      if (mine) assert.equal((await get(`/affiliates/claims/by-leader/${mine}`, { role: 'coordinator' })).status, 403, 'cruces de su líder')
      assert.equal((await get(`/affiliates/claims/by-coordinator/${me}`, { role: 'coordinator' })).status, 403, 'sus propios cruces')
    },
  )

  it(
    '[coo-lideres] Coordinador: no puede bajar la lista completa de afiliados de la campaña',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      // La ruta ya no existe para nadie (tanda A3, hallazgo n.º 156): 404; antes, 403 para el coordinador
      const r = await get('/affiliates', { role: 'coordinator' })
      assert.ok([403, 404].includes(r.status), `GET /affiliates le entrega ${Array.isArray(r.data) ? r.data.length : '?'} afiliados de toda la campaña`)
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

  it(
    '[llm-lista] Llamador: solo ve los afiliados de lo que le asignaron (y sin asignaciones, a nadie)',
    { skip: (!has('llamador') || !has('admin')) && 'sin usuario Llamador o Admin' },
    async () => {
      const me = (await session('llamador')).user.personCedula
      const summary = await getOk('/calls/my-assignments', 'llamador')
      const page = await getOk('/calls/affiliates/page?limit=200', 'llamador')
      if (summary.coordinators + summary.leaders === 0) {
        assert.equal(page.total, 0, 'sin asignaciones no debería ver a nadie')
      } else {
        const mine = (await getOk('/calls/assignments', 'admin')).filter((a) => a.callerCedula === me)
        const coords = new Set(mine.filter((a) => a.kind === 'coordinator').map((a) => a.coordinatorCedula))
        const loose = new Set(mine.filter((a) => a.kind === 'leader').map((a) => a.leaderCedula))
        for (const row of page.rows) {
          assert.ok(coords.has(row.coordinatorCedula) || loose.has(row.leaderCedula), `ve a ${row.personCedula}, que no le asignaron`)
        }
      }
      // El historial de un afiliado que no le toca, no
      const all = await getOk('/calls/affiliates/page?limit=200', 'admin')
      const visible = new Set(page.rows.map((r) => r.personCedula))
      const foreign = all.rows.find((r) => !visible.has(r.personCedula))
      // (solo si todo lo suyo cabe en una página: así se sabe con certeza que no le toca)
      if (page.total <= page.rows.length && foreign) {
        assert.equal((await get(`/calls/affiliates/${foreign.personCedula}/history`, { role: 'llamador' })).status, 403)
      }
    },
  )

  // Coordinadores que digitan (Cargas › Digitadores › Coordinadores): solo lectura
  it(
    '[coo-habilitado] Coordinador: solo lo que el Admin le habilitó, y nada del Admin ni del verificador',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      const me = (await session('coordinator')).user.personCedula
      const access = await coordinatorAccess()
      assert.ok(['off', 'open', 'closed'].includes(access.digit), `digit: ${access.digit}`)
      for (const path of [
        '/coordinator-access',
        '/coordinator-access/follow-ups',
        '/coordinator-access/not-in',
        `/coordinator-access/${me}/activity`,
        `/coordinator-access/${me}/activity/typed?day=2026-10-14`,
        `/digitizers/${me}/activity`,
        '/coordinator-verify',
        '/coordinator-verify/next',
        '/coordinator-verify/pending',
        '/coordinator-verify/drafts/1',
      ]) {
        assert.equal((await get(path, { role: 'coordinator' })).status, 403, path)
      }
      // Lo digitado con un líder ajeno: no
      const other = foreignLeader(me, null)
      assert.equal((await get(`/coordinator-digit/leaders/${other}/drafts`, { role: 'coordinator' })).status, 403, 'planilla de un líder ajeno')
      // Lo que no entró: solo si se lo dejaron ver
      const notIn = await get('/coordinator-digit/not-in', { role: 'coordinator' })
      if (access.showRejected) assert.equal(notIn.status, 200)
      else assert.ok(isFeatureGated('coordinator', notIn), `«lo que no entró» oculto respondió ${notIn.status}`)
    },
  )

  it('[car-coordinadores] Admin: cada coordinador con lo que le dejó ver, y los verificadores', { skip: !has('admin') && 'sin usuario Admin' }, async () => {
    const [access, coordinators] = await Promise.all([getOk('/coordinator-access', 'admin'), getOk('/coordinators', 'admin')])
    assert.equal(access.coordinators.length, coordinators.length, 'no salen todos los coordinadores')
    for (const c of access.coordinators) {
      for (const key of ['digitEnabled', 'showRejected', 'showLeaders', 'hasAccount']) assert.equal(typeof c[key], 'boolean', `${c.cedula}.${key}`)
      assert.ok(c.toVerify <= c.sent && c.notIn <= c.sent, `cifras de ${c.cedula}`)
    }
    assert.ok(Array.isArray(access.verifiers))
  })

  it('[car-alertas] Admin: las alertas de datos raros de cada coordinador y desde cuántos iguales avisan', { skip: !has('admin') && 'sin usuario Admin' }, async () => {
    const access = await getOk('/coordinator-access', 'admin')
    for (const key of ['phoneMin', 'addressMin', 'ownMin', 'sequenceMin']) assert.ok(Number.isInteger(access.settings.alerts[key]), `settings.alerts.${key}`)
    for (const c of access.coordinators) {
      assert.ok(Number.isInteger(c.alerts.withAlerts) && c.alerts.withAlerts <= c.sent, `alertas de ${c.cedula}`)
      assert.equal(typeof c.alerts.kinds, 'object')
    }
  })

  it('[car-calendario] Admin: el calendario de actividad de un coordinador (plazos y un contador por día)', { skip: !has('admin') && 'sin usuario Admin' }, async () => {
    const access = await getOk('/coordinator-access', 'admin')
    const c = access.coordinators[0]
    if (!c) return
    const a = await getOk(`/coordinator-access/${c.cedula}/activity`, 'admin')
    assert.equal(a.coordinator.cedula, c.cedula)
    assert.match(a.today, /^\d{4}-\d{2}-\d{2}$/)
    for (const p of a.plazos) {
      assert.match(p.from, /^\d{4}-\d{2}-\d{2}$/, 'inicio del plazo')
      assert.ok(p.to === null || p.to >= p.from, `fin del plazo ${p.id}`)
      assert.equal(typeof p.open, 'boolean')
    }
    let last = ''
    for (const d of a.days) {
      assert.ok(d.day > last && d.day <= a.today, `días en orden y no después de hoy: ${d.day}`)
      last = d.day
      for (const k of ['typed', 'corrected', 'approved', 'notIn', 'returned', 'integrated']) assert.ok(Number.isInteger(d[k]) && d[k] >= 0, `${d.day}.${k}`)
      assert.equal(d.verifiers.reduce((n, v) => n + v.approved, 0), d.approved, `aprobados de ${d.day}`)
      assert.equal(d.admins.reduce((n, x) => n + x.integrated, 0), d.integrated, `integrados de ${d.day}`)
    }
    // Lo que digitó un día (de a 100); un día que no es fecha, no
    const typed = await getOk(`/coordinator-access/${c.cedula}/activity/typed?day=${a.today}`, 'admin')
    assert.ok(typed.total >= typed.items.length && typed.items.length <= 100)
    assert.equal((await get(`/coordinator-access/${c.cedula}/activity/typed?day=ayer`, { role: 'admin' })).status, 400)
    assert.equal((await get('/coordinator-access/0000000000/activity', { role: 'admin' })).status, 404)
  })

  it('[car-digitador-calendario] Admin: el calendario de actividad de un digitador (lo digitado, lo verificado y sus plazos)', { skip: !has('admin') && 'sin usuario Admin' }, async () => {
    const team = await getOk('/digitizers', 'admin')
    const d = team.digitizers?.[0]
    if (!d) return
    const a = await getOk(`/digitizers/${d.personCedula}/activity`, 'admin')
    assert.equal(a.digitizer.cedula, d.personCedula)
    assert.equal(typeof a.digitizer.scope, 'object')
    assert.ok(Number.isInteger(a.digitizer.waiting) && a.digitizer.waiting >= 0)
    for (const p of a.plazos) assert.ok(p.to === null || p.to >= p.from, `plazo ${p.id}`)
    let last = ''
    for (const x of a.days) {
      assert.ok(x.day > last && x.day <= a.today, `días en orden: ${x.day}`)
      last = x.day
      assert.equal(x.affiliates + x.leaders + x.coordinators, x.typed, `lo digitado de ${x.day}`)
      assert.equal(x.byCoordinator.reduce((n, c) => n + c.approved, 0), x.approved, `lo verificado de ${x.day}`)
      for (const k of ['inBase', 'integrated', 'crossed', 'alerts', 'notIn', 'returned']) assert.ok(Number.isInteger(x[k]) && x[k] >= 0, `${x.day}.${k}`)
    }
    const typed = await getOk(`/digitizers/${d.personCedula}/activity/typed?day=${a.today}`, 'admin')
    assert.ok(typed.total >= typed.items.length && typed.items.length <= 100)
    assert.equal((await get(`/digitizers/${d.personCedula}/activity/typed?day=ayer`, { role: 'admin' })).status, 400)
    assert.equal((await get('/digitizers/0000000000/activity', { role: 'admin' })).status, 404)
  })

  it('[car-enlinea] Admin: quién está en línea, lo de hoy y las fotos que faltan', { skip: !has('admin') && 'sin usuario Admin' }, async () => {
    const [access, presence] = await Promise.all([getOk('/coordinator-access', 'admin'), getOk('/coordinator-access/presence', 'admin')])
    const isDateOrNull = (v) => v === null || !Number.isNaN(new Date(v).getTime())
    for (const c of access.coordinators) {
      assert.ok(isDateOrNull(c.lastSeenAt) && isDateOrNull(c.accessUntil), `fechas de ${c.cedula}`)
      assert.equal(typeof c.hasPhoto, 'boolean', `${c.cedula}.hasPhoto`)
      assert.ok(c.today >= 0 && c.leadersNoPhoto <= c.leaders, `cifras de hoy y de fotos de ${c.cedula}`)
    }
    assert.equal(typeof access.settings?.photoRequired, 'boolean', 'falta «Foto obligatoria para digitar»')
    // Lo liviano de cada 30 s: solo coordinadores de la lista, con lo de hoy que cuadra
    const byCedula = new Map(access.coordinators.map((c) => [c.cedula, c]))
    for (const p of presence.coordinators) {
      assert.ok(byCedula.has(p.cedula), `presencia de un coordinador que no está: ${p.cedula}`)
      assert.ok(p.today >= byCedula.get(p.cedula).today, `lo de hoy bajó para ${p.cedula}`)
    }
  })

  it(
    '[coo-plazo] [coo-foto] [coo-corregir] [coo-totales] [coo-buscar] Coordinador: su plazo, las fotos, lo devuelto, los totales y el buscador',
    { skip: !has('coordinator') && 'sin usuario Coordinador' },
    async () => {
      const me = (await session('coordinator')).user.personCedula
      const access = await coordinatorAccess()
      assert.ok(access.accessUntil === null || !Number.isNaN(new Date(access.accessUntil).getTime()), 'plazo de la cuenta')
      assert.equal(typeof access.photoRequired, 'boolean')
      assert.ok(access.photo === null || typeof access.photo.url === 'string', 'su foto')
      if (access.digit !== 'open') return
      const mine = await getOk('/coordinator-digit/leaders', 'coordinator')
      for (const l of mine) {
        assert.equal(typeof l.hasPhoto, 'boolean', `${l.cedula}.hasPhoto`)
        assert.ok(Number.isInteger(l.returned), `${l.cedula}.returned (devueltos para corregir)`)
        // [coo-totales] En la base, y de esos cuántos digitó él
        assert.ok(Number.isInteger(l.inBase) && l.inBaseByMe >= 0 && l.inBaseByMe <= l.inBase, `${l.cedula}: totales en la base`)
      }
      // [coo-buscar] Buscar en todo lo enviado: menos de 3 letras no busca; lo que encuentra es suyo
      assert.deepEqual(await getOk('/coordinator-digit/search?q=ab', 'coordinator'), [])
      const found = await getOk('/coordinator-digit/search?q=' + encodeURIComponent('a a a'), 'coordinator')
      assert.ok(Array.isArray(found) && found.length <= 30)
      for (const d of found) assert.ok(typeof d.state === 'string' && d.leaderName, `buscado ${d.cedula}`)
      // [coo-corregir] Lo que le devolvieron: cada uno con qué revisar
      const returned = await getOk('/coordinator-digit/returned', 'coordinator')
      assert.ok(Array.isArray(returned))
      for (const d of returned) assert.ok(d.reason.startsWith('Revisa') && Array.isArray(d.returnFields), `devuelto ${d.cedula}`)
      assert.equal(returned.length, mine.reduce((sum, l) => sum + l.returned, 0), 'los devueltos no cuadran con los de cada líder')
      // Permiso para la foto de un líder ajeno: no
      const other = foreignLeader(me, null)
      if (other) assert.equal((await get(`/coordinator-digit/person-photo/${other}/ticket`, { role: 'coordinator' })).status, 403, 'foto de un líder ajeno')
      // De uno suyo: solo si no tiene (si ya tiene, 409: la cambia el admin)
      if (mine[0]) {
        const { status } = await get(`/coordinator-digit/person-photo/${mine[0].cedula}/ticket`, { role: 'coordinator' })
        assert.equal(status, mine[0].hasPhoto ? 409 : 200, `foto de su líder respondió ${status}`)
      }
    },
  )

  it('[fic-foto] La foto de la persona: el Visor la ve y no la cambia; el Revisor no la ve', async () => {
    const someone = leaders[0]?.personCedula
    if (!someone) return
    if (has('viewer')) {
      const seen = await getOk(`/person-photos/${someone}`, 'viewer')
      assert.ok(seen.photo === null || (typeof seen.photo.url === 'string' && ['registro', 'persona'].includes(seen.photo.kind)))
      assert.equal((await get(`/person-photos/${someone}/ticket`, { role: 'viewer' })).status, 403)
      // La de «Imprimir ficha»: la imagen misma, o nada si no tiene
      const printed = await getOk(`/person-photos/${someone}/image`, 'viewer')
      assert.ok(printed.image === null || (printed.image.startsWith('data:image/jpeg;base64,') && ['registro', 'persona'].includes(printed.kind)))
    }
    if (has('reviewer')) {
      assert.equal((await get(`/person-photos/${someone}`, { role: 'reviewer' })).status, 403)
      assert.equal((await get(`/person-photos/${someone}/image`, { role: 'reviewer' })).status, 403)
    }
    if (has('admin')) {
      const recent = await getOk('/person-photos/recent?range=all&limit=5', 'admin')
      assert.ok(recent.total >= recent.rows.length && recent.rows.every((r) => typeof r.url === 'string'), 'puestas por coordinadores')
    }
  })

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
