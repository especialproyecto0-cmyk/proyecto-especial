// Super Admin › Respaldos › «Restaurar personas» (ver pages/PersonRestoreSheet.jsx
// y backend-eve/src/backups/person-restore.ts). Lo que no depende de la pantalla.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const plural = (count, one, many) => `${n(count)} ${count === 1 ? one : many}`

// Las cédulas de lo que se pega o de un archivo: cualquier grupo de números
// (con o sin puntos de miles), sin repetir
export function parseCedulas(text) {
  const found = String(text ?? '').match(/\d[\d.]*\d|\d/g) ?? []
  return [...new Set(found.map((c) => c.replace(/\./g, '')).filter((c) => c.length >= 3 && c.length <= 10))]
}

// Cómo era y cómo está hoy en cada rol
const ROLE = { coordinator: 'Coordinador', leader: 'Líder', affiliate: 'Afiliado' }
const OF = { coordinator: 'del grupo', leader: 'de', affiliate: 'de' }
export function roleText(r) {
  const was = `${ROLE[r.role]} ${OF[r.role]} ${r.backupParent?.name ?? '—'}`
  if (r.state === 'missing') return { was, now: 'Hoy no lo es: vuelve', tone: 'gain' }
  if (r.state === 'moved') return { was, now: `Hoy: ${OF[r.role]} ${r.nowParent?.name ?? '—'}`, tone: 'warn' }
  return { was, now: 'Igual', tone: 'same' }
}

// En la búsqueda: con qué lugar estaba en ese respaldo
const PLACE = { coordinators: 'Coordinador', leaders: 'Líder', affiliates: 'Afiliado', users: 'con cuenta' }
export function foundText(found) {
  if (!found?.found) return 'No está'
  const places = (found.roles ?? []).map((r) => PLACE[r]).filter(Boolean)
  return places.length ? `✓ Está: ${found.name} · ${places.join(', ')}` : `Está ${found.name}, pero ya sin ningún lugar`
}
// La búsqueda para en el primer respaldo donde tenía un lugar
export const usefulFind = (found) => !!found?.found && (found.roles ?? []).length > 0

export const STATUS_TEXT = {
  gone: 'Hoy no está en la campaña: vuelve completa',
  changed: 'Hoy está, con cambios',
  same: 'Hoy está igual que en el respaldo',
  notInBackup: 'No estaba en ese respaldo',
}

// Los datos que vienen marcados: los que cambiaron y en el respaldo sí tenían algo
export function defaultFields(person) {
  return (person?.fields ?? []).filter((f) => f.differs && f.backup !== null && f.backup !== '' && f.backup !== false).map((f) => f.key)
}

export const showValue = (v) => (v === null || v === undefined || v === '' ? '—' : v === true ? 'Sí' : v === false ? 'No' : String(v))

// «Volverían 1 líder y 298 afiliados (299 personas)»
export function totalsText(t, done = false) {
  const parts = []
  if (t.coordinatorsAdded) parts.push(plural(t.coordinatorsAdded, 'coordinador', 'coordinadores'))
  if (t.leadersAdded) parts.push(plural(t.leadersAdded, 'líder', 'líderes'))
  if (t.affiliatesAdded) parts.push(plural(t.affiliatesAdded, 'afiliado', 'afiliados'))
  const lines = []
  if (parts.length) lines.push(`${done ? 'Volvieron' : 'Volverían'} ${parts.join(', ').replace(/, ([^,]*)$/, ' y $1')}`)
  else if (t.personsAdded) lines.push(`${done ? 'Volvieron' : 'Volverían'} ${plural(t.personsAdded, 'persona', 'personas')}`)
  const moved = (t.coordinatorsMoved ?? 0) + (t.leadersMoved ?? 0) + (t.affiliatesMoved ?? 0)
  if (moved)
    lines.push(
      `${plural(moved, done ? 'quedó' : 'quedaría', done ? 'quedaron' : 'quedarían')} otra vez donde estaba${moved === 1 ? '' : 'n'}`,
    )
  if (t.personsUpdated) lines.push(`${plural(t.personsUpdated, 'persona', 'personas')} con sus datos de antes`)
  if (t.accountsAdded) lines.push(`${plural(t.accountsAdded, 'cuenta', 'cuentas')} de vuelta`)
  return lines
}

// El Excel de lo que no se trajo o se dejó como estaba
export function notRestoredRows(skipped = [], kept = []) {
  return [...skipped, ...kept].map((s) => ({ CEDULA: s.cedula, NOMBRE: s.name, MOTIVO: s.reason }))
}
