import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import api from '../api/axios.js'
import PersonLink from './PersonLink.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import {
  radiusFor,
  priorityTiers,
  photoTier,
  TIER,
  PROGRESS_COLOR,
  PHOTO_TIER_LABEL,
  uploadedTier,
  UPLOADED_TIER_LABEL,
  activityTier,
  ACTIVITY_TIER,
  groupByLocality,
  cleanLocality,
} from '../utils/mapEncoding.js'
import { showError } from '../utils/notice.js'
import { sinceText } from '../utils/sinceText.js'
import { refreshEvery, updatedText } from '../utils/mapRefresh.js'

// Mapa de planeación: un círculo por puesto de votación, con los afiliados que votan ahí.
// El backend ya limita lo que ve cada rol (líder: los suyos; coordinador: sus líderes; admin: todo).

const BARRANQUILLA = [10.98, -74.8]
// Borde de "cubierto": casi negro. Era verde, pero ahora el verde también es
// relleno (avance de fotos) y un aro verde sobre un círculo verde no se ve.
const COLOR_COVERED = '#1d1d1f'

// Debajo de este zoom se muestran burbujas por localidad en vez de los 159 puestos:
// a nivel ciudad los círculos individuales se encinan y no se puede leer nada.
const LOCALITY_ZOOM = 13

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
  // Celular: los filtros (salvo el buscador) se esconden tras un botón, para
  // que la lista de puestos quede cerca del mapa. En computador siempre se ven.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [flyTarget, setFlyTarget] = useState(null)
  const [colorBy, setColorBy] = useState('priority') // 'priority' | 'photos' | 'uploaded' | 'activity'
  // Una campaña Edil solo ve el mapa por Prioridad (concentración): sin fotos
  // (ni sus colores, ni las últimas subidas). Ver utils/campaignFeatures.js.
  const hasPhotos = useCampaignHas('photos')
  const hasColorModes = useCampaignHas('mapColorModes')
  const [zoom, setZoom] = useState(12)

  // Supervisor y Visor ven el mapa completo igual que Admin (ver map-scope.ts
  // en el backend: cualquier rol que no sea 'leader'/'coordinator' cae en el
  // alcance sin restricciones) — acá solo hace falta que la UI también los
  // trate igual para los filtros. El Visor SÍ ve y filtra todo, pero no puede
  // tocar el checkbox "Cubierto" (ver canCover más abajo) — eso es acción, no consulta.
  const isAdmin = user.role === 'admin' || user.role === 'supervisor' || user.role === 'viewer'
  const isLeader = user.role === 'leader'
  const isViewer = user.role === 'viewer'

  // Coordinadores solo los ve el admin; líderes los ve el admin (según coordinador) y el coordinador
  useEffect(() => {
    if (isAdmin)
      api
        .get('/coordinators')
        .then((res) => setCoordinators(res.data))
        .catch(() => {})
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
  // Sube cada vez que cambian los filtros: una respuesta que llega tarde con los filtros
  // viejos se descarta. busy: no se piden dos a la vez (si el servidor tarda, no se apilan).
  const generation = useRef(0)
  const busy = useRef(false)
  const [refreshedAt, setRefreshedAt] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  // quiet: ponerse al día solo (o con «Actualizar»): sin «Cargando...» y, si falla, se queda lo de antes
  const loadMap = useCallback(
    async (quiet) => {
      if (quiet && busy.current) return
      const gen = generation.current
      busy.current = true
      if (quiet) setRefreshing(true)
      try {
        const res = await api.get('/map/voting-places', { params })
        if (gen === generation.current) {
          setResult({ key: paramsKey, data: res.data })
          setRefreshedAt(Date.now())
        }
      } catch (err) {
        if (gen === generation.current && !quiet)
          setResult({ key: paramsKey, error: err.response?.data?.message || 'No se pudo cargar el mapa' })
      } finally {
        busy.current = false
        if (quiet) setRefreshing(false)
      }
    },
    [params, paramsKey],
  )
  useEffect(() => {
    generation.current += 1
    busy.current = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga async (setState llega después del await)
    loadMap(false)
  }, [loadMap])
  // Se pone al día solo mientras se ve (ver utils/mapRefresh.js, punto 51)
  useVisibleInterval(() => loadMap(true), refreshEvery(colorBy, isLeader))

  const loading = !result || result.key !== paramsKey
  const error = !loading ? (result.error ?? null) : null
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
    } catch (err) {
      showError('No se pudo actualizar el puesto', err)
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
    } catch (err) {
      showError('No se pudo exportar', err)
    }
  }

  const visiblePlaces = useMemo(() => {
    if (!data) return []
    const term = search.trim().toLowerCase()
    if (!term) return data.places
    return data.places.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.address || '').toLowerCase().includes(term) ||
        (p.municipality || '').toLowerCase().includes(term),
    )
  }, [data, search])

  // Los niveles de prioridad se calculan sobre TODOS los puestos del alcance, no
  // sobre los que sobreviven a la búsqueda: que un puesto sea prioritario no
  // depende de lo que el usuario esté escribiendo en ese momento.
  const tiers = useMemo(() => (data ? priorityTiers(data.places) : new Map()), [data])
  const maxCount = useMemo(() => Math.max(1, ...visiblePlaces.map((p) => p.count)), [visiblePlaces])
  const localities = useMemo(() => groupByLocality(visiblePlaces), [visiblePlaces])

  const colorOf = useCallback(
    (place) => {
      if (colorBy === 'activity') return ACTIVITY_TIER[activityTier(place)].color
      if (colorBy === 'uploaded') return PROGRESS_COLOR[uploadedTier(place)]
      if (colorBy === 'photos') return PROGRESS_COLOR[photoTier(place)]
      return TIER[tiers.get(place.key) ?? 'baja'].color
    },
    [colorBy, tiers],
  )

  // Al buscar mostramos siempre los puestos, aunque el mapa esté alejado: si
  // alguien busca un puesto por nombre, quiere ver ese puesto, no su localidad.
  const showLocalities = zoom < LOCALITY_ZOOM && !search.trim() && localities.length > 1

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-2 md:mb-4">Mapa de planeación</h2>

      {/* En computador: panel a la izquierda y mapa a la derecha. En celular,
          como una app: la pantalla se reparte entre el mapa ARRIBA (siempre a
          la vista) y la lista de puestos debajo, que se desplaza por dentro.
          Antes el mapa quedaba al final de todo (después del resumen, la
          actividad, los filtros y la lista entera), y al tocar un puesto el
          mapa se movía fuera de la pantalla. 10.5rem = las dos barras de arriba
          + el título; dvh = el alto real visible en Safari (sin la barra de
          direcciones). El orden en celular lo dan las clases order-*. */}
      <div className="flex flex-col md:flex-row gap-3 md:gap-4 h-[calc(100dvh-10.5rem)] min-h-[480px] md:min-h-0 md:h-[calc(100vh-9rem)]">
        {/* Panel izquierdo */}
        <aside className="flex-1 min-h-0 md:flex-none md:w-80 shrink-0 flex flex-col gap-3 overflow-y-auto">
          {data && (
            <div className="order-5 md:order-none">
              <Summary summary={data.summary} />
            </div>
          )}

          {hasPhotos && (
            <div className="order-6 md:order-none">
              <RecentUploadsFeed params={params} />
            </div>
          )}

          <div className="order-1 md:order-none bg-white rounded-lg shadow p-3 space-y-2">
            <div className="flex gap-2 md:block">
              <input
                id="map-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar puesto o dirección"
                className="flex-1 min-w-0 w-full text-sm border border-gray-300 rounded-md px-2 py-1.5"
              />
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                className="md:hidden shrink-0 text-sm border border-gray-300 rounded-md px-3 py-1.5 text-gray-700"
              >
                Filtros {filtersOpen ? '▲' : '▼'}
              </button>
            </div>

            <div className={`${filtersOpen ? 'block' : 'hidden'} md:block space-y-2`}>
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
                  <option value="">
                    {isAdmin && !coordinatorFilter ? 'Elige un coordinador para filtrar por líder' : 'Todos los líderes'}
                  </option>
                  {leaders.map((l) => (
                    <option key={l.personCedula} value={l.personCedula}>
                      {l.person?.firstName} {l.person?.lastName}
                    </option>
                  ))}
                </select>
              )}

              {hasColorModes && (
                <div>
                  <label htmlFor="map-color-by" className="block text-[11px] font-medium text-gray-500 mb-1">
                    Colorear por
                  </label>
                  <select
                    id="map-color-by"
                    value={colorBy}
                    onChange={(e) => setColorBy(e.target.value)}
                    className="w-full text-sm border border-gray-300 rounded-md px-2 py-1.5"
                  >
                    <option value="priority">Prioridad (concentración)</option>
                    <option value="photos">Avance de fotos aprobadas</option>
                    <option value="uploaded">Avance de fotos subidas</option>
                    <option value="activity">Actividad reciente</option>
                  </select>
                </div>
              )}

              <button
                onClick={exportExcel}
                disabled={!data}
                className="w-full text-sm bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-md px-3 py-1.5"
              >
                Exportar Excel
              </button>
            </div>
          </div>

          {data && (
            <div className="order-4 md:order-none">
              <Legend colorBy={colorBy} showLocalities={showLocalities} places={data.places} />
            </div>
          )}

          {data && !loading && (
            <RefreshLine at={refreshedAt} refreshing={refreshing} onRefresh={() => loadMap(true)} />
          )}

          {loading && <p className="order-2 md:order-none text-sm text-gray-500 text-center">Cargando...</p>}
          {error && <p className="order-2 md:order-none text-sm text-red-600 text-center">{error}</p>}

          {data && (
            <div className="order-2 md:order-none space-y-2">
              {visiblePlaces.map((place) => (
                <PlaceRow
                  key={place.key}
                  place={place}
                  color={colorOf(place)}
                  canCover={!isLeader && !isViewer}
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
            <div className="order-3 md:order-none bg-white rounded-lg shadow">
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
                        <PersonLink cedula={a.cedula}>
                          {a.firstName} {a.lastName}
                        </PersonLink>{' '}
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
                        <PersonLink cedula={a.cedula}>
                          {a.firstName} {a.lastName}
                        </PersonLink>{' '}
                        <span className="text-gray-400">· {a.cedula}</span>
                      </>
                    )}
                  />
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Mapa — en celular primero, con la mitad de la pantalla; la lista va en la otra mitad. */}
        <div className="order-first md:order-none shrink-0 h-1/2 min-h-[240px] md:h-auto md:flex-1 md:min-h-[420px] rounded-lg overflow-hidden shadow bg-white">
          <MapContainer center={BARRANQUILLA} zoom={12} className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {data && <FitAll places={data.places} fitKey={result.key} />}
            <FlyTo target={flyTarget} />
            <ZoomWatch onZoom={setZoom} />

            {showLocalities &&
              localities.map((loc) => (
                <CircleMarker
                  key={loc.name}
                  center={[loc.lat, loc.lng]}
                  radius={radiusFor(loc.count, Math.max(...localities.map((l) => l.count)))}
                  pathOptions={{ color: '#004590', fillColor: '#0066cc', fillOpacity: 0.5, weight: 2 }}
                  eventHandlers={{ click: () => setFlyTarget({ lat: loc.lat, lng: loc.lng, at: Date.now(), zoom: LOCALITY_ZOOM + 1 }) }}
                >
                  <Tooltip direction="top" offset={[0, -6]} permanent>
                    <span className="font-semibold">{cleanLocality(loc.name)}</span> · {loc.count.toLocaleString('es-CO')}
                  </Tooltip>
                </CircleMarker>
              ))}

            {!showLocalities &&
              visiblePlaces.map((place) => (
                <CircleMarker
                  key={place.key}
                  center={[place.lat, place.lng]}
                  radius={radiusFor(place.count, maxCount)}
                  pathOptions={{
                    // El relleno lleva el dato; el borde lleva el estado. Oscuro grueso
                    // = ya cubierto; punteado = ubicación solo aproximada (por calle).
                    color: place.covered ? COLOR_COVERED : '#ffffff',
                    weight: place.covered ? 3 : 1.5,
                    dashArray: place.precision === 'calle' ? '3 3' : undefined,
                    fillColor: colorOf(place),
                    fillOpacity: 0.78,
                  }}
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

const UPLOAD_STATUS_DOT = { uploaded: 'bg-amber-400', approved: 'bg-green-500', rejected: 'bg-red-500' }
const UPLOAD_STATUS_LABEL = { uploaded: 'por revisar', approved: 'aprobada', rejected: 'rechazada' }

// Cuándo se subió la foto: "hace 12 minutos", "ayer a las 6:15 p. m.", "el 12 de octubre"
// (ver utils/sinceText.js; antes, a los meses, decía «hace 240 d»)
const relativeTime = (dateStr) => sinceText(dateStr)

function initials(firstName, lastName) {
  return `${firstName?.[0] ?? ''}${lastName?.[0] ?? ''}`.toUpperCase() || '?'
}

// Ticker de las últimas fotos subidas — solo para que el panel se sienta "vivo"
// mientras los líderes van subiendo fotos el día importante. Se refresca solo
// cada 8s; respeta el mismo filtro de coordinador/líder que el resto del mapa.
function RecentUploadsFeed({ params }) {
  const [uploads, setUploads] = useState([])
  const [loaded, setLoaded] = useState(false)
  const paramsKey = JSON.stringify(params)
  // Sube cada vez que cambian los filtros: una respuesta que llega tarde con
  // los filtros viejos se descarta (no pisa a la nueva).
  const generation = useRef(0)

  function poll() {
    const gen = generation.current
    api
      .get('/map/recent-uploads', { params: { ...params, limit: 8 } })
      .then((res) => {
        if (gen === generation.current) {
          setUploads(res.data)
          setLoaded(true)
        }
      })
      .catch(() => {})
  }

  useEffect(() => {
    generation.current += 1
    poll()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paramsKey representa a params; se repite el poll cuando cambian los filtros
  }, [paramsKey])

  useVisibleInterval(poll, 8_000)

  if (loaded && uploads.length === 0) return null

  return (
    <div className="bg-white rounded-lg shadow p-3">
      <div className="flex items-center gap-1.5 mb-2">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
        </span>
        <p className="text-xs font-semibold text-gray-700">Actividad en vivo</p>
      </div>
      <ul className="space-y-2 max-h-56 overflow-y-auto">
        {uploads.map((a) => (
          <li key={a.cedula} className="flex items-center gap-2 text-xs">
            <span className="shrink-0 w-6 h-6 rounded-full bg-purple-100 text-purple-700 font-semibold flex items-center justify-center text-[10px]">
              {initials(a.firstName, a.lastName)}
            </span>
            <span className="flex-grow min-w-0">
              <PersonLink cedula={a.cedula} className="block truncate">
                {a.firstName} {a.lastName}
              </PersonLink>
              <span className="block text-gray-400 truncate">
                {a.leader ? `Líder: ${a.leader.name} · ` : ''}
                {relativeTime(a.uploadedAt)}
              </span>
            </span>
            <span
              className={`shrink-0 w-2 h-2 rounded-full ${UPLOAD_STATUS_DOT[a.photoStatus] ?? 'bg-gray-300'}`}
              title={UPLOAD_STATUS_LABEL[a.photoStatus] ?? a.photoStatus}
            ></span>
          </li>
        ))}
      </ul>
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

// La leyenda no es decorativa: sin ella el color sería un código privado. Cuando
// el canal elegido no tiene variación todavía (fotos: hoy 19 aprobadas de 33.271)
// se dice, en vez de mostrar 159 círculos del mismo tono sin explicación.
function Legend({ colorBy, showLocalities, places }) {
  const rows =
    colorBy === 'activity'
      ? ['caliente', 'tibia', 'fria'].map((k) => ({ key: k, ...ACTIVITY_TIER[k] }))
      : colorBy === 'uploaded'
        ? ['alta', 'media', 'baja'].map((k) => ({ key: k, color: PROGRESS_COLOR[k], ...UPLOADED_TIER_LABEL[k] }))
        : colorBy === 'photos'
          ? ['alta', 'media', 'baja'].map((k) => ({ key: k, color: PROGRESS_COLOR[k], ...PHOTO_TIER_LABEL[k] }))
          : ['alta', 'media', 'baja'].map((k) => ({ key: k, ...TIER[k] }))

  // Con un avance acumulado (aprobadas/subidas) en cero, todos los puestos
  // salen del mismo tono y el mapa se ve como si algo estuviera roto — mejor
  // decirlo. "Actividad reciente" en cambio es normal que esté casi toda fría
  // la mayor parte del tiempo, así que esa no necesita la misma advertencia.
  const showAllZeroHint =
    (colorBy === 'photos' && places.every((p) => p.approved === 0)) || (colorBy === 'uploaded' && places.every((p) => p.uploaded === 0))

  return (
    <div className="bg-white rounded-lg shadow p-3 text-xs space-y-2">
      {showLocalities ? (
        <p className="text-gray-600">
          Vista por localidad. <span className="text-gray-400">Acerca el mapa para ver los puestos uno a uno.</span>
        </p>
      ) : (
        <>
          <div className="space-y-1">
            {rows.map((r) => (
              <div key={r.key} className="flex items-baseline gap-2">
                <span className="w-3 h-3 rounded-full shrink-0 translate-y-0.5" style={{ background: r.color }} />
                <span className="text-gray-700">
                  {r.label} <span className="text-gray-400">· {r.hint}</span>
                </span>
              </div>
            ))}
          </div>
          {showAllZeroHint && (
            <p className="text-amber-700">
              Ningún puesto tiene fotos {colorBy === 'uploaded' ? 'subidas' : 'aprobadas'} todavía, así que todos salen del mismo tono.
            </p>
          )}
          <div className="pt-1 border-t border-gray-100 space-y-1 text-gray-500">
            <p>El tamaño del círculo es la cantidad de afiliados.</p>
            <p>Borde negro grueso: puesto cubierto. Borde punteado: ubicación aproximada.</p>
          </div>
        </>
      )}
    </div>
  )
}

function PlaceRow({ place, canCover, onSelect, onToggleCovered, color }) {
  return (
    // La franja izquierda repite el color del círculo, para que lista y mapa se
    // lean como una sola cosa; "cubierto" se marca con el check, no con el color.
    <div className="bg-white rounded-lg shadow p-3 border-l-4" style={{ borderLeftColor: color }}>
      <button onClick={onSelect} className="text-left w-full">
        <p className="text-sm font-medium text-gray-800 leading-snug">{place.name}</p>
        <p className="text-xs text-gray-500">
          {place.address} · {place.municipality}
        </p>
      </button>
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-purple-700">
            {place.count} afiliado{place.count === 1 ? '' : 's'}
          </span>
          {place.precision === 'calle' && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700"
              title="Ubicación aproximada: solo se encontró la calle"
            >
              aprox.
            </span>
          )}
        </div>
        <label className={`flex items-center gap-1 text-xs ${place.covered ? 'text-green-700 font-medium' : 'text-gray-600'}`}>
          <input id={`covered-${place.key}`} type="checkbox" checked={place.covered} onChange={onToggleCovered} disabled={!canCover} />
          Cubierto
        </label>
      </div>
      <CoverageLine place={place} />
      <PhotoProgressLine place={place} />
    </div>
  )
}

// De cuántos votantes registrados en el censo para este puesto, cuántos son
// nuestros afiliados — el % de cobertura real, no solo cuántos afiliados hay.
// Sin dato de censo total para este puesto (nunca se resolvió contra
// divipol.dbf), no se muestra nada — mejor callado que un % inventado.
function CoverageLine({ place }) {
  if (!place.registeredVoters) return null
  return (
    <p className="text-[11px] text-gray-400 mt-1">
      {place.coveragePercent}% de cobertura ({place.count} de {place.registeredVoters} votantes registrados aquí)
    </p>
  )
}

// La comparativa que pidió Jorge: de los afiliados registrados en este puesto,
// cuántos ya tienen foto subida — y de esas, cuántas ya están aprobadas.
function PhotoProgressLine({ place }) {
  const hasPhotos = useCampaignHas('photos')
  if (!place.count || !hasPhotos) return null
  return (
    <p className="text-[11px] text-gray-400 mt-0.5">
      {place.uploaded} de {place.count} foto{place.count === 1 ? '' : 's'} subida{place.uploaded === 1 ? '' : 's'}
      {place.approved > 0 && ` (${place.approved} aprobada${place.approved === 1 ? '' : 's'})`}
    </p>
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
      <p className="text-xs text-gray-500">
        {place.address} · {place.municipality}
        {place.precision === 'calle' && ' · ubicación aproximada'}
      </p>
      <div className="mb-2">
        <CoverageLine place={place} />
        <PhotoProgressLine place={place} />
      </div>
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
                    <PersonLink cedula={a.cedula}>
                      {a.firstName} {a.lastName}
                    </PersonLink>
                  </td>
                  <td className="pr-2 py-0.5 text-gray-700">{a.mesa ?? '—'}</td>
                  <td className="py-0.5 text-gray-500">
                    {a.leader ? <PersonLink cedula={a.leader.cedula}>{a.leader.name}</PersonLink> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Encuadra todos los puestos la primera vez que llegan datos y al cambiar de filtro (fitKey).
// Al ponerse al día solo no se mueve: quien está mirando un barrio se queda ahí (punto 51).
function FitAll({ places, fitKey }) {
  const map = useMap()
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
  }, [fitKey])
  return null
}

// «Actualizado hace 20 s · Actualizar»: qué tan fresco está el mapa (se pone al día solo)
function RefreshLine({ at, refreshing, onRefresh }) {
  const [now, setNow] = useState(() => Date.now())
  useVisibleInterval(() => setNow(Date.now()), 10_000)
  return (
    <p className="order-2 md:order-none flex items-center justify-center gap-1.5 text-xs text-gray-500" aria-live="polite">
      <span>{refreshing ? 'Actualizando…' : at ? updatedText(at, Math.max(now, at)) : ''}</span>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        className="min-h-8 px-1 text-purple-700 font-medium hover:underline disabled:opacity-50"
      >
        Actualizar
      </button>
    </p>
  )
}

function FlyTo({ target }) {
  const map = useMap()
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], target.zoom ?? 16, { duration: 0.8 })
  }, [target, map])
  return null
}

// Le avisa al panel en qué zoom está el mapa, que es lo que decide si se muestran
// las burbujas por localidad o los puestos uno a uno.
function ZoomWatch({ onZoom }) {
  const map = useMapEvents({ zoomend: () => onZoom(map.getZoom()) })
  useEffect(() => {
    onZoom(map.getZoom())
  }, [map, onZoom])
  return null
}

export default MapPlanner
