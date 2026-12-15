import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import PersonLink from './PersonLink.jsx'

// "Cruzado ingresado" (afiliados que este líder/coordinador se quedó, aunque
// otro también lo intentó) y "Cruzado no ingresado" (cédulas que intentó y no
// se quedó, porque ya eran de otro líder). Ver AffiliatesService.findClaimsForLeader
// / findClaimsForCoordinator — la regla es que gana quien ingresó la cédula primero.
function ClaimsReport({ scope, cedula, entityName }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .get(`/affiliates/claims/by-${scope}/${encodeURIComponent(cedula)}`)
      .then((res) => !cancelled && setData(res.data))
      .catch(() => !cancelled && setError('No se pudo cargar el reporte de cruces'))
    return () => {
      cancelled = true
    }
  }, [scope, cedula])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando reporte de cruces...</p>

  // Une las 2 listas en filas planas, con una columna "Tipo" — lo que se descarga
  function buildRows() {
    const ingresadas = data.ingresados.map((entry) => ({
      Tipo: 'Cruzado ingresado',
      Cédula: entry.cedula,
      Nombre: entry.name,
      Detalle: `Lo intentaron: ${entry.otherLeaders.map((l) => l.name).join(', ')}`,
    }))
    const noIngresadas = data.noIngresados.map((entry) => ({
      Tipo: 'Cruzado no ingresado',
      Cédula: entry.cedula,
      Nombre: entry.name,
      Detalle: `Ya es de ${entry.owner.name}${entry.owner.coordinatorName ? ` (coordinador ${entry.owner.coordinatorName})` : ''}`,
    }))
    return [...ingresadas, ...noIngresadas]
  }

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(buildRows(), 'Cruces', `cruces_${(entityName || cedula).replace(/\s+/g, '_')}_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Cruces — ${entityName || cedula}`, buildRows(), `cruces_${(entityName || cedula).replace(/\s+/g, '_')}_${todayStamp()}.pdf`)
  }

  if (data.ingresados.length === 0 && data.noIngresados.length === 0) {
    return <p className="text-sm text-gray-400">Sin cruces con otros líderes por ahora.</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button onClick={handleDownloadExcel} className="text-xs bg-purple-600 text-white px-3 py-1.5 rounded hover:bg-purple-700">
          Ver Excel
        </button>
        <button onClick={handleDownloadPdf} className="text-xs bg-gray-700 text-white px-3 py-1.5 rounded hover:bg-gray-800">
          Ver PDF
        </button>
      </div>

      <div>
        <p className="text-xs font-semibold text-green-700 mb-1">
          Cruzado ingresado ({data.ingresados.length})
          <span className="font-normal text-gray-400"> — se quedó con estos, aunque otro líder también los subió</span>
        </p>
        {data.ingresados.length === 0 ? (
          <p className="text-xs text-gray-400">Ninguno todavía</p>
        ) : (
          <ul className="text-sm space-y-1">
            {data.ingresados.map((entry) => (
              <li key={entry.cedula} className="text-gray-700">
                <PersonLink asIs cedula={entry.cedula}>{entry.name}</PersonLink> <span className="text-gray-400">· {entry.cedula}</span>
                {scope === 'coordinator' && entry.leader && (
                  <span className="text-gray-400">
                    {' '}
                    · líder <PersonLink asIs cedula={entry.leader.cedula}>{entry.leader.name}</PersonLink>
                  </span>
                )}
                <span className="text-gray-400">
                  {' '}
                  — lo intentaron:{' '}
                  {entry.otherLeaders.map((l, i) => (
                    <span key={l.cedula}>
                      {i > 0 && ', '}
                      <PersonLink asIs cedula={l.cedula}>{l.name}</PersonLink>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="text-xs font-semibold text-red-700 mb-1">
          Cruzado no ingresado ({data.noIngresados.length})
          <span className="font-normal text-gray-400"> — intentó subirlos pero ya eran de otro líder</span>
        </p>
        {data.noIngresados.length === 0 ? (
          <p className="text-xs text-gray-400">Ninguno todavía</p>
        ) : (
          <ul className="text-sm space-y-1">
            {data.noIngresados.map((entry, i) => (
              <li key={`${entry.cedula}-${i}`} className="text-gray-700">
                <PersonLink asIs cedula={entry.cedula}>{entry.name}</PersonLink>{' '}
                <span className="text-gray-400">
                  · {entry.cedula} — ya es de <PersonLink asIs cedula={entry.owner.cedula}>{entry.owner.name}</PersonLink>
                </span>
                {entry.owner.coordinatorName && <span className="text-gray-400"> (coordinador {entry.owner.coordinatorName})</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export default ClaimsReport
