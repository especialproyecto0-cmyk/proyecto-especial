import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import L from 'leaflet'
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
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
  groupByMunicipality,
  cleanLocality,
} from '../utils/mapEncoding.js'
import { showError, showSuccess } from '../utils/notice.js'
import useConfirm from '../hooks/useConfirm.jsx'
import MapPlaceSearch from './MapPlaceSearch.jsx'
import MapPlaceSheet from './MapPlaceSheet.jsx'
import {
  MUNICIPALITY_PREFIX,
  ORDERS,
  directionsUrl,
  downloadPlacesExcel,
  filterPlaces,
  localitiesOf,
  localityGroups,
  placeWhere,
  sortPlaces,
} from '../utils/mapPlaces.js'
import { sinceText } from '../utils/sinceText.js'
import { refreshEvery, updatedText } from '../utils/mapRefresh.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Mapa de planeación: un círculo por puesto de votación, con los afiliados que votan ahí.
// El backend ya limita lo que ve cada rol (líder: los suyos; coordinador: sus líderes; admin: todo).

const BARRANQUILLA = [10.98, -74.8]
// Borde de "cubierto": casi negro. Era verde, pero ahora el verde también es
// relleno (avance de fotos) y un aro verde sobre un círculo verde no se ve.
const COLOR_COVERED = '#1d1d1f'
// El puesto abierto (su ficha o, en el celular, su tarjeta): borde azul
const COLOR_OPEN = '#0066cc'
// Los colegios sin afiliados (punto 55): grises
const COLOR_EMPTY = '#e5e5ea'

// Debajo de este zoom se muestran burbujas por localidad en vez de los 159 puestos:
// a nivel ciudad los círculos individuales se encinan y no se puede leer nada.
const LOCALITY_ZOOM = 13
// Y más lejos todavía, con puestos en varios municipios: una burbuja por municipio (punto 83, n.º 6)
const MUNICIPALITY_ZOOM = 11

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
  // Celular: los filtros se esconden tras un botón, para que la lista de puestos
  // quede cerca. En computador siempre se ven.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [flyTarget, setFlyTarget] = useState(null)
  const [colorBy, setColorBy] = useState('priority') // 'priority' | 'photos' | 'uploaded' | 'activity'
  // Punto 55: la lista se filtra (cubierto, localidad) y se ordena; los colegios de la
  // ciudad sin afiliados (en gris); la ficha del puesto; «Cubierto» de a varios; y en
  // el celular, «Mapa / Lista».
  const [cover, setCover] = useState('all') // 'all' | 'covered' | 'uncovered'
  const [locality, setLocality] = useState('')
  const [order, setOrder] = useState('count')
  const [showEmpty, setShowEmpty] = useState(false)
  const [empty, setEmpty] = useState({ key: null, places: [] })
  const [openKey, setOpenKey] = useState(null)
  const [peekKey, setPeekKey] = useState(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [phoneView, setPhoneView] = useState('map') // 'map' | 'list'
  const [exportOpen, setExportOpen] = useState(false)
  // El Excel de afiliados se arma en el servidor: con una campaña grande tarda unos segundos
  const [preparing, setPreparing] = useState(false)
  const [confirm, confirmDialog] = useConfirm()
  // Una campaña Edil solo ve el mapa por Prioridad (concentración): sin fotos
  // (ni sus colores, ni las últimas subidas). Ver utils/campaignFeatures.js.
  const hasPhotos = useCampaignHas('photos')
  const hasColorModes = useCampaignHas('mapColorModes')
  const [zoom, setZoom] = useState(12)

  // Supervisor y Visor ven el mapa completo igual que Admin (ver map-scope.ts
  // en el backend: cualquier rol que no sea 'leader'/'coordinator' cae en el
  // alcance sin restricciones) — acá solo hace falta que la UI también los
  // trate igual para los filtros. El Visor SÍ ve y filtra todo, pero no puede
  // marcar «Cubierto» ni escribir la nota del puesto — eso es acción, no consulta.
  const isAdmin = user.role === 'admin' || user.role === 'supervisor' || user.role === 'viewer'
  const isLeader = user.role === 'leader'
  const isViewer = user.role === 'viewer'
  const canCover = !isLeader && !isViewer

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

  // Los colegios de la ciudad sin afiliados: al abrir y al cambiar de filtro, no cada
  // vez que el mapa se pone al día (cambian poco)
  useEffect(() => {
    let cancelled = false
    api
      .get('/map/voting-places/empty', { params })
      .then((res) => !cancelled && setEmpty({ key: paramsKey, places: res.data.map((p) => ({ ...p, empty: true })) }))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [params, paramsKey])

  const loading = !result || result.key !== paramsKey
  const error = !loading ? (result.error ?? null) : null
  // Mientras llegan los nuevos filtros seguimos mostrando el mapa anterior, para no parpadear
  const data = result?.data ?? null
  const emptyPlaces = useMemo(() => (empty.key === paramsKey ? empty.places : []), [empty, paramsKey])

  // Lo que cambió en unos puestos (cubierto, nota), sin esperar a que el mapa se ponga al día
  const patchPlaces = useCallback((keys, patch) => {
    const set = new Set(keys)
    const apply = (list) => list.map((p) => (set.has(p.key) ? { ...p, ...patch } : p))
    setResult((prev) => (prev?.data ? { ...prev, data: { ...prev.data, places: apply(prev.data.places) } } : prev))
    setEmpty((prev) => ({ ...prev, places: apply(prev.places) }))
  }, [])

  async function exportExcel() {
    setExportOpen(false)
    setPreparing(true)
    try {
      const res = await api.get('/map/export.xlsx', { params, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'afiliados-por-puesto.xlsx'
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el Excel de afiliados', err)
    } finally {
      setPreparing(false)
    }
  }

  const allPlaces = useMemo(() => [...(data?.places ?? []), ...emptyPlaces], [data, emptyPlaces])
  const byKey = useMemo(() => new Map(allPlaces.map((p) => [p.key, p])), [allPlaces])
  const localityOptions = useMemo(() => localitiesOf(data?.places ?? []), [data])
  // Con varios municipios, el filtro va agrupado por municipio, con «Todo Barranquilla» (punto 83, n.º 6)
  const localityByTown = useMemo(() => localityGroups(data?.places ?? []), [data])
  // La lista y el mapa, con los filtros y el orden escogidos
  const listPlaces = useMemo(
    () => sortPlaces(filterPlaces(showEmpty ? allPlaces : (data?.places ?? []), { cover, locality, search }), order),
    [allPlaces, data, showEmpty, cover, locality, search, order],
  )
  const visiblePlaces = useMemo(() => listPlaces.filter((p) => !p.empty), [listPlaces])
  const openPlace = openKey ? (byKey.get(openKey) ?? null) : null
  const peekPlace = peekKey ? (byKey.get(peekKey) ?? null) : null
  // Los grises en el mapa: los de la lista y, si se abrió uno desde el buscador, ese
  const visibleEmpty = useMemo(() => {
    const list = listPlaces.filter((p) => p.empty)
    for (const p of [openPlace, peekPlace]) if (p?.empty && !list.includes(p)) list.push(p)
    return list
  }, [listPlaces, openPlace, peekPlace])
  const coveredCount = data ? data.places.filter((p) => p.covered).length : 0
  // La lista de a 100 (con una ciudad de 1.200 puestos, pintarlos todos tardaba segundos en el
  // celular con cada filtro; punto 58). Buscar, filtrar, ordenar y «Seleccionar» siguen con todos.
  const {
    visible: shownPlaces,
    remaining: morePlaces,
    showMore: showMorePlaces,
  } = useShowMore(listPlaces, `${paramsKey}|${cover}|${locality}|${search}|${order}|${showEmpty}`, PLACES_STEP)
  // Con muchos círculos se pintan en un lienzo (canvas) en vez de uno por uno: el mapa se mueve
  // liviano también en el celular. Con pocos, como siempre.
  const canvas = useMemo(() => L.canvas({ padding: 0.5 }), [])
  const markerRenderer = visiblePlaces.length + visibleEmpty.length > MANY_MARKERS ? canvas : undefined
  const rendererKey = markerRenderer ? 'lienzo' : 'svg'

  // Los niveles de prioridad se calculan sobre TODOS los puestos del alcance, no
  // sobre los que sobreviven a la búsqueda: que un puesto sea prioritario no
  // depende de lo que el usuario esté escribiendo en ese momento.
  const tiers = useMemo(() => (data ? priorityTiers(data.places) : new Map()), [data])
  const maxCount = useMemo(() => Math.max(1, ...visiblePlaces.map((p) => p.count)), [visiblePlaces])
  const localities = useMemo(() => groupByLocality(visiblePlaces), [visiblePlaces])
  const municipalities = useMemo(() => groupByMunicipality(visiblePlaces), [visiblePlaces])

  const colorOf = useCallback(
    (place) => {
      if (place.empty) return COLOR_EMPTY
      if (colorBy === 'activity') return ACTIVITY_TIER[activityTier(place)].color
      if (colorBy === 'uploaded') return PROGRESS_COLOR[uploadedTier(place)]
      if (colorBy === 'photos') return PROGRESS_COLOR[photoTier(place)]
      return TIER[tiers.get(place.key) ?? 'baja'].color
    },
    [colorBy, tiers],
  )

  // Al buscar o con un puesto abierto mostramos siempre los puestos, aunque el mapa esté
  // alejado: quien busca o abre un puesto quiere ver ese puesto, no su localidad.
  const grouping = !search.trim() && !openPlace
  const showMunicipalities = grouping && zoom < MUNICIPALITY_ZOOM && municipalities.length > 1
  const showLocalities = grouping && !showMunicipalities && zoom < LOCALITY_ZOOM && localities.length > 1
  const bubbles = showMunicipalities ? municipalities : localities

  // Abrir la ficha: el mapa va al puesto (en el celular, la ficha ocupa la pantalla)
  function openSheet(place) {
    setOpenKey(place.key)
    setPeekKey(null)
    // Un objeto nuevo cada vez: FlyTo vuela aunque sea el mismo puesto
    setFlyTarget({ lat: place.lat, lng: place.lng, zoom: 15 })
  }
  // Escogido en el buscador: la lista vuelve a mostrar todo y se abre su ficha
  function pickPlace(place) {
    setSearch('')
    openSheet(place)
  }
  // Tocar un círculo: en el computador abre la ficha; en el celular, una tarjeta abajo
  function onMarker(place) {
    if (window.matchMedia('(min-width: 768px)').matches) openSheet(place)
    else setPeekKey(place.key)
  }

  function toggleSelected(key) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  function stopSelecting() {
    setSelecting(false)
    setSelected(new Set())
  }

  // «Marcar cubiertos» / «Quitar cubierto» con los escogidos, con confirmación
  async function coverMany(covered) {
    const keys = [...selected]
    const names = keys.map((k) => byKey.get(k)?.name).filter(Boolean)
    const n = keys.length
    const list = names.slice(0, 5).map((name) => `• ${name}`)
    if (names.length > 5) list.push(`y ${names.length - 5} más`)
    const ok = await confirm({
      title: covered
        ? `¿Marcar ${n === 1 ? 'este puesto como cubierto' : `${n} puestos como cubiertos`}?`
        : `¿Quitar «Cubierto» a ${n === 1 ? 'este puesto' : `${n} puestos`}?`,
      message: `${list.join('\n')}\n\nQuedan con tu nombre y la hora.`,
      confirmLabel: covered ? 'Marcar cubiertos' : 'Quitar cubierto',
      danger: !covered,
    })
    if (!ok) return
    try {
      const res = await api.post('/map/voting-places/covered', { keys, covered })
      patchPlaces(
        keys.filter((k) => byKey.get(k)?.covered !== covered),
        { covered, coveredBy: res.data.coveredBy, coveredAt: res.data.coveredAt },
      )
      stopSelecting()
      const done = res.data.changed
      showSuccess(
        done === 0
          ? `${n === 1 ? 'Ya estaba' : 'Ya estaban'} así.`
          : covered
            ? `${done === 1 ? 'Quedó 1 puesto cubierto' : `Quedaron ${done} puestos cubiertos`}.`
            : `${done === 1 ? 'Se le quitó «Cubierto» a 1 puesto' : `Se les quitó «Cubierto» a ${done} puestos`}.`,
      )
    } catch (err) {
      showError('No se pudo cambiar «Cubierto»', err)
    }
  }

  // El resumen de arriba filtra al tocarlo; tocarlo otra vez quita el filtro
  function onSummary(kind) {
    if (kind === 'unlocated') {
      setShowUnlocated(true)
      setTimeout(() => document.getElementById('map-unlocated')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
      return
    }
    setCover((prev) => (kind === 'all' || prev === kind ? 'all' : kind))
    setPhoneView('list')
  }

  const filtersActive = [coordinatorFilter, leaderFilter, locality, cover !== 'all', order !== 'count', showEmpty].filter(Boolean).length
  const listLabel = `${listPlaces.length.toLocaleString('es-CO')} ${listPlaces.length === 1 ? 'puesto' : 'puestos'}${
    cover === 'covered' ? ' cubiertos' : cover === 'uncovered' ? ' sin cubrir' : ''
  }`

  return (
    <div>
      {/* «Actualizado hace… · Actualizar» junto al título: se ve también con la ficha abierta */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 mb-2 md:mb-4">
        <h2 className="text-lg font-bold text-gray-800">Mapa de planeación</h2>
        {data && !loading && <RefreshLine at={refreshedAt} refreshing={refreshing} onRefresh={() => loadMap(true)} />}
      </div>

      {/* Celular: «Mapa / Lista» y el buscador arriba, siempre a la mano */}
      <div className="md:hidden space-y-2 mb-2">
        <div role="group" aria-label="Ver" className="flex rounded-lg bg-gray-200 p-0.5">
          {[
            ['map', 'Mapa'],
            ['list', `Lista · ${listPlaces.length.toLocaleString('es-CO')}`],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={phoneView === value}
              onClick={() => setPhoneView(value)}
              className={`flex-1 min-h-10 rounded-md text-sm ${phoneView === value ? 'bg-white shadow font-semibold text-gray-900' : 'text-gray-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <MapPlaceSearch places={allPlaces} value={search} onChange={setSearch} onPick={pickPlace} />
      </div>

      {/* En computador: panel a la izquierda y mapa a la derecha. En celular, como una
          app: «Mapa» o «Lista», cada uno con toda la pantalla (punto 55; antes el mapa
          iba arriba y la lista debajo, las dos a medias). La ficha de un puesto, en el
          celular, ocupa la pantalla. dvh = el alto real visible en Safari. */}
      <div className="flex flex-col md:flex-row gap-3 md:gap-4 h-[calc(100dvh-16.5rem)] min-h-[360px] md:min-h-0 md:h-[calc(100vh-9rem)]">
        {/* Panel izquierdo */}
        <aside
          className={`${phoneView === 'list' || openPlace ? 'flex' : 'hidden'} md:flex flex-1 min-h-0 md:flex-none md:w-96 shrink-0 flex-col gap-3 overflow-y-auto`}
        >
          {openPlace ? (
            <MapPlaceSheet
              place={openPlace}
              params={params}
              color={colorOf(openPlace)}
              canCover={canCover}
              hasPhotos={hasPhotos}
              onClose={() => setOpenKey(null)}
              onCovered={(key, mark) => patchPlaces([key], mark)}
              onNote={(key, note) => patchPlaces([key], note)}
            />
          ) : (
            <>
              {data && <Summary summary={data.summary} covered={coveredCount} cover={cover} onPick={onSummary} />}

              <div className="bg-white rounded-lg shadow p-3 space-y-2">
                <div className="hidden md:block">
                  <MapPlaceSearch id="map-search" places={allPlaces} value={search} onChange={setSearch} onPick={pickPlace} />
                </div>
                <button
                  type="button"
                  onClick={() => setFiltersOpen((v) => !v)}
                  aria-expanded={filtersOpen}
                  className="md:hidden w-full flex justify-between items-center min-h-10 text-sm border border-gray-300 rounded-md px-3 text-gray-700"
                >
                  <span>Filtros{filtersActive ? ` · ${filtersActive}` : ''}</span>
                  <span aria-hidden="true">{filtersOpen ? '▲' : '▼'}</span>
                </button>

                <div className={`${filtersOpen ? 'block' : 'hidden'} md:block space-y-2`}>
                  {isAdmin && (
                    <select
                      id="map-coordinator-filter"
                      aria-label="Coordinador"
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
                          {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
                        </option>
                      ))}
                    </select>
                  )}

                  {!isLeader && (
                    <select
                      id="map-leader-filter"
                      aria-label="Líder"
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
                          {titleCaseName(`${l.person?.firstName ?? ''} ${l.person?.lastName ?? ''}`)}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {localityOptions.length > 1 && (
                      <label className="block text-[11px] font-medium text-gray-600">
                        Localidad
                        <select
                          value={locality}
                          onChange={(e) => setLocality(e.target.value)}
                          className="mt-1 w-full text-sm font-normal text-gray-900 border border-gray-300 rounded-md px-2 py-1.5"
                        >
                          <option value="">Todas</option>
                          {localityByTown.length > 1
                            ? localityByTown.map((g) => (
                                <optgroup key={g.municipality} label={g.label}>
                                  <option value={`${MUNICIPALITY_PREFIX}${g.municipality}`}>Todo {g.label}</option>
                                  {g.localities.map((l) => (
                                    <option key={l} value={l}>
                                      {l}
                                    </option>
                                  ))}
                                </optgroup>
                              ))
                            : localityOptions.map((l) => (
                                <option key={l} value={l}>
                                  {l}
                                </option>
                              ))}
                        </select>
                      </label>
                    )}
                    <label className="block text-[11px] font-medium text-gray-600">
                      Ordenar
                      <select
                        value={order}
                        onChange={(e) => setOrder(e.target.value)}
                        className="mt-1 w-full text-sm font-normal text-gray-900 border border-gray-300 rounded-md px-2 py-1.5"
                      >
                        {ORDERS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {hasColorModes && (
                    <div>
                      <label htmlFor="map-color-by" className="block text-[11px] font-medium text-gray-600 mb-1">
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

                  <div role="group" aria-label="Cubierto" className="flex rounded-md bg-gray-100 p-0.5">
                    {[
                      ['all', 'Todos'],
                      ['covered', 'Cubiertos'],
                      ['uncovered', 'Sin cubrir'],
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={cover === value}
                        onClick={() => setCover(value)}
                        className={`flex-1 min-h-9 rounded text-sm ${cover === value ? 'bg-white shadow font-semibold text-gray-900' : 'text-gray-700'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {emptyPlaces.length > 0 && (
                    <label className="flex items-center gap-2 min-h-9 text-sm text-gray-800 cursor-pointer">
                      <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} className="w-4 h-4" />
                      Ver los colegios sin afiliados ({emptyPlaces.length})
                    </label>
                  )}

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setExportOpen((v) => !v)}
                      aria-expanded={exportOpen}
                      disabled={!data || preparing}
                      className="w-full text-sm bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-md px-3 py-1.5"
                    >
                      {preparing ? 'Preparando el Excel de afiliados…' : `Exportar ${exportOpen ? '▲' : '▼'}`}
                    </button>
                    {preparing && (
                      <p role="status" className="mt-1 text-xs text-gray-600">
                        Con muchos afiliados tarda unos segundos. Puedes seguir usando el mapa.
                      </p>
                    )}
                    {exportOpen && (
                      <div className="mt-1 rounded-md border border-gray-200 bg-white shadow-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setExportOpen(false)
                            downloadPlacesExcel(listPlaces, { photos: hasPhotos }).catch((err) => showError('No se pudo exportar', err))
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50"
                        >
                          <span className="block text-sm font-medium text-gray-900">Excel de puestos</span>
                          <span className="block text-xs text-gray-600">Un puesto por fila · {listPlaces.length} con los filtros de ahora</span>
                        </button>
                        <button type="button" onClick={exportExcel} className="w-full text-left px-3 py-2 border-t border-gray-100 hover:bg-gray-50">
                          <span className="block text-sm font-medium text-gray-900">Excel de afiliados</span>
                          <span className="block text-xs text-gray-600">Un afiliado por fila, con su puesto y mesa</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* En el celular, después de la lista: primero lo que se busca */}
              {hasPhotos && (
                <div className="order-last md:order-none">
                  <RecentUploadsFeed params={params} />
                </div>
              )}

              {loading && <p className="text-sm text-gray-500 text-center">Cargando...</p>}
              {error && <p className="text-sm text-red-600 text-center">{error}</p>}

              {data && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <p className="text-sm font-semibold text-gray-800">
                      {selecting ? `${selected.size.toLocaleString('es-CO')} escogidos` : listLabel}
                    </p>
                    {canCover && listPlaces.length > 0 && (
                      <button
                        type="button"
                        onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                        className="min-h-9 px-3 rounded-md border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50"
                      >
                        {selecting ? 'Cancelar' : 'Seleccionar'}
                      </button>
                    )}
                  </div>
                  {selecting && selected.size < listPlaces.length && (
                    <button
                      type="button"
                      onClick={() => setSelected(new Set(listPlaces.map((p) => p.key)))}
                      className="min-h-9 px-0.5 text-sm font-semibold text-blue-700 hover:underline"
                    >
                      {listPlaces.length > shownPlaces.length
                        ? `Seleccionar los ${listPlaces.length.toLocaleString('es-CO')} de la lista`
                        : `Seleccionar los ${listPlaces.length.toLocaleString('es-CO')} que se ven`}
                    </button>
                  )}
                  {shownPlaces.map((place) => (
                    <PlaceRow
                      key={place.key}
                      place={place}
                      color={colorOf(place)}
                      selecting={selecting}
                      selected={selected.has(place.key)}
                      onToggle={() => toggleSelected(place.key)}
                      onOpen={() => openSheet(place)}
                    />
                  ))}
                  <ShowMoreButton remaining={morePlaces} onClick={showMorePlaces} />
                  {listPlaces.length === 0 && !loading && (
                    <p className="text-sm text-gray-500 text-center py-4">
                      {data.places.length === 0 ? 'Ningún afiliado ubicado en el mapa todavía' : 'Ningún puesto coincide con los filtros'}
                    </p>
                  )}
                  {selecting && selected.size > 0 && (
                    <div className="sticky bottom-0 z-10 flex items-center gap-2 rounded-xl bg-gray-900 p-2 pl-4 text-white shadow-lg">
                      <span className="flex-1 text-sm font-semibold">
                        {selected.size.toLocaleString('es-CO')} {selected.size === 1 ? 'puesto' : 'puestos'}
                      </span>
                      <button
                        type="button"
                        onClick={() => coverMany(false)}
                        className="min-h-11 px-3 rounded-lg border border-gray-500 text-sm font-semibold hover:bg-gray-800"
                      >
                        Quitar cubierto
                      </button>
                      <button
                        type="button"
                        onClick={() => coverMany(true)}
                        className="min-h-11 px-3 rounded-lg bg-white text-gray-900 text-sm font-bold hover:bg-gray-100"
                      >
                        Marcar cubiertos
                      </button>
                    </div>
                  )}
                </div>
              )}

              {data && (
                <Legend
                  colorBy={colorBy}
                  grouped={showMunicipalities ? 'municipio' : showLocalities ? 'localidad' : null}
                  places={data.places}
                  showEmpty={showEmpty}
                />
              )}

              {data && data.unlocated.noCensus + data.unlocated.noCoordinates > 0 && (
                <div id="map-unlocated" className="bg-white rounded-lg shadow">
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
                        title="Su puesto no está en el mapa"
                        titleClass="text-amber-700"
                        help="Puestos sin ubicar o que la carga inicial dejó solo por la calle (podrían salir lejos de donde quedan). Se ponen en Transporte › Puestos de votación."
                        render={(a) => (
                          <>
                            <PersonLink cedula={a.cedula}>
                              {titleCaseName(`${a?.firstName ?? ''} ${a?.lastName ?? ''}`)}
                            </PersonLink>{' '}
                            <span className="text-gray-400">
                              · {a.place?.name}, {a.place?.municipality} · mesa {a.mesa ?? '—'}
                              {a.place?.approximate && ' · solo la calle'}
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
                              {titleCaseName(`${a?.firstName ?? ''} ${a?.lastName ?? ''}`)}
                            </PersonLink>{' '}
                            <span className="text-gray-400">· {a.cedula}</span>
                          </>
                        )}
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </aside>

        {/* Mapa — en celular, con toda la pantalla cuando se escoge «Mapa» */}
        <div
          className={`${phoneView === 'map' ? 'block' : 'hidden'} md:block relative flex-1 min-h-0 md:min-h-[420px] rounded-lg overflow-hidden shadow bg-white`}
        >
          <MapContainer center={BARRANQUILLA} zoom={12} className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {data && <FitAll places={data.places} fitKey={result.key} />}
            <FlyTo target={flyTarget} />
            <ZoomWatch onZoom={setZoom} />
            <ResizeOnShow show={phoneView === 'map'} />

            {(showMunicipalities || showLocalities) &&
              bubbles.map((loc) => {
                // El municipio se abre en sus localidades; la localidad, en sus puestos. Con el
                // círculo o con su nombre, que en el celular es lo que más se toca.
                const open = {
                  click: () =>
                    setFlyTarget({
                      lat: loc.lat,
                      lng: loc.lng,
                      at: Date.now(),
                      zoom: showMunicipalities ? MUNICIPALITY_ZOOM + 1 : LOCALITY_ZOOM + 1,
                    }),
                }
                return (
                  <CircleMarker
                    key={loc.name}
                    center={[loc.lat, loc.lng]}
                    radius={radiusFor(loc.count, Math.max(...bubbles.map((l) => l.count)))}
                    pathOptions={{ color: '#004590', fillColor: '#0066cc', fillOpacity: 0.5, weight: 2 }}
                    eventHandlers={open}
                  >
                    <Tooltip direction="top" offset={[0, -6]} permanent interactive eventHandlers={open}>
                      <span className="font-semibold">{cleanLocality(loc.name)}</span> · {loc.count.toLocaleString('es-CO')}
                    </Tooltip>
                  </CircleMarker>
                )
              })}

            {!showLocalities && !showMunicipalities &&
              visiblePlaces.map((place) => {
                const lit = place.key === openKey || place.key === peekKey
                return (
                  <CircleMarker
                    key={`${place.key}-${rendererKey}`}
                    renderer={markerRenderer}
                    center={[place.lat, place.lng]}
                    radius={radiusFor(place.count, maxCount)}
                    pathOptions={{
                      // El relleno lleva el dato; el borde lleva el estado. Oscuro grueso
                      // = ya cubierto; azul = el puesto abierto. Los de solo la calle ya no
                      // llegan al mapa (punto 80).
                      color: lit ? COLOR_OPEN : place.covered ? COLOR_COVERED : '#ffffff',
                      weight: lit ? 4 : place.covered ? 3 : 1.5,
                      fillColor: colorOf(place),
                      fillOpacity: 0.78,
                    }}
                    eventHandlers={{ click: () => onMarker(place) }}
                  >
                    <Tooltip direction="top" offset={[0, -6]}>
                      {place.name}
                    </Tooltip>
                  </CircleMarker>
                )
              })}

            {/* Los colegios sin afiliados: chicos, grises y punteados */}
            {!showLocalities && !showMunicipalities &&
              visibleEmpty.map((place) => {
                const lit = place.key === openKey || place.key === peekKey
                return (
                  <CircleMarker
                    key={`${place.key}-${rendererKey}`}
                    renderer={markerRenderer}
                    center={[place.lat, place.lng]}
                    radius={6}
                    pathOptions={{
                      color: lit ? COLOR_OPEN : place.covered ? COLOR_COVERED : '#8e8e93',
                      weight: lit ? 4 : 2,
                      dashArray: '3 3',
                      fillColor: COLOR_EMPTY,
                      fillOpacity: 0.95,
                    }}
                    eventHandlers={{ click: () => onMarker(place) }}
                  >
                    <Tooltip direction="top" offset={[0, -6]}>
                      {place.name} · sin afiliados
                    </Tooltip>
                  </CircleMarker>
                )
              })}
          </MapContainer>

          {/* Celular: el puesto que se tocó, abajo, sin tapar todo el mapa */}
          {peekPlace && !openPlace && (
            <div className="md:hidden absolute left-2 right-2 bottom-2 z-[800] rounded-2xl bg-white p-4 shadow-xl">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-gray-900 leading-tight">{peekPlace.name}</p>
                  <p className="text-sm text-gray-600 truncate">{placeWhere(peekPlace)}</p>
                  <p className="text-sm text-gray-700 mt-0.5">
                    {peekPlace.empty ? (
                      'Sin afiliados'
                    ) : (
                      <span className="font-semibold text-purple-700">
                        {peekPlace.count} afiliado{peekPlace.count === 1 ? '' : 's'}
                      </span>
                    )}
                    {peekPlace.registeredVoters ? ` · ${peekPlace.coveragePercent} %` : ''}
                    {peekPlace.covered && <span className="font-semibold text-green-700"> · Cubierto</span>}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPeekKey(null)}
                  aria-label="Cerrar"
                  className="shrink-0 w-10 h-10 -mr-2 -mt-2 rounded-full text-gray-500 hover:bg-gray-100"
                >
                  ✕
                </button>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => openSheet(peekPlace)}
                  className="flex-1 min-h-11 rounded-lg bg-blue-700 text-white text-sm font-semibold"
                >
                  Ver ficha
                </button>
                <a
                  href={directionsUrl(peekPlace)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-11 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 flex items-center justify-center"
                >
                  Cómo llegar
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
      {confirmDialog}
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
                {titleCaseName(`${a?.firstName ?? ''} ${a?.lastName ?? ''}`)}
              </PersonLink>
              <span className="block text-gray-400 truncate">
                {a.leader ? `Líder: ${titleCaseName(a.leader.name)} · ` : ''}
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

// Puestos de la lista por vez, y desde cuántos círculos se pintan en un lienzo
const PLACES_STEP = 100
const MANY_MARKERS = 400

// El resumen de arriba: los números filtran la lista y el mapa al tocarlos (punto 55);
// tocarlo otra vez quita el filtro. «Sin censo» y «Puesto sin ubicar» abren la lista de los
// que no se pueden pintar (los puestos solo por la calle cuentan como sin ubicar, punto 80).
function Summary({ summary, covered, cover, onPick }) {
  const n = (value) => value.toLocaleString('es-CO')
  const cells = [
    { kind: 'all', label: 'Ubicados', value: n(summary.located), color: 'text-purple-700' },
    { kind: 'covered', label: 'Cubiertos', value: `${n(covered)}/${n(summary.places)}`, color: 'text-green-700' },
    { kind: 'uncovered', label: 'Sin cubrir', value: n(summary.places - covered), color: 'text-gray-900' },
    { kind: 'unlocated', label: 'Sin censo', value: n(summary.noCensus), color: 'text-red-600' },
    { kind: 'unlocated', label: 'Puesto sin ubicar', value: n(summary.noCoordinates), color: 'text-amber-700' },
  ]
  // Dos filas: los tres de los puestos arriba y los dos de los que no se pintan abajo (con una
  // ciudad grande, «300/1.200» no cabía en cinco columnas)
  return (
    <div className="grid grid-cols-6 gap-1.5">
      {cells.map((c, i) => {
        const active = (c.kind === 'covered' || c.kind === 'uncovered') && cover === c.kind
        return (
          <button
            key={c.label}
            type="button"
            aria-pressed={c.kind === 'covered' || c.kind === 'uncovered' ? active : undefined}
            onClick={() => onPick(c.kind)}
            className={`${i < 3 ? 'col-span-2' : 'col-span-3'} rounded-lg shadow px-1 py-1.5 text-center ${active ? 'bg-blue-50 ring-2 ring-blue-600' : 'bg-white hover:bg-gray-50'}`}
          >
            <p className={`text-base font-bold leading-tight ${c.color}`}>{c.value}</p>
            <p className="text-[11px] text-gray-600 leading-tight">{c.label}</p>
          </button>
        )
      })}
    </div>
  )
}

// Una de las dos listas de "sin ubicar". Pide su página solo cuando se despliega el
// panel, y ofrece traer más — son miles de filas y antes venían todas en la respuesta
// del mapa, se miraran o no.
const UNLOCATED_PAGE = 100

function UnlocatedList({ kind, total, params, title, titleClass, help, render }) {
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
      {help && <p className="mb-1 text-xs text-gray-500">{help}</p>}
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
function Legend({ colorBy, grouped, places, showEmpty }) {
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
      {grouped ? (
        <p className="text-gray-600">
          Vista por {grouped}.{' '}
          <span className="text-gray-400">
            {grouped === 'municipio'
              ? 'Acerca el mapa (o toca un municipio) para ver sus localidades.'
              : 'Acerca el mapa para ver los puestos uno a uno.'}
          </span>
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
            <p>Borde negro grueso: puesto cubierto. Los puestos ubicados solo por la calle no salen: están en «Sin ubicar».</p>
            {showEmpty && <p>Gris punteado: colegio sin afiliados.</p>}
          </div>
        </>
      )}
    </div>
  )
}

// Un puesto en la lista. La franja izquierda repite el color del círculo, para que lista
// y mapa se lean como una sola cosa. Tocarlo abre su ficha (punto 55); escogiendo varios
// para «Cubierto», una casilla.
function PlaceRow({ place, color, selecting, selected, onToggle, onOpen }) {
  const where = placeWhere(place)
  const body = (
    <span className="min-w-0 flex-1">
      <span className={`block text-sm font-medium leading-snug ${place.empty ? 'text-gray-700' : 'text-gray-800'}`}>{place.name}</span>
      {where && <span className="block text-xs text-gray-500">{where}</span>}
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        {place.empty ? (
          <span className="text-gray-600">
            Sin afiliados{place.registeredVoters ? ` · ${place.registeredVoters.toLocaleString('es-CO')} votantes` : ''}
          </span>
        ) : (
          <span className="font-semibold text-purple-700">
            {place.count} afiliado{place.count === 1 ? '' : 's'}
          </span>
        )}
        {!place.empty && place.registeredVoters > 0 && (
          <span className="text-gray-600">
            {place.coveragePercent} % de {place.registeredVoters.toLocaleString('es-CO')} votantes
          </span>
        )}
        {place.covered && <span className="font-semibold text-green-700">Cubierto</span>}
        {place.note && <span className="text-gray-600">Con nota</span>}
      </span>
      {!place.empty && <PhotoProgressLine place={place} />}
    </span>
  )
  const frame = `rounded-lg shadow p-3 border-l-4 ${place.empty ? 'bg-gray-50' : 'bg-white'} ${selected ? 'ring-2 ring-blue-600 bg-blue-50' : ''}`
  if (selecting)
    return (
      <label className={`${frame} flex items-start gap-3 cursor-pointer`} style={{ borderLeftColor: color }}>
        <input type="checkbox" checked={selected} onChange={onToggle} className="mt-0.5 w-5 h-5 shrink-0" aria-label={`Escoger ${place.name}`} />
        {body}
      </label>
    )
  return (
    <button type="button" onClick={onOpen} className={`${frame} w-full text-left flex hover:bg-gray-50`} style={{ borderLeftColor: color }}>
      {body}
    </button>
  )
}

// La comparativa que pidió Jorge: de los afiliados registrados en este puesto,
// cuántos ya tienen foto subida — y de esas, cuántas ya están aprobadas.
function PhotoProgressLine({ place }) {
  const hasPhotos = useCampaignHas('photos')
  if (!place.count || !hasPhotos) return null
  return (
    <span className="block text-[11px] text-gray-500 mt-0.5">
      {place.uploaded} de {place.count} foto{place.count === 1 ? '' : 's'} subida{place.count === 1 ? '' : 's'}
      {place.approved > 0 && ` (${place.approved} aprobada${place.approved === 1 ? '' : 's'})`}
    </span>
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
    <p className="flex items-center justify-center gap-1.5 text-xs text-gray-500" aria-live="polite">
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

// En el celular el mapa se esconde con «Lista»: al volver, que se acomode a su tamaño
function ResizeOnShow({ show }) {
  const map = useMap()
  useEffect(() => {
    if (!show) return
    const id = setTimeout(() => map.invalidateSize(), 0)
    return () => clearTimeout(id)
  }, [show, map])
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
