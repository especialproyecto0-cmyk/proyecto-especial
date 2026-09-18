import { useState, useEffect } from 'react'
import api from '../api/axios.js'

// "Cruzado ingresado" (afiliados que este líder/coordinador se quedó, aunque
// otro también lo intentó) y "Cruzado no ingresado" (cédulas que intentó y no
// se quedó, porque ya eran de otro líder). Ver AffiliatesService.findClaimsForLeader
// / findClaimsForCoordinator — la regla es que gana quien ingresó la cédula primero.
function ClaimsReport({ scope, cedula }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .get(`/affiliates/claims/by-${scope}/${cedula}`)
      .then((res) => !cancelled && setData(res.data))
      .catch(() => !cancelled && setError('No se pudo cargar el reporte de cruces'))
    return () => {
      cancelled = true
    }
  }, [scope, cedula])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando reporte de cruces...</p>

  if (data.ingresados.length === 0 && data.noIngresados.length === 0) {
    return <p className="text-sm text-gray-400">Sin cruces con otros líderes por ahora.</p>
  }

  return (
    <div className="space-y-4">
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
                {entry.name} <span className="text-gray-400">· {entry.cedula}</span>
                {scope === 'coordinator' && entry.leader && (
                  <span className="text-gray-400"> · líder {entry.leader.name}</span>
                )}
                <span className="text-gray-400">
                  {' '}
                  — lo intentaron: {entry.otherLeaders.map((l) => l.name).join(', ')}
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
                {entry.name} <span className="text-gray-400">· {entry.cedula} — ya es de {entry.owner.name}</span>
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
