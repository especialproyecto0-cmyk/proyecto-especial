import { useState, useEffect, useMemo, useCallback } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet'
import api from '../api/axios.js'

// Mapa de planeación: un círculo por puesto de votación, con los afiliados que votan ahí.
// El backend ya limita lo que ve cada rol (líder: los suyos; coordinador: sus líderes; admin: todo).

const BARRANQUILLA = [10.98, -74.8]
const COLOR_PENDING = '#7c3aed' // púrpura del panel admin
const COLOR_COVERED = '#16a34a'

function MapPlanner({ user }) {
  // Guardamos la respuesta junto con los filtros que la produjeron; así "cargando" y "error"
  // se derivan comparando llaves en vez de setear estado dentro de los efectos.
  const [result, setResult] = useState(null) // { key, data } | { key, error }
  const [coordinators, setCoordinators] = useState([])
  const [leadersFor, setLeadersFor] = useState({ coordinatorCedula: null, list: [] })
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [leaderFilter, setLeaderFilter] = useState('')
  const [search, setSearch] = useState('')
  const [showUnlocated, setShowUnlocated] = useState(false)
  const [flyTarget, setFlyTarget] = useState(null)

  const isAdmin = user.role === 'admin'
  const isLeader = user.role === 'leader'

  // Coordinadores solo los ve el admin; líderes los ve el admin (según coordinador) y el coordinador
  useEffect(() => {
    if (isAdmin) api.get('/coordinators').then((res) => setCoordinators(res.data)).catch(() => {})
  }, [isAdmin])

  const leadersCoordinator = isAdmin ? coordinatorFilter || null : user.role === 'coordinator' ? user.personCedula : null
  useEffect(() => {
    if (!leadersCoordinator) return
    api
      .get(`/leaders/by-coordinator/${leadersCoordinator}`)
      .then((res) => setLeadersFor({ coordinatorCedula: leadersCoordinator, list: res.data }))
      .catch(() => {})
  }, [leadersCoordinator])
  const leaders = leadersFor.coordinatorCedula === leadersCoordinator ? leadersFor.list : []

  const params = useMemo(() => {
    const p = {}
    if (coordinatorFilter) p.coordinatorCedula = coordinatorFilter
    if (leaderFilter) p.leaderCedula = leaderFilter
    return p
  }, [coordinatorFilter, leaderFilter])

  const paramsKey = JSON.stringify(params)
  useEffect(() => {
    let cancelled = false
    api
      .get('/map/voting-places', { params })
      .then((res) => {
        if (!cancelled) setResult({ key: paramsKey, data: res.data })
      })
      .catch((err) => {
        if (!cancelled) setResult({ key: paramsKey, error: err.response?.data?.message || 'No se pudo cargar el mapa' })
      })
    return () => {
      cancelled = true
    }
  }, [params, paramsKey])

  const loading = !result || result.key !== paramsKey
  const error = !loading ? result.error ?? null : null
  // Mientras llegan los nuevos filtros seguimos mostrando el mapa anterior, para no parpadear
  const data = result?.data ?? null

  async function toggleCovered(place) {
    try {
      const res = await api.patch(`/map/voting-places/${place.key}/covered`, { covered: !place.covered })
      setResult((prev) => {
        if (!prev?.data) return prev
        const places = prev.data.places.map((p) => (p.key === place.key ? { ...p, covered: res.data.covered } : p))
        const summary = { ...prev.data.summary, covered: places.filter((p) => p.covered).length }
        return { ...prev, data: { ...prev.data, places, summary } }
      })
    } catch {
      alert('No se pudo actualizar el puesto')
    }
  }

  async function exportExcel() {
    try {
      const res = await api.get('/map/export.xlsx', { params, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'afiliados-por-puesto.xlsx'
      link.click()
      URL.revokeObjectURL(url)
    } catch {
      alert('No se pudo exportar')
    }
  }

  const visiblePlaces = useMemo(() => {
    if (!data) return []
    const term = search.trim().toLowerCase()
    if (!term) return data.places
    return data.places.filter(
      (p) => p.name.toLowerCase().includes(term) || (p.address || '').toLowerCase().includes(term) || (p.municipality || '').toLowerCase().includes(term),
    )
  }, [data, search])

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Mapa de planeación</h2>

      <div className="flex flex-col md:flex-row gap-4 md:h-[calc(100vh-9rem)]">
        {/* Panel izquierdo */}
        <aside className="md:w-80 shrink-0 flex flex-col gap-3 md:overflow-y-auto">
          {data && <Summary summary={data.summary} />}

          <div className="bg-white rounded-lg shadow p-3 space-y-2">
            {isAdmin && (
              <select
                id="map-coordinator-filter"
                value={coordinatorFilter}
                onChange={(e) => {
                  setCoordinatorFilter(e.target.value)
                  setLeaderFilter('')
                }}
                className="w-full text-sm border border-gray-300 rounded-md px-2 py-1.5"
              >
                <option value="">Todos los coordinadores</option>
                {coordinators.map((c) => (
                  <option key={c.personCedula} value={c.personCedula}>
                    {c.person?.firstName} {c.person?.lastName}
                  </option>
                ))}
              </select>
            )}

            {!isLeader && (
              <select
                id="map-leader-filter"
                value={leaderFilter}
                onChange={(e) => setLeaderFilter(e.target.value)}
                disabled={isAdmin && !coordinatorFilter}
                className="w-full text-sm border border-gray-300 rounded-md px-2 py-1.5 disabled:bg-gray-50 disabled:text-gray-400"
              >
                <option value="">{isAdmin && !coordinatorFilter ? 'Elige un coordinador para filtrar por líder' : 'Todos los líderes'}</option>
                {leaders.map((l) => (
                  <option key={l.personCedula} value={l.personCedula}>
                    {l.person?.firstName} {l.person?.lastName}
                  </option>
                ))}
              </select>
            )}

            <input
              id="map-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar puesto o dirección"
              className="w-full text-sm border border-gray-300 rounded-md px-2 py-1.5"
            />

            <button
              onClick={exportExcel}
              disabled={!data}
              className="w-full text-sm bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-md px-3 py-1.5"
            >
              Exportar Excel
            </button>
          </div>

          {loading && <p className="text-sm text-gray-500 text-center">Cargando...</p>}
          {error && <p className="text-sm text-red-600 text-center">{error}</p>}

          {data && (
            <div className="space-y-2">
              {visiblePlaces.map((place) => (
                <PlaceRow
                  key={place.key}
                  place={place}
                  canCover={!isLeader}
                  onSelect={() => setFlyTarget({ lat: place.lat, lng: place.lng, at: Date.now() })}
                  onToggleCovered={() => toggleCovered(place)}
                />
              ))}
              {visiblePlaces.length === 0 && !loading && (
                <p className="text-sm text-gray-500 text-center py-4">
                  {data.places.length === 0 ? 'Ningún afiliado ubicado en el mapa todavía' : 'Ningún puesto coincide con la búsqueda'}
                </p>
              )}
            </div>
          )}

          {data && data.unlocated.noCensus + data.unlocated.noCoordinates > 0 && (
            <div className="bg-white rounded-lg shadow">
              <button
                onClick={() => setShowUnlocated((v) => !v)}
                className="w-full flex justify-between items-center px-3 py-2 text-sm font-medium text-gray-700"
              >
                <span>Sin ubicar ({data.unlocated.noCensus + data.unlocated.noCoordinates})</span>
                <span className="text-gray-400">{showUnlocated ? '▲' : '▼'}</span>
              </button>
              {showUnlocated && (
                <div className="px-3 pb-3 space-y-3 text-sm">
                  <UnlocatedList
                    key={`noCoordinates-${paramsKey}`}
                    kind="noCoordinates"
                    total={data.unlocated.noCoordinates}
                    params={params}
                    title="Puesto sin coordenadas"
                    titleClass="text-amber-700"
                    render={(a) => (
                      <>
                        {a.firstName} {a.lastName}{' '}
                        <span className="text-gray-400">
                          · {a.place?.name}, {a.place?.municipality} · mesa {a.mesa ?? '—'}
                        </span>
                      </>
                    )}
                  />
                  <UnlocatedList
                    key={`noCensus-${paramsKey}`}
                    kind="noCensus"
                    total={data.unlocated.noCensus}
                    params={params}
                    title="Cédula no encontrada en el censo"
                    titleClass="text-red-700"
                    render={(a) => (
                      <>
                        {a.firstName} {a.lastName} <span className="text-gray-400">· {a.cedula}</span>
                      </>
                    )}
                  />
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Mapa */}
        <div className="flex-1 min-h-[420px] rounded-lg overflow-hidden shadow bg-white">
          <MapContainer center={BARRANQUILLA} zoom={12} className="h-full w-full" style={{ minHeight: 420 }}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {data && <FitAll places={data.places} />}
            <FlyTo target={flyTarget} />
            {visiblePlaces.map((place) => (
              <CircleMarker
                key={place.key}
                center={[place.lat, place.lng]}
                radius={8 + 3 * Math.sqrt(place.count)}
                pathOptions={{ color: place.covered ? COLOR_COVERED : COLOR_PENDING, fillOpacity: 0.5, weight: 2 }}
              >
                <Popup maxWidth={360}>
                  <PlacePopup place={place} params={params} />
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
      </div>
    </div>
  )
}

function Summary({ summary }) {
  const cells = [
    { label: 'Ubicados', value: summary.located, color: 'text-purple-700' },
    { label: 'Puestos', value: `${summary.covered}/${summary.places}`, color: 'text-green-700', hint: 'cubiertos' },
    { label: 'Sin censo', value: summary.noCensus, color: 'text-red-600' },
    { label: 'Sin coords', value: summary.noCoordinates, color: 'text-amber-600' },
  ]
  return (
    <div className="grid grid-cols-4 gap-2">
      {cells.map((c) => (
        <div key={c.label} className="bg-white rounded-lg shadow p-2 text-center">
          <p className={`text-lg font-bold ${c.color}`}>{c.value}</p>
          <p className="text-[11px] text-gray-500 leading-tight">
            {c.label}
            {c.hint && <span className="block">{c.hint}</span>}
          </p>
        </div>
      ))}
    </div>
  )
}

// Una de las dos listas de "sin ubicar". Pide su página solo cuando se despliega el
// panel, y ofrece traer más — son miles de filas y antes venían todas en la respuesta
// del mapa, se miraran o no.
const UNLOCATED_PAGE = 100

function UnlocatedList({ kind, total, params, title, titleClass, render }) {
  const [affiliates, setAffiliates] = useState(null) // null = todavía cargando la primera página
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)

  const fetchPage = useCallback(
    (offset) => api.get(`/map/unlocated/${kind}`, { params: { ...params, limit: UNLOCATED_PAGE, offset } }),
    [kind, params],
  )

  // Primera página. Todo el estado se toca dentro de los callbacks, nunca de forma
  // síncrona en el cuerpo del efecto. Al cambiar los filtros el padre remonta este
  // componente con otro `key`, así que el estado nace limpio.
  useEffect(() => {
    let cancelled = false
    fetchPage(0)
      .then((res) => !cancelled && setAffiliates(res.data.affiliates))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [fetchPage])

  function loadMore() {
    setLoadingMore(true)
    fetchPage(affiliates.length)
      .then((res) => setAffiliates((prev) => [...prev, ...res.data.affiliates]))
      .catch(() => setError(true))
      .finally(() => setLoadingMore(false))
  }

  if (total === 0) return null

  const loaded = affiliates ?? []
  return (
    <div>
      <p className={`text-xs font-medium mb-1 ${titleClass}`}>
        {title} ({total})
      </p>
      {error && <p className="text-xs text-red-600">No se pudo cargar la lista</p>}
      {!error && affiliates === null && <p className="text-xs text-gray-500">Cargando…</p>}
      {loaded.map((a) => (
        <p key={a.cedula} className="text-gray-700">
          {render(a)}
        </p>
      ))}
      {loadingMore && <p className="text-xs text-gray-500">Cargando…</p>}
      {!loadingMore && affiliates !== null && loaded.length < total && (
        <button onClick={loadMore} className="mt-1 text-xs text-purple-700 underline">
          Ver más ({total - loaded.length} restantes)
        </button>
      )}
    </div>
  )
}

function PlaceRow({ place, canCover, onSelect, onToggleCovered }) {
  return (
    <div className={`bg-white rounded-lg shadow p-3 border-l-4 ${place.covered ? 'border-green-500' : 'border-purple-500'}`}>
      <button onClick={onSelect} className="text-left w-full">
        <p className="text-sm font-medium text-gray-800 leading-snug">{place.name}</p>
        <p className="text-xs text-gray-500">
          {place.address} · {place.municipality}
        </p>
      </button>
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-purple-700">{place.count} afiliado{place.count === 1 ? '' : 's'}</span>
          {place.precision === 'calle' && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700" title="Ubicación aproximada: solo se encontró la calle">
              aprox.
            </span>
          )}
        </div>
        <label className="flex items-center gap-1 text-xs text-gray-600">
          <input id={`covered-${place.key}`} type="checkbox" checked={place.covered} onChange={onToggleCovered} disabled={!canCover} />
          Cubierto
        </label>
      </div>
    </div>
  )
}

// La lista de afiliados NO viene con el mapa: se pide al abrir el marcador. Mandar
// los 33 mil de una costaba 9,6 MB y 16 s; así el mapa carga en ~1 s y cada puesto
// trae los suyos cuando de verdad se miran.
function PlacePopup({ place, params }) {
  const [affiliates, setAffiliates] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .get(`/map/voting-places/${encodeURIComponent(place.key)}/affiliates`, { params })
      .then((res) => !cancelled && setAffiliates(res.data))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [place.key, params])

  return (
    <div className="text-sm">
      <p className="font-semibold text-gray-800">{place.name}</p>
      <p className="text-xs text-gray-500 mb-2">
        {place.address} · {place.municipality}
        {place.precision === 'calle' && ' · ubicación aproximada'}
      </p>
      {error && <p className="text-xs text-red-600">No se pudo cargar la lista de afiliados</p>}
      {!error && affiliates === null && <p className="text-xs text-gray-500">Cargando {place.count} afiliados…</p>}
      {affiliates !== null && (
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="pr-2 font-medium">Afiliado</th>
                <th className="pr-2 font-medium">Mesa</th>
                <th className="font-medium">Líder</th>
              </tr>
            </thead>
            <tbody>
              {affiliates.map((a) => (
                <tr key={a.cedula} className="border-t border-gray-100">
                  <td className="pr-2 py-0.5 text-gray-800">
                    {a.firstName} {a.lastName}
                  </td>
                  <td className="pr-2 py-0.5 text-gray-700">{a.mesa ?? '—'}</td>
                  <td className="py-0.5 text-gray-500">{a.leader?.name ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Encuadra todos los puestos la primera vez que llegan datos
function FitAll({ places }) {
  const map = useMap()
  const keys = places.map((p) => p.key).join(',')
  useEffect(() => {
    if (places.length >= 2) {
      map.fitBounds(
        places.map((p) => [p.lat, p.lng]),
        { padding: [40, 40], maxZoom: 15 },
      )
    } else if (places.length === 1) {
      map.setView([places[0].lat, places[0].lng], 15)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys])
  return null
}

function FlyTo({ target }) {
  const map = useMap()
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], 16, { duration: 0.8 })
  }, [target, map])
  return null
}

export default MapPlanner
