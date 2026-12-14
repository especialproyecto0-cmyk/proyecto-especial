import { useState, useEffect, useMemo, useRef } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'
import { fullName, isApproximate, PRECISION_LABELS } from '../utils/pedagogyUtils.js'
import { StatusBadge, CoordinatorFilter, PersonSearchList } from './pedagogyShared.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const STATUS_COLOR = { ok: '#16a34a', revisit: '#ca8a04', flagged: '#dc2626' }
const NO_STATUS_COLOR = '#9ca3af'
const MY_LOCATION_COLOR = '#2563eb'
const SELECTED_RING_COLOR = '#22c55e'
// Google solo encontró la calle, el barrio o la ciudad: borde naranja punteado (punto 81)
const APPROXIMATE_RING_COLOR = '#e85d04'

const BARRANQUILLA = [10.98, -74.8]

function colorFor(leader) {
  return STATUS_COLOR[leader.pedagogyStatus] ?? NO_STATUS_COLOR
}

// Distancia aproximada en línea recta — de sobra para ordenar visitas dentro
// de una ciudad, no hace falta la precisión de una fórmula geodésica real.
function roughDistance(a, b) {
  return Math.hypot(a.lat - b.lat, a.lng - b.lng)
}

// Orden sugerido de visita: "al más cercano primero" arrancando desde el
// punto de partida — no es la ruta óptima perfecta (eso es un problema
// difícil de verdad), pero para un puñado de paradas en la misma zona da un
// recorrido razonable sin tener que pagar ni montar un servicio de rutas.
function nearestNeighborOrder(start, points) {
  const remaining = [...points]
  const ordered = []
  let current = start

  while (remaining.length > 0) {
    let nearestIndex = 0
    let nearestDist = Infinity
    remaining.forEach((p, i) => {
      const d = roughDistance(current, p)
      if (d < nearestDist) {
        nearestDist = d
        nearestIndex = i
      }
    })
    const [next] = remaining.splice(nearestIndex, 1)
    ordered.push(next)
    current = next
  }

  return ordered
}

function googleMapsUrl(start, stops) {
  const points = start ? [start, ...stops] : stops
  if (points.length < 2) {
    const only = points[0]
    return `https://www.google.com/maps/search/?api=1&query=${only.lat},${only.lng}`
  }
  const origin = points[0]
  const destination = points[points.length - 1]
  const waypoints = points.slice(1, -1)
  let url = `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=driving`
  if (waypoints.length > 0) {
    url += `&waypoints=${waypoints.map((p) => `${p.lat},${p.lng}`).join('|')}`
  }
  return url
}

// Mapa del Pedagogo: dónde están sus líderes (color según el último estado
// de pedagogía) y dónde está él — con un orden sugerido de visita para
// gastar menos gasolina, y un botón que abre esa ruta directo en Google Maps.
// openLabel: el botón de cada punto (el Pedagogo con el historial apagado solo agrega su nota)
// onPlace(leader): «Poner en el mapa» (el Admin), para los que Google no ubicó exactos (punto 81)
function PedagogyMap({
  leaders,
  onOpenLeader,
  onBack,
  useMyLocation = true,
  showSuggestedOrder = true,
  openLabel = 'Ver historial / agregar nota',
  onPlace = null,
}) {
  const [myLocation, setMyLocation] = useState(null)
  const [locationError, setLocationError] = useState(false)
  const [selectedCoordinators, setSelectedCoordinators] = useState([]) // [] = todos
  const [selectedCedula, setSelectedCedula] = useState(null)

  const mapRef = useRef(null)
  const markerRefs = useRef({})

  // Al hacer clic en un líder de la lista, el mapa se mueve hasta su pin,
  // le hace zoom y le abre el globito — para identificar rápido cuál
  // bolita del mapa es cuál persona.
  function focusLeader(cedula) {
    setSelectedCedula(cedula)
    const marker = markerRefs.current[cedula]
    const map = mapRef.current
    if (marker && map) {
      map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.6 })
      marker.openPopup()
    }
  }

  const coordinatorOptions = useMemo(() => {
    const byCedula = new Map()
    leaders.forEach((l) => {
      if (l.coordinator) byCedula.set(l.coordinatorCedula, fullName(l.coordinator.person))
    })
    return Array.from(byCedula, ([cedula, name]) => ({ cedula, name }))
  }, [leaders])

  // Leaflet mide el tamaño de su contenedor una sola vez al montar. Los chips
  // de "Filtrar por Coordinador" (arriba del mapa) pueden ocupar 1 o varias
  // filas según cuántos Coordinadores haya — eso cambia la altura real del
  // mapa DESPUÉS de que Leaflet ya midió, así que sin este aviso "mandaba
  // para otro lado" al hacer flyTo (las coordenadas de pantalla quedaban mal
  // calculadas). Con un solo Coordinador no hay chips, por eso no se notaba.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const id = setTimeout(() => map.invalidateSize(), 0)
    return () => clearTimeout(id)
  }, [coordinatorOptions.length, selectedCoordinators])

  function toggleCoordinator(cedula) {
    setSelectedCoordinators((prev) => (prev.includes(cedula) ? prev.filter((c) => c !== cedula) : [...prev, cedula]))
  }

  const filteredLeaders = useMemo(() => {
    if (selectedCoordinators.length === 0) return leaders
    return leaders.filter((l) => selectedCoordinators.includes(l.coordinatorCedula))
  }, [leaders, selectedCoordinators])

  useEffect(() => {
    // El Admin ve este mismo mapa para consultar dónde están los líderes, no
    // para ir a visitarlos — pedirle su ubicación no aporta nada, y en un
    // computador de escritorio (sin GPS) el navegador suele calcularla por
    // IP, que a veces da un resultado disparatado (a decenas de km de
    // distancia) y terminaba usándose como centro del mapa y punto de
    // partida del orden sugerido.
    if (!useMyLocation) return

    function handleSuccess(position) {
      setMyLocation({ lat: position.coords.latitude, lng: position.coords.longitude })
    }
    function handleError() {
      setLocationError(true)
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(handleSuccess, handleError, { maximumAge: 60_000, timeout: 20_000 })
    } else {
      Promise.resolve().then(handleError)
    }
  }, [useMyLocation])

  const locatedLeaders = useMemo(
    () => filteredLeaders.filter((l) => l.person?.lat != null && l.person?.lng != null),
    [filteredLeaders],
  )
  const unlocatedCount = filteredLeaders.length - locatedLeaders.length
  const approximateCount = useMemo(() => locatedLeaders.filter((l) => isApproximate(l.person)).length, [locatedLeaders])

  const suggestedOrder = useMemo(() => {
    if (!showSuggestedOrder) return []
    const points = locatedLeaders.map((l) => ({ leader: l, lat: l.person.lat, lng: l.person.lng }))
    const start = myLocation ?? points[0]
    if (!start) return []
    return nearestNeighborOrder(start, points)
  }, [locatedLeaders, myLocation, showSuggestedOrder])

  const mapsUrl = useMemo(() => {
    if (suggestedOrder.length === 0) return null
    return googleMapsUrl(myLocation, suggestedOrder.map((p) => ({ lat: p.lat, lng: p.lng })))
  }, [suggestedOrder, myLocation])

  // Para el buscador (Admin) — encontrar a alguien puntual sin tener que leer
  // bolita por bolita, cuando hay demasiados líderes para eso.
  const searchItems = useMemo(
    () => locatedLeaders.map((l) => ({ cedula: l.personCedula, name: fullName(l.person), subtitle: l.person.address })),
    [locatedLeaders],
  )

  const center = myLocation ?? (locatedLeaders[0]?.person ? [locatedLeaders[0].person.lat, locatedLeaders[0].person.lng] : BARRANQUILLA)

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {onBack && (
        <button onClick={onBack} className="text-sm text-purple-600 hover:underline mb-3">
          ← Volver a la lista
        </button>
      )}

      <p className="font-medium text-gray-800 mb-1">Mapa de líderes</p>
      <p className="text-xs text-gray-500 mb-3">
        {locatedLeaders.length} ubicado{locatedLeaders.length !== 1 ? 's' : ''} en el mapa
        {unlocatedCount > 0 && ` · ${unlocatedCount} sin dirección geocodificada todavía`}
        {approximateCount > 0 &&
          ` · ${approximateCount === 1 ? '1 aproximado' : `${approximateCount} aproximados`} (borde naranja punteado: Google solo encontró la calle, el barrio o la ciudad${onPlace ? '; ábrelo y toca «Poner en el mapa»' : ''})`}
        {locationError && ' · No se pudo obtener tu ubicación (revisa el permiso de ubicación del navegador)'}
      </p>

      {coordinatorOptions.length > 1 && (
        <div className="mb-3">
          <p className="text-xs text-gray-500 mb-1">Filtrar por Coordinador</p>
          <CoordinatorFilter
            options={coordinatorOptions}
            selected={selectedCoordinators}
            onToggle={toggleCoordinator}
            onClear={() => setSelectedCoordinators([])}
          />
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-4">
        <div className="flex-1 min-h-[360px] rounded-lg overflow-hidden border border-gray-200">
          <MapContainer ref={mapRef} center={center} zoom={13} className="h-full w-full" style={{ minHeight: 360 }}>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            {myLocation && (
              <CircleMarker center={[myLocation.lat, myLocation.lng]} radius={9} pathOptions={{ color: '#fff', weight: 2, fillColor: MY_LOCATION_COLOR, fillOpacity: 1 }}>
                <Popup>Tú estás aquí</Popup>
              </CircleMarker>
            )}

            {locatedLeaders.map((leader) => {
              const isSelected = selectedCedula === leader.personCedula
              const approximate = isApproximate(leader.person)
              const precision = PRECISION_LABELS[leader.person.geoPrecision]
              return (
                <CircleMarker
                  key={leader.personCedula}
                  ref={(el) => {
                    if (el) markerRefs.current[leader.personCedula] = el
                    else delete markerRefs.current[leader.personCedula]
                  }}
                  center={[leader.person.lat, leader.person.lng]}
                  radius={isSelected ? 16 : 9}
                  pathOptions={{
                    color: isSelected ? SELECTED_RING_COLOR : approximate ? APPROXIMATE_RING_COLOR : '#fff',
                    weight: isSelected ? 5 : approximate ? 3 : 2,
                    dashArray: approximate && !isSelected ? '4 3' : undefined,
                    fillColor: colorFor(leader),
                    fillOpacity: approximate ? 0.55 : 0.9,
                  }}
                  eventHandlers={{ click: () => setSelectedCedula(leader.personCedula) }}
                >
                  <Popup>
                    <p className="font-medium text-gray-800 mb-1">{titleCaseName(fullName(leader.person))}</p>
                    <p className="text-xs text-gray-500">{leader.person.address}</p>
                    {leader.person.neighborhood && <p className="text-xs text-gray-500">Barrio {leader.person.neighborhood}</p>}
                    <p className="text-xs text-gray-500 mb-2">{leader.person.phone || 'Sin teléfono'}</p>
                    {precision && (
                      <p className={`text-xs mb-2 ${approximate ? 'text-warn font-medium' : 'text-ink-2'}`}>
                        Ubicación: {precision}
                        {approximate && ' · puede estar lejos de la casa'}
                      </p>
                    )}
                    <StatusBadge status={leader.pedagogyStatus} />
                    <button
                      onClick={() => onOpenLeader(leader)}
                      className="block mt-2 text-xs text-purple-600 hover:underline"
                    >
                      {openLabel}
                    </button>
                    {onPlace && (
                      <button onClick={() => onPlace(leader)} className="block mt-1.5 text-xs font-medium text-purple-600 hover:underline">
                        {approximate ? 'Poner en el mapa' : 'Mover en el mapa'}
                      </button>
                    )}
                  </Popup>
                </CircleMarker>
              )
            })}
          </MapContainer>
        </div>

        <div className="md:w-64 shrink-0">
          {showSuggestedOrder ? (
            <>
              <p className="text-xs font-medium text-gray-500 mb-2">Orden sugerido de visita</p>
              {suggestedOrder.length === 0 ? (
                <p className="text-sm text-gray-400">Ningún líder ubicado todavía.</p>
              ) : (
                <>
                  <ol className="space-y-2 mb-3">
                    {suggestedOrder.map((p, index) => {
                      const isSelected = selectedCedula === p.leader.personCedula
                      return (
                        <li key={p.leader.personCedula}>
                          <button
                            onClick={() => focusLeader(p.leader.personCedula)}
                            className={`w-full flex items-start gap-2 text-sm text-left rounded px-1.5 py-1 -mx-1.5 transition-colors ${
                              isSelected ? 'bg-green-50' : 'hover:bg-gray-50'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 text-xs flex items-center justify-center font-medium shrink-0 mt-0.5">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-gray-700 truncate">{titleCaseName(fullName(p.leader.person))}</p>
                              <p className="text-xs text-gray-400 truncate">{p.leader.person.address}</p>
                              {p.leader.person.neighborhood && (
                                <p className="text-xs text-gray-400 truncate">Barrio {p.leader.person.neighborhood}</p>
                              )}
                              <p className="text-xs text-gray-400 truncate">{p.leader.person.phone || 'Sin teléfono'}</p>
                            </div>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-center bg-purple-600 text-white text-sm px-3 py-2 rounded hover:bg-purple-700"
                  >
                    Abrir ruta en Google Maps
                  </a>
                </>
              )}
            </>
          ) : (
            <>
              <p className="text-xs font-medium text-gray-500 mb-2">Buscar líder</p>
              <PersonSearchList items={searchItems} selectedCedula={selectedCedula} onSelect={focusLeader} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default PedagogyMap
