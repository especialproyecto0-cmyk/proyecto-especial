import { personFields, personName } from './reportSort.js'

// Totales de la Campaña: las mismas cifras de toda la operación (ingresados,
// en censo, Atlántico, Barranquilla, cruces) — para la campaña completa o con
// un renglón por coordinador o por líder. Las reglas viven aquí una sola vez,
// para que la suma de los renglones cuadre con la cifra de la campaña.

// "Atlántico" == "ATLANTICO" == "Atlantico", sin depender de tildes
export function normalizeText(value) {
  return (value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()
}
export const isAtlantico = (dept) => normalizeText(dept).includes('ATLANTICO')
export const isBarranquilla = (muni) => normalizeText(muni).includes('BARRANQUILLA')

const EMPTY = { total: 0, found: 0, notFound: 0, notCrossed: 0, inAtlantico: 0, outsideAtlantico: 0, inBarranquilla: 0 }

// Suma un afiliado a unas cifras (las cambia en el sitio)
export function addAffiliate(counts, a) {
  counts.total++
  if (a.crossStatus === 'found') {
    counts.found++
    if (isAtlantico(a.votingDepartment)) {
      counts.inAtlantico++
      if (isBarranquilla(a.votingMunicipality)) counts.inBarranquilla++
    } else counts.outsideAtlantico++
  } else if (a.crossStatus === 'not_found') counts.notFound++
  else counts.notCrossed++
  return counts
}

export function countAffiliates(affiliates) {
  return affiliates.reduce(addAffiliate, { ...EMPTY })
}

// Un renglón por coordinador (kind 'coordinators') o por líder ('leaders'),
// TODOS — también los que aún no tienen gente, con ceros —, más uno "Sin
// coordinador"/"Sin líder" si algún afiliado quedó suelto, para que el TOTAL
// sea el de la campaña. Un cruce cuenta para cada lado que toca (quien se
// quedó con la cédula y quien la perdió); por eso en el TOTAL los cruces se
// cuentan una sola vez y no son la suma de la columna.
// Todo llega ya recortado por grupo.
export function totalsBy(kind, { coordinators = [], leaders = [], affiliates = [], conflicts = [] }) {
  const byLeaders = kind === 'leaders'
  const coordinatorName = new Map(coordinators.map((c) => [c.personCedula, personName(c.person)]))
  const rows = new Map()
  const entities = byLeaders ? leaders : coordinators
  for (const e of entities) {
    rows.set(e.personCedula, {
      cedula: e.personCedula,
      person: e.person,
      coordCedula: byLeaders ? e.coordinatorCedula : null,
      coordName: byLeaders ? personName(e.coordinator?.person) || coordinatorName.get(e.coordinatorCedula) || '' : '',
      ...EMPTY,
      claims: 0,
    })
  }
  const orphanKey = '__sin__'
  for (const a of affiliates) {
    const key = byLeaders ? a.leaderCedula : (a.leader?.coordinatorCedula ?? null)
    let row = rows.get(key)
    if (!row) {
      if (!rows.has(orphanKey)) {
        rows.set(orphanKey, {
          cedula: '',
          person: { firstName: byLeaders ? 'Sin líder' : 'Sin coordinador', lastName: '' },
          orphan: true,
          coordName: '',
          ...EMPTY,
          claims: 0,
        })
      }
      row = rows.get(orphanKey)
    }
    addAffiliate(row, a)
  }
  for (const c of conflicts) {
    const sides = byLeaders ? [c.winner?.cedula, c.loser?.cedula] : [c.winner?.coordinatorCedula, c.loser?.coordinatorCedula]
    for (const key of new Set(sides.filter(Boolean))) {
      const row = rows.get(key)
      if (row) row.claims++
    }
  }
  const list = [...rows.values()]
  const totals = { ...countAffiliates(affiliates), claims: conflicts.length, count: list.filter((r) => !r.orphan).length }
  return { rows: list, totals }
}

export const pctOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0)

export function breakdownSortFields(kind) {
  return [
    ...personFields(
      (r) => r.person,
      (r) => r.cedula,
    ),
    ...(kind === 'leaders' ? [{ id: 'coordinador', label: 'Coordinador', type: 'text', get: (r) => r.coordName }] : []),
    { id: 'ingresados', label: 'Ingresados', type: 'number', get: (r) => r.total, dir: 'desc' },
    { id: 'encenso', label: 'En censo', type: 'number', get: (r) => r.found, dir: 'desc' },
    { id: 'pctcenso', label: '% en censo', type: 'number', get: (r) => (r.total > 0 ? r.found / r.total : null), dir: 'desc' },
    { id: 'noencontrados', label: 'No encontrados', type: 'number', get: (r) => r.notFound, dir: 'desc' },
    { id: 'fuera', label: 'Fuera del Atlántico', type: 'number', get: (r) => r.outsideAtlantico, dir: 'desc' },
    { id: 'barranquilla', label: 'En Barranquilla', type: 'number', get: (r) => r.inBarranquilla, dir: 'desc' },
    { id: 'cruces', label: 'Cruces', type: 'number', get: (r) => r.claims, dir: 'desc' },
  ]
}

// Las filas del PDF y del Excel, con el TOTAL al final
export function breakdownRows(rows, totals, { kind, byLastName = false }) {
  const who = kind === 'leaders' ? 'Líder' : 'Coordinador'
  const line = (r) => ({
    [who]: r.orphan ? personName(r.person) : personName(r.person, byLastName),
    Cédula: r.cedula,
    ...(kind === 'leaders' ? { Coordinador: r.coordName } : {}),
    Ingresados: r.total,
    'En censo': r.found,
    '% en censo': `${pctOf(r.found, r.total)}%`,
    'No encontrados': r.notFound,
    'Sin cruzar': r.notCrossed,
    'En Atlántico': r.inAtlantico,
    'Fuera del Atlántico': r.outsideAtlantico,
    'En Barranquilla': r.inBarranquilla,
    Cruces: r.claims,
  })
  const out = rows.map((r, i) => ({ '#': i + 1, ...line(r) }))
  if (out.length > 0) {
    const plural = kind === 'leaders' ? (totals.count === 1 ? 'líder' : 'líderes') : totals.count === 1 ? 'coordinador' : 'coordinadores'
    out.push({
      '#': '',
      ...line({ ...totals, person: null, cedula: '', coordName: '' }),
      [who]: `TOTAL: ${totals.count.toLocaleString('es-CO')} ${plural}`,
    })
  }
  return out
}
