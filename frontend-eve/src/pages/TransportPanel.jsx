import { useState, useEffect, useRef, useMemo } from 'react'
import api from '../api/axios.js'
import { PersonSearchList } from './pedagogyShared.jsx'
import StatTile from './charts/StatTile.jsx'
import { STATUS, pct } from './charts/theme.js'

const GEOCODE_POLL_MS = 4_000

const THRESHOLDS = [
  { label: '500 m', meters: 500 },
  { label: '1 km', meters: 1000 },
  { label: '1.5 km', meters: 1500 },
  { label: '2 km', meters: 2000 },
]

function fullName(person) {
  if (!person) return '—'
  return `${person.firstName} ${person.lastName}`.trim()
}

function formatDistance(meters) {
  if (meters == null) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

// Bandera de cada afiliado: primero se explica si falta algún dato (dirección
// sin geocodificar, o puesto de votación todavía sin ubicar) antes de decidir
// necesita/no necesita — así el "sin calcular" no se confunde con "no
// necesita", que es una respuesta completamente distinta.
function TransportBadge({ row, thresholdMeters }) {
  if (!row.votingPlaceGeocoded) {
    return <span className="text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Puesto sin ubicar</span>
  }
  if (!row.homeGeocoded) {
    return <span className="text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Dirección sin calcular</span>
  }
  const needsTransport = row.distanceMeters > thresholdMeters
  return needsTransport ? (
    <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-red-50 text-red-700 border-red-200">Necesita transporte</span>
  ) : (
    <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-green-50 text-green-700 border-green-200">No necesita</span>
  )
}

// Piloto de "¿necesita transporte?": para un Líder o Coordinador puntual,
// geocodifica la dirección de cada afiliado (API de Google Maps, solo bajo
// pedido — nunca automático ni para todos, para no gastar de más) y la
// compara contra su puesto de votación (que ya viene ubicado desde antes).
// El umbral de distancia es ajustable sin volver a gastar ninguna llamada:
// la distancia se guarda una sola vez, y cambiar el umbral solo cambia el
// filtro en pantalla.
function TransportPanel() {
  const [scope, setScope] = useState('leader') // 'leader' | 'coordinator'
  const [leaders, setLeaders] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [loadingOptions, setLoadingOptions] = useState(true)
  const [selectedCedula, setSelectedCedula] = useState(null)

  const [status, setStatus] = useState(null)
  const [starting, setStarting] = useState(false)
  const [report, setReport] = useState([])
  const [loadingReport, setLoadingReport] = useState(false)
  const [thresholdMeters, setThresholdMeters] = useState(1000)

  const pollingRef = useRef(null)

  useEffect(() => {
    Promise.all([api.get('/leaders'), api.get('/coordinators')])
      .then(([leadersRes, coordsRes]) => {
        setLeaders(leadersRes.data)
        setCoordinators(coordsRes.data)
      })
      .finally(() => setLoadingOptions(false))
  }, [])

  function loadStatus() {
    if (!selectedCedula) return
    api.get('/transport/geocode-status', { params: { scope, cedula: selectedCedula } }).then((res) => setStatus(res.data))
  }

  function loadReport() {
    if (!selectedCedula) return
    setLoadingReport(true)
    api
      .get('/transport/report', { params: { scope, cedula: selectedCedula } })
      .then((res) => setReport(res.data))
      .finally(() => setLoadingReport(false))
  }

  useEffect(() => {
    if (!selectedCedula) return
    loadStatus()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await, no en el cuerpo síncrono del efecto)
    loadReport()
    return () => clearTimeout(pollingRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se dispara a propósito solo al elegir/cambiar de líder o coordinador
  }, [scope, selectedCedula])

  // Mientras el job siga corriendo de verdad, seguimos preguntando cada pocos
  // segundos — cuando termina, se refresca el reporte una última vez para
  // traer las distancias recién calculadas.
  useEffect(() => {
    if (!status) return
    if (status.running) {
      pollingRef.current = setTimeout(loadStatus, GEOCODE_POLL_MS)
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- carga async estándar al terminar el job, no un reset síncrono de estado
      loadReport()
    }
    return () => clearTimeout(pollingRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se dispara a propósito en cada actualización de status (no solo cuando cambia running), para que el polling se siga reprogramando mientras dure la corrida
  }, [status])

  async function handleCalculate() {
    setStarting(true)
    try {
      await api.post('/transport/geocode', { scope, cedula: selectedCedula })
      loadStatus()
    } finally {
      setStarting(false)
    }
  }

  async function handleRetryFailed() {
    setStarting(true)
    try {
      await api.post('/transport/geocode-retry-failed', { scope, cedula: selectedCedula })
      await api.post('/transport/geocode', { scope, cedula: selectedCedula })
      loadStatus()
    } finally {
      setStarting(false)
    }
  }

  function handleSelectScope(newScope) {
    setScope(newScope)
    setSelectedCedula(null)
    setStatus(null)
    setReport([])
  }

  const searchItems = useMemo(() => {
    const source = scope === 'leader' ? leaders : coordinators
    return source.map((item) => ({
      cedula: item.personCedula,
      name: fullName(item.person),
      subtitle: scope === 'leader' ? `Coordinador: ${fullName(item.coordinator?.person)}` : undefined,
    }))
  }, [scope, leaders, coordinators])

  const selectedLabel = searchItems.find((it) => it.cedula === selectedCedula)?.name

  const calculable = report.filter((r) => r.homeGeocoded && r.votingPlaceGeocoded)
  const needsTransport = calculable.filter((r) => r.distanceMeters > thresholdMeters)
  const noTransport = calculable.filter((r) => r.distanceMeters <= thresholdMeters)
  const needsPct = pct(needsTransport.length, calculable.length)
  const noPct = pct(noTransport.length, calculable.length)

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Transporte — piloto</p>
        <p className="text-xs text-gray-500 mb-3">
          Compara la dirección de cada afiliado contra su puesto de votación asignado, y calcula si le queda lejos.
          Prueba de concepto: se calcula bajo pedido, para un Líder o Coordinador a la vez — nunca para todos de una
          sola vez, para controlar el gasto de la API de Google Maps.
        </p>

        <div className="flex gap-1 bg-gray-200 rounded-lg p-1 w-fit mb-3">
          <button
            onClick={() => handleSelectScope('leader')}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              scope === 'leader' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Por Líder
          </button>
          <button
            onClick={() => handleSelectScope('coordinator')}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              scope === 'coordinator' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Por Coordinador
          </button>
        </div>

        {loadingOptions ? (
          <p className="text-sm text-gray-500">Cargando...</p>
        ) : !selectedCedula ? (
          <PersonSearchList
            items={searchItems}
            selectedCedula={selectedCedula}
            onSelect={setSelectedCedula}
            placeholder={scope === 'leader' ? 'Buscar líder por nombre...' : 'Buscar coordinador por nombre...'}
          />
        ) : (
          <p className="text-sm text-gray-700">
            {scope === 'leader' ? 'Líder' : 'Coordinador'}: <strong>{selectedLabel}</strong>{' '}
            <button onClick={() => setSelectedCedula(null)} className="text-xs text-purple-600 hover:underline ml-1">
              Cambiar
            </button>
          </p>
        )}
      </div>

      {selectedCedula && (
        <>
          <div className="bg-white rounded-lg shadow p-4">
            {status && (
              <p className="text-sm text-gray-600 mb-3">
                <strong className="text-gray-800">{status.geocoded}</strong> de <strong className="text-gray-800">{status.total}</strong> direcciones
                ya ubicadas
                {status.running && <span className="text-purple-600"> — {status.pending} en camino...</span>}
                {!status.running && status.pending > 0 && (
                  <span className="text-gray-400"> ({status.pending} sin intentar todavía)</span>
                )}
              </p>
            )}

            {status && !status.running && status.failed > 0 && (
              <p className="text-sm text-amber-700 bg-amber-50 rounded p-2 mb-3">
                {status.failed} dirección{status.failed !== 1 ? 'es' : ''} no se {status.failed !== 1 ? 'pudieron' : 'pudo'} ubicar en un intento
                anterior (puede haber sido un problema pasajero, no necesariamente la dirección).{' '}
                <button onClick={handleRetryFailed} disabled={starting} className="underline font-medium disabled:opacity-50">
                  Reintentar
                </button>
              </p>
            )}

            <button
              onClick={handleCalculate}
              disabled={starting || status?.running}
              className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {status?.running ? 'Calculando...' : starting ? 'Arrancando...' : 'Calcular distancias'}
            </button>
          </div>

          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-xs text-gray-500 mb-2">A partir de cuánta distancia se considera que necesita transporte</p>
            <div className="flex gap-1 bg-gray-200 rounded-lg p-1 w-fit">
              {THRESHOLDS.map((t) => (
                <button
                  key={t.meters}
                  onClick={() => setThresholdMeters(t.meters)}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    thresholdMeters === t.meters ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {loadingReport ? (
            <p className="text-sm text-gray-500 text-center py-4">Cargando...</p>
          ) : report.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-4">Sin afiliados para mostrar.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatTile label="afiliados" value={report.length} />
                <StatTile
                  label="necesitan transporte"
                  value={needsTransport.length}
                  detail={calculable.length > 0 ? `${needsPct}% de los calculados` : undefined}
                  accent={STATUS.critical}
                />
                <StatTile
                  label="no necesitan"
                  value={noTransport.length}
                  detail={calculable.length > 0 ? `${noPct}% de los calculados` : undefined}
                  accent={STATUS.good}
                />
                <StatTile label="sin datos suficientes" value={report.length - calculable.length} accent={STATUS.muted} />
              </div>

              {calculable.length > 0 && (
                <div className="bg-white rounded-lg shadow p-4">
                  <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden flex">
                    <div className="h-full" style={{ width: `${needsPct}%`, backgroundColor: STATUS.critical }} />
                    <div className="h-full" style={{ width: `${noPct}%`, backgroundColor: STATUS.good }} />
                  </div>
                </div>
              )}

              <div className="bg-white rounded-lg shadow overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="text-left px-4 py-2 font-medium text-gray-600">Afiliado</th>
                      <th className="text-left px-4 py-2 font-medium text-gray-600">Dirección</th>
                      <th className="text-left px-4 py-2 font-medium text-gray-600">Puesto de votación</th>
                      <th className="text-right px-4 py-2 font-medium text-gray-600">Distancia</th>
                      <th className="text-left px-4 py-2 font-medium text-gray-600">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.map((r) => (
                      <tr key={r.personCedula} className="border-t border-gray-100">
                        <td className="px-4 py-2 text-gray-800">{r.name}</td>
                        <td className="px-4 py-2 text-gray-600">
                          {r.address || '—'}
                          {r.neighborhood && <span className="text-gray-400"> · {r.neighborhood}</span>}
                        </td>
                        <td className="px-4 py-2 text-gray-600">{r.votingPlace || '—'}</td>
                        <td className="px-4 py-2 text-right text-gray-700">{formatDistance(r.distanceMeters)}</td>
                        <td className="px-4 py-2">
                          <TransportBadge row={r} thresholdMeters={thresholdMeters} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

export default TransportPanel
