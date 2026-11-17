// «Eliminados» (punto 49): cómo se muestra cada cuenta eliminada

const yearOf = (date) => date.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 4)

// «3 de oct» (o «3 de oct de 2025» si fue otro año); con long: «3 de octubre»
export function removedDate(iso, { long = false, now = new Date() } = {}) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const opts = { day: 'numeric', month: long ? 'long' : 'short', timeZone: 'America/Bogota' }
  if (yearOf(date) !== yearOf(now)) opts.year = 'numeric'
  return date.toLocaleDateString('es-CO', opts)
}

// «42 visitas · 3 coordinadores» (vacío si no hizo nada ni tenía nada asignado)
export function removedSummary(row) {
  return [...(row?.did ?? []), ...(row?.assigned ?? [])].join(' · ')
}

// Las cuentas que se guardan en «Eliminados»: las de staff (sin cédula real). Las de
// digitadores y ayudantes se ven en Cargas › Digitadores.
const CREDENTIAL_ROLES = ['reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'llamador']
const TEAM_ROLES = ['digitador', 'ayudante']

// Lo que pasa con lo que se elimina, según los roles de las cuentas marcadas
export function deleteNote(roles = []) {
  const staff = roles.filter((r) => CREDENTIAL_ROLES.includes(r)).length
  const team = roles.filter((r) => TEAM_ROLES.includes(r)).length
  const people = roles.length - staff - team
  const one = roles.length === 1
  const notes = []
  if (staff)
    notes.push(
      one
        ? 'Su cuenta queda en «Eliminados»: si vuelve, la recuperas con su mismo usuario, su historial y lo que tenía asignado.'
        : `${staff === roles.length ? 'Las cuentas' : 'Las de staff'} quedan en «Eliminados»: si vuelven, las recuperas con su mismo usuario, su historial y lo que tenían asignado.`,
    )
  if (team)
    notes.push(
      one
        ? 'Su cuenta queda en Cargas › Digitadores › «Eliminados»: si vuelve, la recuperas con su mismo usuario.'
        : 'Las de digitadores y ayudantes quedan en Cargas › Digitadores › «Eliminados».',
    )
  if (people)
    notes.push(
      one
        ? 'Si vuelve, le das credenciales otra vez y sigue con su historial.'
        : `${people === roles.length ? 'Si vuelven, les' : 'A líderes y coordinadores, si vuelven, les'} das credenciales otra vez y siguen con su historial.`,
    )
  return notes
}
