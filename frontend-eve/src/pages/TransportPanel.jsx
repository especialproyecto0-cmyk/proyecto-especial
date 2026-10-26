import { useState, useEffect, useRef, useMemo } from 'react'
import api from '../api/axios.js'
import { PersonSearchList } from './pedagogyShared.jsx'
import StatTile from './charts/StatTile.jsx'
import BarChartHorizontal from './charts/BarChartHorizontal.jsx'
import { STATUS, pct } from './charts/theme.js'
import PersonLink from './PersonLink.jsx'

const GEOCODE_POLL_MS = 4_000
const ROWS_PER_PAGE = 100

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
const ESTADO_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'needs', label: 'Necesita transporte' },
  { value: 'no_needs', label: 'No necesita' },
  { value: 'no_place', label: 'Puesto sin ubicar' },
  { value: 'no_home', label: 'Dirección sin calcular' },
]

// personCedula de una fila: 'needs' | 'no_needs' | 'no_place' | 'no_home' —
// mismo criterio que TransportBadge, factorizado para poder filtrar por Estado.
function estadoValue(row, thresholdMeters) {
  if (!row.votingPlaceGeocoded) return 'no_place'
  if (!row.homeGeocoded) return 'no_home'
  return row.distanceMeters > thresholdMeters ? 'needs' : 'no_needs'
}

// Bandera de cada afiliado: primero se explica si falta algún dato (dirección
// sin geocodificar, o puesto de votación todavía sin ubicar) antes de decidir
// necesita/no necesita — así el "sin calcular" no se confunde con "no
// necesita", que es una respuesta completamente distinta. whitespace-nowrap
// para que nunca se corte a media palabra dentro de la pastilla.
function TransportBadge({ row, thresholdMeters }) {
  const estado = estadoValue(row, thresholdMeters)
  if (estado === 'no_place') {
    return (
      <span className="text-xs px-2 py-0.5 rounded-full border whitespace-nowrap bg-gray-100 text-gray-500 border-gray-300">
        Puesto sin ubicar
      </span>
    )
  }
  if (estado === 'no_home') {
    return (
      <span className="text-xs px-2 py-0.5 rounded-full border whitespace-nowrap bg-gray-100 text-gray-500 border-gray-300">
        Dirección sin calcular
      </span>
    )
  }
  return estado === 'needs' ? (
    <span className="text-xs px-2 py-0.5 rounded-full border whitespace-nowrap font-medium bg-red-50 text-red-700 border-red-200">
      Necesita transporte
    </span>
  ) : (
    <span className="text-xs px-2 py-0.5 rounded-full border whitespace-nowrap font-medium bg-green-50 text-green-700 border-green-200">
      No necesita
    </span>
  )
}

// Piloto de "¿necesita transporte?": para un Líder o Coordinador puntual,
// geocodifica la dirección de cada afiliado (API de Google Maps, solo bajo
// pedido — nunca automático ni para todos, para no gastar de más) y la
// compara contra su puesto de votación (que ya viene ubicado desde antes).
// El umbral de distancia es ajustable sin volver a gastar ninguna llamada:
// la distancia se guarda una sola vez, y cambiar el umbral solo cambia el
// filtro en pantalla.
// readOnly=true (el Visor): esconde "Calcular distancias"/"Reintentar" — ese
// cálculo cuesta dinero real (API de Google Maps) y lo dispara Jorge a
// propósito, nadie más. El resto de la pantalla (reporte, filtros, umbral,
// diagrama) sigue igual, es consulta pura.
// La primera columna (el nombre) queda pegada a la izquierda al rodar la tabla de lado
const STICKY_CELL = 'sticky left-0 z-[1] min-w-[9rem] shadow-[1px_0_0_#f3f4f6]'

function TransportPanel({ readOnly = false }) {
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
  const [leaderFilterCedula, setLeaderFilterCedula] = useState(null) // solo aplica con scope "coordinator"
  const [page, setPage] = useState(1)
  const [showDiagram, setShowDiagram] = useState(false)

  // Filtros de la tabla (uno por columna) — acotan solo lo que se ve en la
  // tabla/paginación, no las tarjetas de arriba (esas siguen mostrando el
  // total real del Líder/Coordinador elegido, como referencia).
  const [nameFilter, setNameFilter] = useState('')
  const [addressFilter, setAddressFilter] = useState('')
  const [placeFilter, setPlaceFilter] = useState('')
  const [estadoFilter, setEstadoFilter] = useState('')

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

  function resetTableFilters() {
    setNameFilter('')
    setAddressFilter('')
    setPlaceFilter('')
    setEstadoFilter('')
    setPage(1)
  }

  function handleSelectScope(newScope) {
    setScope(newScope)
    setSelectedCedula(null)
    setStatus(null)
    setReport([])
    setLeaderFilterCedula(null)
    setShowDiagram(false)
    resetTableFilters()
  }

  function selectTarget(cedula) {
    setSelectedCedula(cedula)
    setLeaderFilterCedula(null)
    setShowDiagram(false)
    resetTableFilters()
  }

  function clearTarget() {
    setSelectedCedula(null)
    setLeaderFilterCedula(null)
    setShowDiagram(false)
    resetTableFilters()
  }

  function handleLeaderFilterChange(cedula) {
    setLeaderFilterCedula(cedula)
    setPage(1)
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

  // Opciones del desplegable "Filtrar por Líder" — solo los líderes que de
  // verdad aparecen en el reporte de este Coordinador (no todos los del sistema).
  const leaderOptions = useMemo(() => {
    if (scope !== 'coordinator') return []
    const map = new Map()
    report.forEach((r) => {
      if (!map.has(r.leaderCedula)) map.set(r.leaderCedula, r.leaderName)
    })
    return Array.from(map.entries())
      .map(([cedula, name]) => ({ cedula, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [report, scope])

  const filteredRows = leaderFilterCedula ? report.filter((r) => r.leaderCedula === leaderFilterCedula) : report

  const calculable = filteredRows.filter((r) => r.homeGeocoded && r.votingPlaceGeocoded)
  const needsTransport = calculable.filter((r) => r.distanceMeters > thresholdMeters)
  const noTransport = calculable.filter((r) => r.distanceMeters <= thresholdMeters)
  const needsPct = pct(needsTransport.length, calculable.length)
  const noPct = pct(noTransport.length, calculable.length)

  // Filtros por columna de la tabla — se aplican SOBRE filteredRows (que ya
  // viene acotado por el Líder elegido arriba, si aplica).
  const visibleRows = filteredRows.filter((r) => {
    if (nameFilter && !r.name.toLowerCase().includes(nameFilter.toLowerCase())) return false
    if (addressFilter && !(r.address || '').toLowerCase().includes(addressFilter.toLowerCase())) return false
    if (placeFilter && !(r.votingPlace || '').toLowerCase().includes(placeFilter.toLowerCase())) return false
    if (estadoFilter && estadoValue(r, thresholdMeters) !== estadoFilter) return false
    return true
  })

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / ROWS_PER_PAGE))
  const currentPage = Math.min(page, totalPages)
  const pagedRows = visibleRows.slice((currentPage - 1) * ROWS_PER_PAGE, currentPage * ROWS_PER_PAGE)

  // Resumen por Líder para el diagrama — a propósito sobre TODO el reporte
  // (no sobre filteredRows), porque la idea es comparar entre líderes aunque
  // la tabla de arriba esté filtrada a uno solo.
  const perLeaderStats = useMemo(() => {
    if (scope !== 'coordinator') return []
    const map = new Map()
    report.forEach((r) => {
      if (!map.has(r.leaderCedula)) map.set(r.leaderCedula, { leaderName: r.leaderName, needs: 0, noNeeds: 0 })
      if (r.homeGeocoded && r.votingPlaceGeocoded) {
        const entry = map.get(r.leaderCedula)
        if (r.distanceMeters > thresholdMeters) entry.needs++
        else entry.noNeeds++
      }
    })
    return Array.from(map.values())
  }, [report, scope, thresholdMeters])

  const needsByLeaderData = [...perLeaderStats].sort((a, b) => b.needs - a.needs).map((l) => ({ label: l.leaderName, value: l.needs }))
  const noNeedsByLeaderData = [...perLeaderStats]
    .sort((a, b) => b.noNeeds - a.noNeeds)
    .map((l) => ({ label: l.leaderName, value: l.noNeeds }))

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Transporte — piloto</p>
        <p className="text-xs text-gray-500 mb-3">
          Compara la dirección de cada afiliado contra su puesto de votación asignado, y calcula si le queda lejos. Prueba de concepto: se
          calcula bajo pedido, para un Líder o Coordinador a la vez — nunca para todos de una sola vez, para controlar el gasto de la API de
          Google Maps.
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
            onSelect={selectTarget}
            placeholder={scope === 'leader' ? 'Buscar líder por nombre...' : 'Buscar coordinador por nombre...'}
          />
        ) : (
          <p className="text-sm text-gray-700">
            {scope === 'leader' ? 'Líder' : 'Coordinador'}:{' '}
            <strong>
              <PersonLink cedula={selectedCedula}>{selectedLabel}</PersonLink>
            </strong>{' '}
            <button onClick={clearTarget} className="text-xs text-purple-600 hover:underline ml-1">
              Cambiar
            </button>
          </p>
        )}

        {scope === 'coordinator' && selectedCedula && leaderOptions.length > 0 && (
          <div className="mt-3">
            <label className="block text-xs text-gray-500 mb-1">Filtrar por Líder de este Coordinador</label>
            <select
              value={leaderFilterCedula ?? ''}
              onChange={(e) => handleLeaderFilterChange(e.target.value || null)}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="">Todos los líderes</option>
              {leaderOptions.map((l) => (
                <option key={l.cedula} value={l.cedula}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {selectedCedula && (
        <>
          <div className="bg-white rounded-lg shadow p-4">
            {status && (
              <p className="text-sm text-gray-600 mb-3">
                <strong className="text-gray-800">{status.geocoded}</strong> de <strong className="text-gray-800">{status.total}</strong>{' '}
                direcciones ya ubicadas
                {status.running && <span className="text-purple-600"> — {status.pending} en camino...</span>}
                {!status.running && status.pending > 0 && <span className="text-gray-400"> ({status.pending} sin intentar todavía)</span>}
              </p>
            )}

            {/* La última corrida se detuvo (clave o cupo de Google): lo que faltaba quedó pendiente */}
            {status?.problem && !readOnly && (
              <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2 mb-3">
                {status.problem}
              </p>
            )}

            {status && !status.running && status.failed > 0 && !readOnly && (
              <p className="text-sm text-amber-700 bg-amber-50 rounded p-2 mb-3">
                {status.failed} dirección{status.failed !== 1 ? 'es' : ''} que Google no encontró. Si la corriges, se vuelve a intentar sola al
                calcular.{' '}
                <button onClick={handleRetryFailed} disabled={starting} className="underline font-medium disabled:opacity-50">
                  Reintentar
                </button>
              </p>
            )}

            {!readOnly && (
              <button
                onClick={handleCalculate}
                disabled={starting || status?.running}
                className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {status?.running ? 'Calculando...' : starting ? 'Arrancando...' : 'Calcular distancias'}
              </button>
            )}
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

          {scope === 'coordinator' && report.length > 0 && (
            <div className="bg-white rounded-lg shadow p-4 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-700">Resumen gráfico de todos los líderes de este Coordinador</p>
              <button onClick={() => setShowDiagram((v) => !v)} className="text-sm text-purple-600 hover:underline font-medium shrink-0">
                {showDiagram ? 'Ocultar diagrama' : 'Ver diagrama'}
              </button>
            </div>
          )}

          {showDiagram && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <BarChartHorizontal title="Necesitan transporte, por Líder" data={needsByLeaderData} color={STATUS.critical} />
              <BarChartHorizontal title="No necesitan, por Líder" data={noNeedsByLeaderData} color={STATUS.good} />
            </div>
          )}

          {loadingReport ? (
            <p className="text-sm text-gray-500 text-center py-4">Cargando...</p>
          ) : report.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-4">Sin afiliados para mostrar.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatTile label="afiliados" value={filteredRows.length} />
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
                <StatTile label="sin datos suficientes" value={filteredRows.length - calculable.length} accent={STATUS.muted} />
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
                {/* En el celular la tabla no cabe: se rueda de lado (solo ella, no
                    la paginación), con el nombre pegado a la izquierda */}
                <p className="sm:hidden px-4 pt-3 text-xs text-gray-400">Desliza la tabla de lado para ver distancia y estado →</p>
                <div className="overflow-x-auto overscroll-x-contain">
                  <table className="w-full min-w-[680px] text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={`${STICKY_CELL} bg-gray-50 text-left px-4 py-2 font-medium text-gray-600`}>Afiliado</th>
                        <th className="text-left px-4 py-2 font-medium text-gray-600">Dirección</th>
                        <th className="text-left px-4 py-2 font-medium text-gray-600">Puesto de votación</th>
                        <th className="text-right px-4 py-2 font-medium text-gray-600">Distancia</th>
                        <th className="text-left px-4 py-2 font-medium text-gray-600">Estado</th>
                      </tr>
                      <tr className="border-t border-gray-100">
                        <th className={`${STICKY_CELL} bg-gray-50 px-4 pb-2 font-normal`}>
                          <input
                            type="text"
                            value={nameFilter}
                            onChange={(e) => {
                              setNameFilter(e.target.value)
                              setPage(1)
                            }}
                            placeholder="Filtrar..."
                            className="w-full text-xs border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-400"
                          />
                        </th>
                        <th className="px-4 pb-2 font-normal">
                          <input
                            type="text"
                            value={addressFilter}
                            onChange={(e) => {
                              setAddressFilter(e.target.value)
                              setPage(1)
                            }}
                            placeholder="Filtrar..."
                            className="w-full text-xs border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-400"
                          />
                        </th>
                        <th className="px-4 pb-2 font-normal">
                          <input
                            type="text"
                            value={placeFilter}
                            onChange={(e) => {
                              setPlaceFilter(e.target.value)
                              setPage(1)
                            }}
                            placeholder="Filtrar..."
                            className="w-full text-xs border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-400"
                          />
                        </th>
                        <th className="px-4 pb-2"></th>
                        <th className="px-4 pb-2 font-normal">
                          <select
                            value={estadoFilter}
                            onChange={(e) => {
                              setEstadoFilter(e.target.value)
                              setPage(1)
                            }}
                            className="w-full text-xs border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-purple-400"
                          >
                            {ESTADO_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-gray-400">
                            Nadie coincide con esos filtros
                          </td>
                        </tr>
                      ) : (
                        pagedRows.map((r) => (
                          <tr key={r.personCedula} className="border-t border-gray-100">
                            <td className={`${STICKY_CELL} bg-white px-4 py-2 text-gray-800`}>
                              <PersonLink cedula={r.personCedula}>{r.name}</PersonLink>
                            </td>
                            <td className="px-4 py-2 text-gray-600">
                              {r.address || '—'}
                              {r.neighborhood && <span className="text-gray-400"> · {r.neighborhood}</span>}
                            </td>
                            <td className="px-4 py-2 text-gray-600">
                              {r.votingPlace || '—'}
                              {r.votingAddress && <span className="block text-xs text-gray-400">{r.votingAddress}</span>}
                            </td>
                            <td className="px-4 py-2 text-right text-gray-700">{formatDistance(r.distanceMeters)}</td>
                            <td className="px-4 py-2">
                              <TransportBadge row={r} thresholdMeters={thresholdMeters} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {visibleRows.length > ROWS_PER_PAGE && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-sm text-gray-600">
                    <span>
                      Página {currentPage} de {totalPages} ({visibleRows.length} registros)
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage <= 1}
                        className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40 hover:bg-gray-50"
                      >
                        Anterior
                      </button>
                      <button
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage >= totalPages}
                        className="px-3 py-1 rounded border border-gray-300 disabled:opacity-40 hover:bg-gray-50"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

export default TransportPanel
