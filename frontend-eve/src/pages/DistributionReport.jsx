import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import { buildDistribution } from '../utils/distribution.js'

const GROUP_LABELS = {
  place: 'Puesto de Votación',
  municipality: 'Municipio',
  zone: 'Zona',
  locality: 'Localidad',
}

function DistributionReport() {
  const [allAffiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])
  const [search, setSearch] = useState('')
  const [groupBy, setGroupBy] = useState('place') // 'place' | 'municipality' | 'zone' | 'locality'

  useEffect(() => {
    getReportAffiliates(api).then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  const affiliates = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])
  const foundCount = useMemo(() => affiliates.filter((a) => a.crossStatus === 'found').length, [affiliates])
  const distribution = useMemo(() => buildDistribution(affiliates, groupBy), [affiliates, groupBy])

  const filtered = distribution.filter(
    (d) => search === '' || d.name.toLowerCase().includes(search.toLowerCase()),
  )

  function buildRows() {
    return filtered.map((d, index) => ({
      '#': index + 1,
      [GROUP_LABELS[groupBy]]: d.name,
      // Municipio se muestra como columna extra de contexto en los que no son "por Municipio"
      ...(groupBy !== 'municipality' ? { Municipio: d.municipality } : {}),
      Departamento: d.department,
      'Cantidad de Afiliados': d.count,
    }))
  }

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(buildRows(), 'Distribución', `distribucion_${groupBy}_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Distribución de Afiliados — ${groupLabel(groups, groupCode)}`, buildRows(), `distribucion_${groupBy}_${todayStamp()}.pdf`)
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const maxCount = filtered.length > 0 ? filtered[0].count : 1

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

        <div className="flex gap-2 mb-4">
          <button
            onClick={handleDownloadExcel}
            disabled={filtered.length === 0}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            Descargar Excel
          </button>
          <button
            onClick={handleDownloadPdf}
            disabled={filtered.length === 0}
            className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
          >
            Descargar PDF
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