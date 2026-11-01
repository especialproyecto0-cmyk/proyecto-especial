import { coordinatorAccess, getOk, session } from './api.mjs'

// Datos reales para llenar los parámetros de las rutas (una cédula de líder,
// un código de grupo…), sacados de la misma campaña con consultas. Cada rol
// usa los suyos donde el servidor limita lo que ve (un Líder, sus afiliados;
// un Coordinador, sus líderes), para que un "no" del servidor signifique de
// verdad "este rol no puede", y no "le pedí algo ajeno".

let base = null

export async function baseFixtures() {
  if (base) return base
  const leaders = await getOk('/leaders', 'admin')
  const leader = leaders.find((l) => l.coordinatorCedula) ?? leaders[0]
  const affiliates = leader ? await getOk(`/affiliates/by-leader/${leader.personCedula}`, 'admin') : []
  const groups = await getOk('/groups', 'admin')
  const map = await getOk('/map/voting-places', 'admin')
  base = {
    leader: leader?.personCedula,
    coordinator: leader?.coordinatorCedula,
    affiliate: affiliates[0]?.personCedula,
    group: groups[0]?.code,
    placeKey: map.places?.[0]?.key,
    counts: { leaders: leaders.length, groups: groups.length },
  }
  return base
}

// Lo propio de cada rol de campo
const own = new Map()
export async function ownFixtures(role) {
  if (own.has(role)) return own.get(role)
  const s = await session(role)
  const me = s?.user?.personCedula
  const out = {}
  if (role === 'leader') {
    out.leader = me
    const mine = await getOk(`/affiliates/by-leader/${me}`, 'leader')
    // Uno con foto que todavía se puede cambiar (la aprobada ya no se cambia: ahí el 403 es lo correcto)
    const open = mine.filter((a) => a.photoStatus !== 'approved')
    out.affiliate = (open.find((a) => a.photoPath) ?? open[0] ?? mine[0])?.personCedula
  }
  if (role === 'coordinator') {
    out.coordinator = me
    // Con «Mis Líderes» apagado, sus líderes salen de lo de digitar
    if ((await coordinatorAccess()).showLeaders) {
      const mine = await getOk(`/leaders/by-coordinator/${me}`, 'coordinator')
      out.leader = mine[0]?.personCedula
    } else {
      const mine = await getOk('/coordinator-digit/leaders', 'coordinator')
      out.leader = mine[0]?.cedula
    }
  }
  if (role === 'pedagogo') {
    const mine = await getOk('/pedagogy/my-leaders', 'pedagogo')
    const first = Array.isArray(mine) ? mine[0] : (mine?.leaders?.[0] ?? null)
    out.leader = first?.personCedula ?? first?.cedula
  }
  if (role === 'llamador') {
    // Si tiene asignaciones, solo puede ver a esos afiliados: uno de su propia lista
    const page = await getOk('/calls/affiliates/page?limit=1', 'llamador')
    out.affiliate = page?.rows?.[0]?.personCedula
  }
  if (role === 'pedagogo_afiliados') {
    const rounds = await getOk('/affiliate-pedagogy/my-rounds', 'pedagogo_afiliados')
    const round = Array.isArray(rounds) ? rounds[0] : null
    out.roundId = round?.id ?? round?.roundId
  }
  own.set(role, out)
  return out
}

// Rellena los :parámetros de una ruta con datos que existen
export async function fillPath(path, role) {
  const b = await baseFixtures()
  const o = role ? await ownFixtures(role) : {}
  const value = (name) => {
    switch (name) {
      case 'leaderCedula':
        return o.leader ?? b.leader
      case 'coordinatorCedula':
        return o.coordinator ?? b.coordinator
      case 'code':
        return b.group
      case 'key':
        return b.placeKey
      case 'kind':
        return 'noCensus'
      case 'personCedula':
        return b.affiliate
      case 'id':
        return '1'
      case 'cedula':
        if (/^\/(leaders|pedagogy\/leaders|system\/wipe-leader|coordinator-digit\/(leaders|person-photo))/.test(path)) return o.leader ?? b.leader
        if (/^\/(coordinators|pedagogy\/coordinators|system\/wipe-coordinator)/.test(path)) return o.coordinator ?? b.coordinator
        return o.affiliate ?? b.affiliate
      default:
        return 'QA'
    }
  }
  return path.replace(/:([A-Za-z]+)/g, (_, name) => encodeURIComponent(value(name) ?? 'QA'))
}

// Para los intentos que deben ser rechazados: siempre un registro que no existe
export function inertPath(path) {
  return path.replace(/:([A-Za-z]+)/g, (_, name) => (name === 'id' ? '999999999' : 'QA-NO-EXISTE'))
}
