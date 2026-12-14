import { useState, useEffect, useRef } from 'react'
import L from 'leaflet'
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { sinceText } from '../utils/sinceText.js'
import { searchMatcher } from '../utils/search.js'
import {
  initialsOf,
  longName,
  isOnline,
  mapLabels,
  sortForList,
  pedagogosText,
  pinHtml,
  pinSize,
  readShowNames,
  saveShowNames,
} from '../utils/pedagogoMap.js'

const BARRANQUILLA = [10.98, -74.8]
const LOCATIONS_POLL_MS = 20_000

// "Desconectado · última ubicación: ayer a las 6:15 p. m." (antes contaba solo en
// minutos: quien llevaba un mes sin conectarse salía «hace 43200 minutos»)
function offlineText(pedagogo) {
  const when = sinceText(pedagogo.locationUpdatedAt)
  return when ? `Desconectado · última ubicación: ${when}` : 'Desconectado'
}

// La bolita: un ícono por combinación (iniciales, nombres, estado, escogido),
// guardado aparte para no rehacer cada bolita en cada recarga de los 20 s.
// El nombre va dentro del mismo ícono (no como letrero aparte de Leaflet):
// así prender o apagar «Ver nombres» es un solo cambio de estilo, también con
// cientos de bolitas en un celular.
const PIN_ICONS = new Map()
function iconFor(pin) {
  const key = `${pin.initials}|${pin.label}|${pin.name}|${pin.online}|${pin.selected}`
  let icon = PIN_ICONS.get(key)
  if (!icon) {
    const size = pinSize(pin.selected)
    const half = size / 2
    icon = L.divIcon({
      className: 'eve-pin-icon',
      html: pinHtml(pin),
      iconSize: [size, size],
      iconAnchor: [half, half],
      popupAnchor: [0, -half],
    })
    PIN_ICONS.set(key, icon)
  }
  return icon
}

// El nombre va a la derecha de la bolita; en la mitad derecha del mapa, a la
// izquierda, para que no se corte contra el borde (sobre todo en el celular).
// Se cambia directo en cada bolita, sin volver a pintar nada.
function placeName(map, marker) {
  const el = marker.getElement()
  if (!el) return
  el.classList.toggle('eve-pin-icon--left', map.latLngToContainerPoint(marker.getLatLng()).x > map.getSize().x / 2)
}

function placeNames(map, markers) {
  for (const marker of Object.values(markers)) placeName(map, marker)
}

// En el celular la lista queda debajo del mapa: al escoger a alguien hay que
// subir hasta el mapa para verlo. En el computador están lado a lado.
function listIsBelowMap() {
  try {
    return window.matchMedia('(max-width: 767px)').matches
  } catch {
    return false
  }
}

// La lista de al lado del mapa (punto 93): todos, primero los que están en
// línea, con el buscador encima. Al tocar uno, el mapa va hasta él.
function PedagogoList({ items, selectedCedula, onSelect }) {
  const [search, setSearch] = useState('')
  const match = searchMatcher(search)
  const shown = match ? items.filter((it) => match(it.name, it.cedula)) : items
  const onlineCount = items.filter((it) => it.online).length

  return (
    <div className="md:w-72 shrink-0 min-w-0 flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-gray-500">
        Buscar pedagogo
        <input
          type="search"
          placeholder="Buscar por nombre..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm text-gray-800 font-normal focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </label>
      <p className="text-xs text-gray-500">
        {pedagogosText(items.length)} · <span className="font-medium text-green-700">{onlineCount} en línea</span>. Toca uno para
        ir a él en el mapa.
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-gray-400">Nadie coincide.</p>
      ) : (
        <ul className="space-y-1.5 md:max-h-[452px] md:overflow-y-auto md:pr-1" aria-label="Pedagogos en el mapa">
          {shown.map((it) => {
            const isSelected = selectedCedula === it.cedula
            return (
              <li key={it.cedula}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelect(it.cedula)}
                  className={`w-full min-h-[48px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    isSelected ? 'border-[#0066cc] bg-blue-50' : 'border-gray-200 bg-white hover:bg-gray-50'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-[30px] h-[30px] shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold text-white ${
                      it.online ? 'bg-green-600' : 'bg-gray-500'
                    }`}
                  >
                    {it.initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-800 break-words">{it.name}</span>
                    <span className={`block text-xs ${it.online ? 'text-green-700' : 'text-gray-500'}`}>{it.status}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// Mapa de "dónde está cada Pedagogo ahora" — lo usan tanto Pedagogía de
// Líderes como Pedagogía de Afiliados (y el Visor), apuntando cada una a su
// propio endpoint (mismo componente, distinto rol). Sin rutas ni orden de
// visita — eso es cosa de PedagogyMap.jsx (para "Ver Líderes"), acá es solo
// "dónde está cada quien". Cada bolita lleva las iniciales y, con «Ver
// nombres», el nombre al lado (punto 93: si son muchos, no se sabía quién era).
function PedagogoLocationsMap({ endpoint, title = 'Dónde están los Pedagogos ahora' }) {
  const [locations, setLocations] = useState([])
  // Cuándo llegó la última lista: «en línea» se cuenta contra esa hora
  const [checkedAt, setCheckedAt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [selectedCedula, setSelectedCedula] = useState(null)
  const [showNames, setShowNames] = useState(readShowNames)

  const mapRef = useRef(null)
  const mapBoxRef = useRef(null)
  const markerRefs = useRef({})

  function focus(cedula) {
    setSelectedCedula(cedula)
    const marker = markerRefs.current[cedula]
    const map = mapRef.current
    if (listIsBelowMap()) mapBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (marker && map) {
      map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.6 })
      marker.openPopup()
    }
  }

  function toggleNames() {
    const next = !showNames
    setShowNames(next)
    saveShowNames(next)
  }

  function load() {
    api
      .get(endpoint)
      .then((res) => {
        setLocations(res.data)
        setCheckedAt(Date.now())
      })
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load solo depende de endpoint
  }, [endpoint])
  useVisibleInterval(load, LOCATIONS_POLL_MS)

  // Cada vez que se mueve el mapa (o cambia una bolita) se acomoda el lado del
  // nombre; las bolitas que van llegando se acomodan solas (add, más abajo)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const place = () => placeNames(map, markerRefs.current)
    place()
    map.on('moveend zoomend resize', place)
    return () => map.off('moveend zoomend resize', place)
  })

  const center = locations[0] ? [locations[0].lat, locations[0].lng] : BARRANQUILLA
  const labels = mapLabels(locations)
  const listItems = sortForList(
    locations.map((p) => {
      const online = isOnline(p, checkedAt)
      return {
        cedula: p.personCedula,
        name: longName(p.person),
        initials: initialsOf(p.person),
        online,
        status: online ? 'En línea ahora' : offlineText(p),
      }
    }),
  )

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="font-medium text-gray-800 mb-1">{title}</p>
          <p className="text-xs text-gray-500">
            Solo se actualiza mientras el Pedagogo tiene la app abierta y con la pantalla prendida — no es rastreo en
            segundo plano. La bolita <span className="text-green-600 font-medium">verde</span> es "en línea ahora"; la{' '}
            <span className="text-gray-500 font-medium">gris</span>, desconectado. Adentro van sus iniciales.
          </p>
        </div>
        {locations.length > 0 && (
          <button
            type="button"
            role="switch"
            aria-checked={showNames}
            onClick={toggleNames}
            className="shrink-0 flex items-center justify-between md:justify-start gap-2.5 min-h-[44px] px-3.5 rounded-xl md:rounded-full border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <span>
              Ver nombres<span className="md:hidden"> en el mapa</span>
            </span>
            <span
              aria-hidden="true"
              className={`shrink-0 w-11 h-6 rounded-full transition-colors relative ${showNames ? 'bg-purple-600' : 'bg-gray-300'}`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${showNames ? 'translate-x-5' : ''}`}
              />
            </span>
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Cargando...</p>
      ) : locations.length === 0 ? (
        <p className="text-sm text-gray-400">Ningún Pedagogo ha compartido su ubicación todavía.</p>
      ) : (
        <div className="flex flex-col md:flex-row gap-4">
          <div
            ref={mapBoxRef}
            className={`flex-1 h-[440px] md:h-[520px] rounded-lg overflow-hidden border border-gray-200 ${showNames ? '' : 'eve-names-off'}`}
          >
            <MapContainer ref={mapRef} center={center} zoom={12} className="h-full w-full" style={{ minHeight: 420 }}>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {locations.map((p) => {
                const isSelected = selectedCedula === p.personCedula
                const online = isOnline(p, checkedAt)
                const fullLabel = longName(p.person)
                return (
                  <Marker
                    key={p.personCedula}
                    ref={(el) => {
                      if (el) markerRefs.current[p.personCedula] = el
                      else delete markerRefs.current[p.personCedula]
                    }}
                    position={[p.lat, p.lng]}
                    icon={iconFor({
                      initials: initialsOf(p.person),
                      label: labels.get(p.personCedula),
                      name: fullLabel,
                      online,
                      selected: isSelected,
                    })}
                    zIndexOffset={isSelected ? 1000 : online ? 500 : 0}
                    riseOnHover
                    eventHandlers={{
                      click: () => setSelectedCedula(p.personCedula),
                      add: (e) => mapRef.current && placeName(mapRef.current, e.target),
                    }}
                  >
                    <Popup>
                      <p className="font-medium text-gray-800 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${online ? 'bg-green-500' : 'bg-gray-400'}`}></span>
                        {fullLabel}
                      </p>
                      <p className="text-xs text-gray-500">
                        {online ? 'En línea ahora' : offlineText(p)}
                      </p>
                    </Popup>
                  </Marker>
                )
              })}
            </MapContainer>
          </div>
          <PedagogoList items={listItems} selectedCedula={selectedCedula} onSelect={focus} />
        </div>
      )}
    </div>
  )
}

export default PedagogoLocationsMap
