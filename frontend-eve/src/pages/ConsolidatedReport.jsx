import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import SortControls from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import useShowMore from '../hooks/useShowMore.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import { parseHash } from '../utils/hashRoute.js'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import { personName, sortRows } from '../utils/reportSort.js'
import { orderLine } from '../utils/reportSortFields.js'
import {
  LEVELS,
  PRESETS,
  NODE_FIELDS,
  buildConsolidated,
  countColumns,
  flattenConsolidated,
  parseLevels,
  plainRows,
} from '../utils/consolidated.js'

// Consolidado: totales agrupados como se necesiten, hasta 3 niveles, con
// subtotales (ver utils/consolidated.js). La agrupación va en la URL
// (?agrupar=lider,puesto,mesa) y se recuerda en este navegador.

const DEFAULT_LEVELS = ['coordinador', 'lider']
const STORAGE_KEY = 'report_consolidated_levels'
const CROSS_FILTERS = {
  all: 'Todos los afiliados',
  found: 'Solo los que coinciden en el censo',
  not_found: 'Solo los que no coinciden',
}
const SORT_LEVELS = { orden: { fields: NODE_FIELDS, initial: 'nombre' } }
const PLURALS = {
  grupo: 'grupos',
  coordinador: 'coordinadores',
  lider: 'líderes',
  departamento: 'departamentos',
  municipio: 'municipios',
  zona: 'zonas',
  localidad: 'localidades',
  puesto: 'puestos',
  mesa: 'mesas',
}

function loadStoredLevels() {
  try {
    return parseLevels(localStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

function useLevels() {
  const route = useHashRoute()
  const [stored, setStored] = useState(loadStoredLevels)
  const levels = parseLevels(route.query.agrupar) ?? stored ?? DEFAULT_LEVELS

  // La agrupación que se ve va en la URL, para que el link copiado y los formatos guardados abran la misma
  const fromUrl = route.query.agrupar
  const shown = levels.join(',')
  useEffect(() => {
    if (fromUrl === undefined) {
      const current = parseHash(window.location.hash)
      navigate({ path: current.path, query: { ...current.query, agrupar: shown } }, { replace: true })
    }
  }, [fromUrl, shown])

  function setLevels(next) {
    const clean = parseLevels(next.join(',')) ?? DEFAULT_LEVELS
    setStored(clean)
    try {
      localStorage.setItem(STORAGE_KEY, clean.join(','))
    } catch {
      // sin almacenamiento: igual queda en la URL
    }
    const current = parseHash(window.location.hash)
    navigate({ path: current.path, query: { ...current.query, agrupar: clean.join(',') } }, { replace: true })
  }
  return [levels, setLevels]
}

function ConsolidatedReport() {
  const [allAffiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [groups, setGroups] = useState([])
  const [groupCode, setGroupCode] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [department, setDepartment] = useState('')
  const [municipality, setMunicipality] = useState('')
  const [crossFilter, setCrossFilter] = useState('all')
  const [subtotals, setSubtotals] = useState(true)
  const [showAddress, setShowAddress] = useState(false)
  const [format, setFormat] = useState('combined')
  const [levels, setLevels] = useLevels()
  const sort = useReportSort('consolidated', SORT_LEVELS)

  useEffect(() => {
    getReportAffiliates(api, { set: 'conteos' }).then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  const groupNames = useMemo(() => Object.fromEntries(groups.map((g) => [g.code, g.name])), [groups])
  const scoped = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])

  // Opciones de los filtros, de lo que hay en los datos
  const coordinatorOptions = useMemo(() => {
    const map = new Map()
    scoped.forEach((a) => {
      const c = a.leader?.coordinator
      if (c && !map.has(a.leader.coordinatorCedula))
        map.set(a.leader.coordinatorCedula, { cedula: a.leader.coordinatorCedula, person: c.person })
    })
    return sortRows([...map.values()], ['nombre'], NAME_FIELDS)
  }, [scoped])
  const departmentOptions = useMemo(
    () => [...new Set(scoped.map((a) => a.votingDepartment).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [scoped],
  )
  const municipalityOptions = useMemo(
    () =>
      [
        ...new Set(
          scoped
            .filter((a) => !department || a.votingDepartment === department)
            .map((a) => a.votingMunicipality)
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, 'es')),
    [scoped, department],
  )

  const affiliates = useMemo(
    () =>
      scoped.filter(
        (a) =>
          (!coordinatorFilter || a.leader?.coordinatorCedula === coordinatorFilter) &&
          (!department || a.votingDepartment === department) &&
          (!municipality || a.votingMunicipality === municipality),
      ),
    [scoped, coordinatorFilter, department, municipality],
  )

  const tree = useMemo(
    () => buildConsolidated(affiliates, { levels, crossFilter, sortSpec: sort.values.orden, groupNames }),
    [affiliates, levels, crossFilter, sort.values.orden, groupNames],
  )
  const options = { levels, crossFilter, subtotals, address: showAddress }
  const screenRows = useMemo(
    () => flattenConsolidated(tree, { ...options, repeat: false }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- options se arma de estos mismos valores
    [tree, levels, crossFilter, subtotals, showAddress],
  )
  const { visible, remaining, showMore } = useShowMore(
    screenRows,
    `${levels.join()}|${crossFilter}|${subtotals}|${groupCode}|${coordinatorFilter}|${department}|${municipality}|${sort.values.orden}`,
    100,
  )

  const levelsText = levels.map((l) => LEVELS[l]).join(' → ')
  const groupCount = tree.children.filter((c) => !c.noCensus).length // "Sin censo" no es un grupo más
  const cols = countColumns(crossFilter)
  const columns = screenRows.length > 0 ? Object.keys(screenRows[0]).filter((k) => !k.startsWith('_')) : []
  const separateAllowed = levels.length > 1
  const separate = format === 'separate' && separateAllowed

  function setLevelAt(index, value) {
    const next = [...levels]
    if (value) next[index] = value
    else next.splice(index)
    setLevels(next.filter(Boolean))
  }

  function filterLine() {
    return [
      groupCode && `Grupo: ${groupLabel(groups, groupCode)}`,
      coordinatorFilter && `Coordinador: ${personName(coordinatorOptions.find((c) => c.cedula === coordinatorFilter)?.person)}`,
      department && `Departamento: ${department}`,
      municipality && `Municipio: ${municipality}`,
      CROSS_FILTERS[crossFilter],
    ]
      .filter(Boolean)
      .join(' · ')
  }

  // Una hoja/página por cada grupo del primer nivel, con los niveles de abajo
  function buildSections(repeat) {
    const rest = levels.slice(1)
    return tree.children.map((child) => {
      const sub = { ...tree, children: child.children, counts: child.counts }
      const rows = child.children.length > 0 ? plainRows(flattenConsolidated(sub, { ...options, levels: rest, repeat })) : []
      return {
        sheetName: child.label,
        sectionTitle: `${LEVELS[levels[0]]}: ${child.label} — ${child.count.toLocaleString('es-CO')} ${crossFilter === 'all' ? 'afiliados' : crossFilter === 'found' ? 'en censo' : 'sin censo'}`,
        rows,
        emptyText: 'Sin desglose (no aparecen en el censo)',
      }
    })
  }

  const fileBase = `consolidado_${levels.join('_')}`

  async function handleExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (separate) exportGroupedToExcel(buildSections(true), `${fileBase}_${todayStamp()}.xlsx`)
    else
      exportToExcel(plainRows(flattenConsolidated(tree, { ...options, repeat: true })), 'Consolidado', `${fileBase}_${todayStamp()}.xlsx`)
  }

  async function handlePdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    // La letra del PDF no trae la flecha "→"
    const title = `Consolidado — ${levels.map((l) => LEVELS[l]).join(' » ')}`
    const subtitle = [filterLine(), orderLine([{ specs: [sort.values.orden], fields: NODE_FIELDS }])]
    if (separate) exportGroupedToPdf(title, buildSections(false), `${fileBase}_${todayStamp()}.pdf`, { subtitle })
    else
      exportToPdf(title, plainRows(flattenConsolidated(tree, { ...options, repeat: false })), `${fileBase}_${todayStamp()}.pdf`, {
        subtitle,
      })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const select = 'border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="font-medium text-gray-800 mb-1">Consolidado</p>
        <p className="text-xs text-gray-500 mb-3">
          Totales agrupados como los necesites — por coordinador, líder, zona, localidad, puesto o mesa, hasta en 3 niveles, con subtotales.
          Es la misma tabla de los consolidados de Elector, en una sola pantalla.
        </p>

        {/* Agrupar por */}
        <div className="border border-purple-100 bg-purple-50/40 rounded-lg p-3 mb-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Agrupar por</p>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2">
                {i > 0 && <span className="text-gray-400">→</span>}
                <select
                  value={levels[i] ?? ''}
                  onChange={(e) => setLevelAt(i, e.target.value)}
                  disabled={i > levels.length}
                  aria-label={`Nivel ${i + 1}`}
                  className={`${select} disabled:opacity-40`}
                >
                  {i > 0 && <option value="">—</option>}
                  {Object.entries(LEVELS)
                    .filter(([id]) => id === levels[i] || !levels.slice(0, i).includes(id))
                    .map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                </select>
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            <span className="text-xs text-gray-500 self-center shrink-0 mr-1">Atajos:</span>
            {PRESETS.map((p) => {
              const active = p.levels.join() === levels.join()
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLevels(p.levels)}
                  className={`shrink-0 text-xs px-3 py-1.5 rounded-full border ${
                    active ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-700 border-gray-300 hover:border-purple-300'
                  }`}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <GroupSelect
            label="Grupo"
            value={groupCode}
            onChange={(code) => {
              setGroupCode(code)
              setCoordinatorFilter('')
            }}
            onGroupsLoaded={setGroups}
            className="!py-1.5 !px-2"
          />
          <div className="min-w-0">
            <label className="block text-xs text-gray-500 mb-1">Coordinador</label>
            <select
              value={coordinatorFilter}
              onChange={(e) => setCoordinatorFilter(e.target.value)}
              aria-label="Coordinador"
              className={`${select} max-w-full sm:w-56`}
            >
              <option value="">Todos</option>
              {coordinatorOptions.map((c) => (
                <option key={c.cedula} value={c.cedula}>
                  {personName(c.person)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Departamento (votación)</label>
            <select
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value)
                setMunicipality('')
              }}
              aria-label="Departamento (votación)"
              className={select}
            >
              <option value="">Todos</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Municipio (votación)</label>
            <select
              value={municipality}
              onChange={(e) => setMunicipality(e.target.value)}
              aria-label="Municipio (votación)"
              className={select}
            >
              <option value="">Todos</option>
              {municipalityOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Qué contar</label>
            <select value={crossFilter} onChange={(e) => setCrossFilter(e.target.value)} aria-label="Qué contar" className={select}>
              {Object.entries(CROSS_FILTERS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {(department || municipality) && crossFilter !== 'found' && (
          <p className="text-xs text-amber-700 mb-3">
            Con departamento o municipio elegido solo salen los que están en el censo — los demás no tienen lugar de votación.
          </p>
        )}

        <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3 text-sm">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={subtotals} onChange={(e) => setSubtotals(e.target.checked)} className="accent-purple-600" />
            <span className="text-gray-700">Subtotales por grupo</span>
          </label>
          {levels.includes('puesto') && (
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showAddress}
                onChange={(e) => setShowAddress(e.target.checked)}
                className="accent-purple-600"
              />
              <span className="text-gray-700">Dirección del puesto</span>
            </label>
          )}
          {separateAllowed && (
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={format === 'separate'}
                onChange={(e) => setFormat(e.target.checked ? 'separate' : 'combined')}
                className="accent-purple-600"
              />
              <span className="text-gray-700">Cada {LEVELS[levels[0]].toLowerCase()} en hoja aparte</span>
            </label>
          )}
        </div>

        <SortControls sort={sort} rows={[{ level: 'orden', label: 'Cada nivel por', fields: NODE_FIELDS }]} />
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="flex flex-wrap gap-2 justify-between items-center px-4 py-3 border-b border-gray-100">
          <p className="text-sm text-gray-600">
            <span className="font-medium text-gray-800">{levelsText}</span> · {groupCount.toLocaleString('es-CO')}{' '}
            {groupCount === 1 ? LEVELS[levels[0]].toLowerCase() : PLURALS[levels[0]]} ·{' '}
            <span className="font-medium text-gray-800">
              {tree.count.toLocaleString('es-CO')}{' '}
              {crossFilter === 'all' ? 'afiliados' : crossFilter === 'found' ? 'en censo' : 'sin censo'}
            </span>
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleExcel}
              disabled={screenRows.length === 0}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={handlePdf}
              disabled={screenRows.length === 0}
              className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>
        </div>

        {/* En el celular: lista con sangría por nivel (la tabla no cabe) */}
        <MobileRows rows={visible} levels={levels} cols={cols} />

        <div className="overflow-x-auto hidden sm:block">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                {columns.map((c) => (
                  <th
                    key={c}
                    className={`px-3 py-2 font-medium text-gray-600 whitespace-nowrap ${cols.some(([label]) => label === c) ? 'text-right' : ''}`}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, i) => (
                <tr
                  key={i}
                  className={`border-t border-gray-100 ${row._kind === 'subtotal' ? 'bg-gray-50 font-medium' : row._kind === 'total' ? 'bg-purple-50 font-semibold' : ''}`}
                >
                  {columns.map((c) => (
                    <td
                      key={c}
                      className={`px-3 py-1.5 ${cols.some(([label]) => label === c) ? 'text-right tabular-nums text-gray-800' : c === '#' ? 'text-gray-400' : 'text-gray-700'}`}
                    >
                      {typeof row[c] === 'number' && c !== '#' ? row[c].toLocaleString('es-CO') : row[c]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {screenRows.length === 0 && <p className="text-center text-gray-400 py-8">No hay afiliados con ese filtro</p>}
        <div className="px-4 pb-4">
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      </div>
    </div>
  )
}

// Lista para el celular: cada grupo como encabezado y sus filas con sangría; cifras a la derecha
function MobileRows({ rows, levels, cols }) {
  const pad = (depth) => ({ paddingLeft: 12 + depth * 14, paddingRight: 12 })
  function Counts({ row }) {
    const [main, ...rest] = cols
    return (
      <span className="text-right shrink-0">
        <span className="tabular-nums">{row[main[0]].toLocaleString('es-CO')}</span>
        {rest.length > 0 && (
          <span className="block text-[11px] text-gray-500 font-normal">{row['En censo'].toLocaleString('es-CO')} en censo</span>
        )}
      </span>
    )
  }
  return (
    <div className="sm:hidden divide-y divide-gray-100">
      {rows.map((row, i) => {
        const labels = levels.map((l) => row[LEVELS[l]])
        if (row._kind === 'total')
          return (
            <div key={i} className="flex justify-between gap-2 py-2.5 bg-purple-50 font-semibold text-gray-900" style={pad(0)}>
              <span>TOTAL</span>
              <Counts row={row} />
            </div>
          )
        if (row._kind === 'subtotal')
          return (
            <div key={i} className="flex justify-between gap-2 py-2 bg-gray-50 text-sm font-medium text-gray-800" style={pad(row._depth)}>
              <span className="min-w-0">Subtotal · {labels[row._depth]}</span>
              <Counts row={row} />
            </div>
          )
        return (
          <div key={i}>
            {labels.slice(0, row._depth).map((label, d) =>
              label ? (
                <p key={d} className="pt-2.5 pb-0.5 text-sm font-semibold text-gray-900" style={pad(d)}>
                  {label}
                </p>
              ) : null,
            )}
            <div className="flex justify-between gap-2 py-1.5 text-sm text-gray-700" style={pad(row._depth)}>
              <span className="min-w-0">{labels[row._depth]}</span>
              <Counts row={row} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

const NAME_FIELDS = [{ id: 'nombre', label: 'Nombre', type: 'text', get: (c) => [c.person?.firstName, c.person?.lastName] }]

export default ConsolidatedReport
