import { useState, useEffect, useRef } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { PersonSearchList } from './pedagogyShared.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { sinceText } from '../utils/sinceText.js'
import { titleCaseName } from '../utils/homeSummary.js'

const BARRANQUILLA = [10.98, -74.8]
const ONLINE_COLOR = '#22c55e' // verde — mismo criterio que CredentialsPanel.jsx
const OFFLINE_COLOR = '#9ca3af' // gris — igual
const SELECTED_RING_COLOR = '#0066cc' // azul de la marca, para no confundirse con el verde de "en línea"
const LOCATIONS_POLL_MS = 20_000
const ONLINE_THRESHOLD_MS = 90_000 // mismo umbral que CredentialsPanel.jsx (heartbeat cada 30s, con margen)

// "Desconectado · última ubicación: ayer a las 6:15 p. m." (antes contaba solo en
// minutos: quien llevaba un mes sin conectarse salía «hace 43200 minutos»)
function offlineText(pedagogo) {
  const when = sinceText(pedagogo.locationUpdatedAt)
  return when ? `Desconectado · última ubicación: ${when}` : 'Desconectado'
}

function isOnline(pedagogo) {
  if (!pedagogo.lastSeenAt) return false
  return Date.now() - new Date(pedagogo.lastSeenAt).getTime() < ONLINE_THRESHOLD_MS
}

// Mapa de "dónde está cada Pedagogo ahora" — lo usan tanto Pedagogía de
// Líderes como Pedagogía de Afiliados, apuntando cada una a su propio
// endpoint (mismo componente, distinto rol). Sin rutas ni orden de visita —
// eso es cosa de PedagogyMap.jsx (para "Ver Líderes"), acá es solo "dónde
// está cada quien", con un punto verde si está en línea ahora mismo.
function PedagogoLocationsMap({ endpoint, title = 'Dónde están los Pedagogos ahora' }) {
  const [locations, setLocations] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedCedula, setSelectedCedula] = useState(null)

  const mapRef = useRef(null)
  const markerRefs = useRef({})

  function focus(cedula) {
    setSelectedCedula(cedula)
    const marker = markerRefs.current[cedula]
    const map = mapRef.current
    if (marker && map) {
      map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.6 })
      marker.openPopup()
    }
  }

  function load() {
    api
      .get(endpoint)
      .then((res) => setLocations(res.data))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load solo depende de endpoint
  }, [endpoint])
  useVisibleInterval(load, LOCATIONS_POLL_MS)

  const center = locations[0] ? [locations[0].lat, locations[0].lng] : BARRANQUILLA
  const searchItems = locations.map((p) => ({
    cedula: p.personCedula,
    name: fullName(p.person),
    subtitle: isOnline(p) ? 'En línea' : offlineText(p),
  }))

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">{title}</p>
      <p className="text-xs text-gray-500 mb-3">
        Solo se actualiza mientras el Pedagogo tiene la app abierta y con la pantalla prendida — no es rastreo en
        segundo plano. El punto <span className="text-green-600 font-medium">verde</span> es "en línea ahora", el{' '}
        <span className="text-gray-500 font-medium">gris</span> es desconectado.
      </p>

      {loading ? (
        <p className="text-sm text-gray-500">Cargando...</p>
      ) : locations.length === 0 ? (
        <p className="text-sm text-gray-400">Ningún Pedagogo ha compartido su ubicación todavía.</p>
      ) : (
        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1 h-[420px] rounded-lg overflow-hidden border border-gray-200">
            <MapContainer ref={mapRef} center={center} zoom={12} className="h-full w-full" style={{ minHeight: 420 }}>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {locations.map((p) => {
                const isSelected = selectedCedula === p.personCedula
                const online = isOnline(p)
                return (
                  <CircleMarker
                    key={p.personCedula}
                    ref={(el) => {
                      if (el) markerRefs.current[p.personCedula] = el
                      else delete markerRefs.current[p.personCedula]
                    }}
                    center={[p.lat, p.lng]}
                    radius={isSelected ? 16 : 9}
                    pathOptions={{
                      color: isSelected ? SELECTED_RING_COLOR : '#fff',
                      weight: isSelected ? 5 : 2,
                      fillColor: online ? ONLINE_COLOR : OFFLINE_COLOR,
                      fillOpacity: 0.9,
                    }}
                    eventHandlers={{ click: () => setSelectedCedula(p.personCedula) }}
                  >
                    <Popup>
                      <p className="font-medium text-gray-800 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${online ? 'bg-green-500' : 'bg-gray-400'}`}></span>
                        {titleCaseName(fullName(p.person))}
                      </p>
                      <p className="text-xs text-gray-500">
                        {online ? 'En línea ahora' : offlineText(p)}
                      </p>
                    </Popup>
                  </CircleMarker>
                )
              })}
            </MapContainer>
          </div>
          <div className="md:w-64 shrink-0">
            <p className="text-xs font-medium text-gray-500 mb-2">Buscar Pedagogo</p>
            <PersonSearchList items={searchItems} selectedCedula={selectedCedula} onSelect={focus} />
          </div>
        </div>
      )}
    </div>
  )
}

export default PedagogoLocationsMap
