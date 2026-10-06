import { personName, sortRows } from './reportSort.js'

// Consolidado: una sola tabla de totales agrupada como se necesite — hasta 3
// niveles (ej. Líder → Puesto → Mesa, Zona → Puesto → Mesa, Localidad →
// Coordinador → Líder), con subtotal por grupo y TOTAL. Reemplaza los ~30
// "consolidado por X" de Elector, que en el fondo son esta misma tabla con otra
// agrupación.

export const LEVELS = {
  grupo: 'Grupo',
  coordinador: 'Coordinador',
  lider: 'Líder',
  departamento: 'Departamento',
  municipio: 'Municipio',
  zona: 'Zona',
  localidad: 'Localidad',
  puesto: 'Puesto',
  mesa: 'Mesa',
}

// Niveles que salen del censo: quien no está en el censo no tiene dónde votar y
// cae en una sola fila al final.
const VOTING_LEVELS = new Set(['departamento', 'municipio', 'zona', 'localidad', 'puesto', 'mesa'])
export const NO_CENSUS_LABEL = '(Sin censo: no encontrados o sin cruzar)'
const NO_CENSUS_KEY = '~sin-censo'

// Atajos con las agrupaciones que más se usan (las de Elector)
export const PRESETS = [
  { label: 'Coordinador → Líder', levels: ['coordinador', 'lider'] },
  { label: 'Coordinador → Puesto → Mesa', levels: ['coordinador', 'puesto', 'mesa'] },
  { label: 'Líder → Puesto → Mesa', levels: ['lider', 'puesto', 'mesa'] },
  { label: 'Zona → Puesto → Mesa', levels: ['zona', 'puesto', 'mesa'] },
  { label: 'Localidad → Coordinador → Líder', levels: ['localidad', 'coordinador', 'lider'] },
  { label: 'Municipio → Coordinador', levels: ['municipio', 'coordinador'] },
  { label: 'Puesto → Grupo', levels: ['puesto', 'grupo'] },
]

// Orden de las filas en cada nivel
export const NODE_FIELDS = [
  { id: 'nombre', label: 'Nombre', type: 'text', get: (n) => n.sortLabel ?? n.label },
  { id: 'cantidad', label: 'Cantidad', type: 'number', get: (n) => n.count, dir: 'desc' },
]

// "agrupar=coordinador,lider" ↔ ['coordinador', 'lider']: sin repetidos, solo
// niveles que existen, de 1 a 3.
export function parseLevels(value) {
  const levels = String(value ?? '')
    .split(',')
    .filter((l, i, all) => LEVELS[l] && all.indexOf(l) === i)
    .slice(0, 3)
  return levels.length > 0 ? levels : null
}

// La llave y el nombre de un afiliado en un nivel. `above`: los niveles de más
// arriba — si el municipio (o el puesto) ya está arriba, no se repite en el nombre.
function levelOf(level, a, above, groupNames) {
  const coord = a.leader?.coordinator
  const mun = a.votingMunicipality ?? ''
  const dept = a.votingDepartment ?? ''
  // Si arriba ya hay municipio (o zona, localidad o puesto, que son de un municipio), no se repite
  const munKnown = ['municipio', 'zona', 'localidad', 'puesto'].some((l) => above.has(l))
  const inMun = (text) => (munKnown || !mun ? text : `${text} · ${mun}`)
  switch (level) {
    case 'grupo': {
      const code = coord?.groupCode ?? ''
      return { key: code || '~sin-grupo', label: code ? (groupNames[code] ?? code) : 'Sin grupo' }
    }
    case 'coordinador':
      return { key: a.leader?.coordinatorCedula || '~sin-coordinador', label: personName(coord?.person) || 'Sin coordinador' }
    case 'lider':
      return { key: a.leaderCedula || '~sin-lider', label: personName(a.leader?.person) || 'Sin líder' }
    case 'departamento':
      return { key: dept, label: dept || 'SIN DEPARTAMENTO' }
    case 'municipio':
      return { key: `${dept}|${mun}`, label: mun || 'SIN MUNICIPIO' }
    case 'zona':
      return {
        key: `${dept}|${mun}|${a.votingZone ?? ''}`,
        label: inMun(`Zona ${a.votingZone || '—'}`),
        sortLabel: `${mun} ${a.votingZone ?? ''}`,
      }
    case 'localidad':
      return { key: `${dept}|${mun}|${a.votingLocality ?? ''}`, label: inMun(a.votingLocality || 'SIN LOCALIDAD') }
    case 'puesto':
      return {
        key: `${dept}|${mun}|${a.votingZone ?? ''}|${a.votingPlace ?? ''}`,
        label: inMun(a.votingPlace || 'SIN PUESTO'),
        address: a.votingAddress ?? '',
      }
    case 'mesa': {
      const table = a.votingTable || '—'
      const key = `${dept}|${mun}|${a.votingZone ?? ''}|${a.votingPlace ?? ''}|${table}`
      if (above.has('puesto')) return { key, label: `Mesa ${table}`, sortLabel: table }
      return { key, label: `${inMun(a.votingPlace || 'SIN PUESTO')} · Mesa ${table}` }
    }
    default:
      return { key: '', label: '' }
  }
}

const emptyCounts = () => ({ total: 0, found: 0, notFound: 0 })

// El árbol: { children: [{ key, label, counts, children, noCensus, address? }], counts }
// crossFilter: 'all' | 'found' | 'not_found' (no encontrados y sin cruzar)
// sortSpec: 'nombre' | 'cantidad-desc' | ... (ver reportSort.js); "Sin censo" siempre al final.
export function buildConsolidated(affiliates, { levels, crossFilter = 'all', sortSpec = 'nombre', groupNames = {} }) {
  const root = { children: new Map(), counts: emptyCounts() }
  const included = affiliates.filter((a) => crossFilter === 'all' || (crossFilter === 'found') === (a.crossStatus === 'found'))

  for (const a of included) {
    const found = a.crossStatus === 'found'
    let node = root
    const above = new Set()
    const path = [root]
    for (const level of levels) {
      const info =
        VOTING_LEVELS.has(level) && !found
          ? { key: NO_CENSUS_KEY, label: NO_CENSUS_LABEL, noCensus: true }
          : levelOf(level, a, above, groupNames)
      above.add(level)
      if (!node.children.has(info.key)) node.children.set(info.key, { ...info, children: new Map(), counts: emptyCounts() })
      node = node.children.get(info.key)
      path.push(node)
      // Quien no está en el censo no se abre más por niveles de votación
      if (info.noCensus) break
    }
    for (const n of path) {
      n.counts.total++
      if (found) n.counts.found++
      else n.counts.notFound++
    }
  }

  const countOf = (n) => (crossFilter === 'found' ? n.counts.found : crossFilter === 'not_found' ? n.counts.notFound : n.counts.total)
  function finish(node) {
    const children = Array.from(node.children.values()).map((c) => ({ ...c, count: countOf(c) }))
    const regular = sortRows(
      children.filter((c) => !c.noCensus),
      [sortSpec],
      NODE_FIELDS,
      (c) => c.key,
    )
    const last = children.filter((c) => c.noCensus)
    return { ...node, count: countOf(node), children: [...regular, ...last].map(finish) }
  }
  return finish(root)
}

// Columnas de cifras según lo que se cuenta
export function countColumns(crossFilter) {
  if (crossFilter === 'all')
    return [
      ['Afiliados', 'total'],
      ['En censo', 'found'],
      ['No en censo', 'notFound'],
    ]
  return [[crossFilter === 'found' ? 'En censo' : 'No en censo', crossFilter === 'found' ? 'found' : 'notFound']]
}

// Del árbol a filas de tabla (Excel, PDF y pantalla).
//   repeat: repetir el nombre de los niveles de arriba en cada fila (Excel, para
//           poder filtrar); en el PDF y en pantalla solo va en la primera fila del grupo.
//   address: columna "Dirección del puesto" (si hay nivel Puesto).
//   subtotals: fila "Subtotal" al cerrar cada grupo (si tiene más de una fila).
// Cada fila trae _kind ('leaf' | 'subtotal' | 'total') y _depth para pintarla.
export function flattenConsolidated(
  tree,
  { levels, crossFilter = 'all', repeat = true, address = false, subtotals = true, totalLabel = 'TOTAL' },
) {
  const cols = countColumns(crossFilter)
  const withAddress = address && levels.includes('puesto')
  const blank = () => ({
    '#': '',
    ...Object.fromEntries(levels.map((l) => [LEVELS[l], ''])),
    ...(withAddress ? { 'Dirección del puesto': '' } : {}),
  })
  const counts = (node) => Object.fromEntries(cols.map(([label, key]) => [label, node.counts[key]]))
  const rows = []
  let n = 0

  function walk(node, depth, parents) {
    for (const child of node.children) {
      const row = blank()
      parents.forEach((p, i) => (row[LEVELS[levels[i]]] = p.label))
      row[LEVELS[levels[depth]]] = child.label
      // Hoja: el último nivel, o "Sin censo" (que no se abre más)
      if (depth === levels.length - 1 || child.children.length === 0) {
        if (withAddress) row['Dirección del puesto'] = puestoAddress([...parents, child], levels)
        rows.push({ ...row, '#': ++n, ...counts(child), _kind: 'leaf', _depth: depth })
      } else {
        walk(child, depth + 1, [...parents, child])
        // Con una sola fila adentro el subtotal repetiría lo mismo: no se pone
        if (subtotals && child.children.length > 1) {
          row[LEVELS[levels[depth + 1]]] = 'Subtotal'
          rows.push({ ...row, ...counts(child), _kind: 'subtotal', _depth: depth })
        }
      }
    }
  }
  walk(tree, 0, [])
  if (rows.length > 0) rows.push({ ...blank(), [LEVELS[levels[0]]]: totalLabel, ...counts(tree), _kind: 'total', _depth: 0 })
  if (repeat) return rows

  // Sin repetir: el nombre de un grupo solo en su primera fila (más fácil de
  // leer impreso). Los subtotales sí lo llevan, para saber de quién son.
  return rows.map((row, k) => {
    if (row._kind !== 'leaf' || k === 0) return row
    const prev = rows[k - 1]
    const shown = { ...row }
    for (let i = 0; i < levels.length - 1; i++) {
      const same = levels.slice(0, i + 1).every((l) => prev[LEVELS[l]] === row[LEVELS[l]])
      if (same) shown[LEVELS[levels[i]]] = ''
    }
    return shown
  })
}

function puestoAddress(path, levels) {
  const i = levels.indexOf('puesto')
  return i >= 0 && path[i] ? (path[i].address ?? '') : ''
}

// Para el Excel/PDF: sin las marcas internas (_kind, _depth)
export function plainRows(rows) {
  return rows.map(({ _kind, _depth, ...row }) => row) // eslint-disable-line no-unused-vars
}
