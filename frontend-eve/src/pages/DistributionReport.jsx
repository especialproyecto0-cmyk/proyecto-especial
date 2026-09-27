import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'

const GROUP_LABELS = {
  place: 'Puesto de Votación',
  municipality: 'Municipio',
  zone: 'Zona',
  locality: 'Localidad',
}

function DistributionReport() {
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [groupBy, setGroupBy] = useState('place') // 'place' | 'municipality' | 'zone' | 'locality'

  useEffect(() => {
    api.get('/affiliates').then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  const found = affiliates.filter((a) => a.crossStatus === 'found')

  // Qué campo del afiliado usar como llave de agrupación, según el botón elegido
  function keyFor(affiliate) {
    if (groupBy === 'place') return affiliate.votingPlace
    if (groupBy === 'municipality') return affiliate.votingMunicipality
    if (groupBy === 'zone') return affiliate.votingZone
    if (groupBy === 'locality') return affiliate.votingLocality
  }

  const distribution = useMemo(() => {
    const map = new Map()

    found.forEach((a) => {
      const key = keyFor(a)
      if (!key) return

      if (!map.has(key)) {
        map.set(key, {
          name: groupBy === 'zone' ? `Zona ${key}` : key,
          municipality: a.votingMunicipality,
          department: a.votingDepartment,
          count: 0,
        })
      }
      map.get(key).count++
    })

    return Array.from(map.values()).sort((a, b) => b.count - a.count)
  }, [found, groupBy])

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
    exportToPdf('Distribución de Afiliados', buildRows(), `distribucion_${groupBy}_${todayStamp()}.pdf`)
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const maxCount = filtered.length > 0 ? filtered[0].count : 1

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <p className="text-sm text-gray-600">
            {found.length} de {affiliates.length} afiliados con cruce exitoso, agrupados en {distribution.length}{' '}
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

        <input
          type="text"
          placeholder={`Buscar ${GROUP_LABELS[groupBy].toLowerCase()}...`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />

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
          {filtered.map((d, i) => (
            <div key={i} className="text-sm">
              <div className="flex justify-between mb-1">
                <span className="text-gray-700 truncate pr-2">{d.name}</span>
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