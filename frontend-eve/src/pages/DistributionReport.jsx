import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import { buildDistribution } from '../utils/distribution.js'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { sortRows } from '../utils/reportSort.js'
import { countSortFields, orderLine } from '../utils/reportSortFields.js'
import { matchesWords } from '../utils/search.js'

const PLURALS = { place: 'puestos', municipality: 'municipios', zone: 'zonas', locality: 'localidades' }

const GROUP_LABELS = {
  place: 'Puesto de Votación',
  municipality: 'Municipio',
  zone: 'Zona',
  locality: 'Localidad',
}

// Orden: por cantidad (los más grandes primero), por nombre, o por municipio
const FIELDS_BY_GROUP = Object.fromEntries(
  Object.entries(GROUP_LABELS).map(([id, label]) => [id, countSortFields(label, { municipality: id !== 'municipality' })]),
)
const LEVELS_BY_GROUP = Object.fromEntries(
  Object.entries(FIELDS_BY_GROUP).map(([id, fields]) => [id, { orden: { fields, initial: 'cantidad-desc' }, orden2: { fields, initial: '' } }]),
)

function DistributionReport() {
  const [allAffiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])
  const [search, setSearch] = useState('')
  const [groupBy, setGroupBy] = useState('place') // 'place' | 'municipality' | 'zone' | 'locality'

  useEffect(() => {
    getReportAffiliates(api, { set: 'conteos' }).then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  const affiliates = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])
  const foundCount = useMemo(() => affiliates.filter((a) => a.crossStatus === 'found').length, [affiliates])
  const distribution = useMemo(() => buildDistribution(affiliates, groupBy), [affiliates, groupBy])
  const fields = FIELDS_BY_GROUP[groupBy]
  const sort = useReportSort('distribution', LEVELS_BY_GROUP[groupBy])
  const specs = [sort.values.orden, sort.values.orden2]

  const filtered = sortRows(
    distribution.filter((d) => matchesWords(search, d.name)),
    specs,
    fields,
  )
  const filteredTotal = filtered.reduce((sum, d) => sum + d.count, 0)

  function buildRows() {
    const rows = filtered.map((d, index) => ({
      '#': index + 1,
      [GROUP_LABELS[groupBy]]: d.name,
      // Municipio se muestra como columna extra de contexto en los que no son "por Municipio"
      ...(groupBy !== 'municipality' ? { Municipio: d.municipality } : {}),
      Departamento: d.department,
      'Cantidad de Afiliados': d.count,
    }))
    if (rows.length > 0) {
      rows.push({
        '#': '',
        [GROUP_LABELS[groupBy]]: `TOTAL: ${rows.length} ${PLURALS[groupBy]}`,
        ...(groupBy !== 'municipality' ? { Municipio: '' } : {}),
        Departamento: '',
        'Cantidad de Afiliados': filteredTotal,
      })
    }
    return rows
  }

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(buildRows(), 'Distribución', `distribucion_${groupBy}_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Distribución de Afiliados — ${groupLabel(groups, groupCode)}`, buildRows(), `distribucion_${groupBy}_${todayStamp()}.pdf`, {
      subtitle: [
        `Por ${GROUP_LABELS[groupBy].toLowerCase()} · cuenta solo a los encontrados en el censo (${foundCount.toLocaleString('es-CO')} de ${affiliates.length.toLocaleString('es-CO')} afiliados)`,
        search.trim() && `Búsqueda: "${search.trim()}"`,
        orderLine([{ specs, fields }]),
      ].filter(Boolean),
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const maxCount = Math.max(1, ...filtered.map((d) => d.count))

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <p className="text-sm text-gray-600">
            {foundCount} de {affiliates.length} afiliados con cruce exitoso, agrupados en {distribution.length}{' '}
            {groupBy === 'place' ? 'puestos' : groupBy === 'municipality' ? 'municipios' : groupBy === 'zone' ? 'zonas' : 'localidades'}
          </p>
          <div className="flex gap-1 bg-gray-100 rounded-lg p-1 flex-wrap">
            <button
              onClick={() => setGroupBy('place')}
              className={`text-xs px-3 py-1 rounded ${groupBy === 'place' ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}
            >
              Por Puesto
            </button>
            <button
              onClick={() => setGroupBy('municipality')}
              className={`text-xs px-3 py-1 rounded ${groupBy === 'municipality' ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}
            >
              Por Municipio
            </button>
            <button
              onClick={() => setGroupBy('zone')}
              className={`text-xs px-3 py-1 rounded ${groupBy === 'zone' ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}
            >
              Por Zona
            </button>
            <button
              onClick={() => setGroupBy('locality')}
              className={`text-xs px-3 py-1 rounded ${groupBy === 'locality' ? 'bg-white shadow-sm font-medium' : 'text-gray-500'}`}
            >
              Por Localidad
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          <GroupSelect value={groupCode} onChange={setGroupCode} onGroupsLoaded={setGroups} />
          <input
            type="text"
            placeholder={`Buscar ${GROUP_LABELS[groupBy].toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
        </div>

        <SortControls
          className="mb-3"
          sort={sort}
          rows={[
            { level: 'orden', label: 'Ordenar por', fields },
            { level: 'orden2', label: 'luego por', fields, optional: true },
          ]}
        />

        <div className="flex gap-2 mb-4">
          <button
            onClick={handleDownloadExcel}
            disabled={filtered.length === 0}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            Ver Excel
          </button>
          <button
            onClick={handleDownloadPdf}
            disabled={filtered.length === 0}
            className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
          >
            Ver PDF
          </button>
        </div>

        <div className="space-y-2 max-h-96 overflow-y-auto">
          {filtered.map((d) => (
            <div key={d.key} className="text-sm">
              <div className="flex justify-between mb-1">
                <span className="text-gray-700 truncate pr-2">
                  {d.name}
                  {groupBy !== 'municipality' && d.municipality && <span className="text-gray-400"> — {d.municipality}</span>}
                </span>
                <span className="text-gray-500 font-medium flex-shrink-0">{d.count}</span>
              </div>
              <div className="w-full bg-gray-100 rounded-full h-2">
                <div
                  className="bg-purple-500 h-2 rounded-full"
                  style={{ width: `${(d.count / maxCount) * 100}%` }}
                ></div>
              </div>
            </div>
          ))}
        </div>

        {filtered.length > 0 && (
          <div className="mt-3 pt-3 border-t border-gray-200 flex justify-between text-sm font-medium text-gray-800">
            <span>
              TOTAL · {filtered.length} {PLURALS[groupBy]}
            </span>
            <span>{filteredTotal.toLocaleString('es-CO')}</span>
          </div>
        )}

        {filtered.length === 0 && (
          <p className="text-center text-gray-400 py-8">
            No hay datos — cruza el censo primero en "Censo Electoral"
          </p>
        )}
      </div>
    </div>
  )
}

export default DistributionReport