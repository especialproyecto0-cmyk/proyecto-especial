import { useState } from 'react'
import { Circle, CircleMarker, MapContainer, TileLayer, useMapEvents } from 'react-leaflet'
import Sheet from './Sheet.jsx'
import { primaryButton, secondaryButton } from './transportUi.jsx'

// Poner un punto en el mapa: la casa de un afiliado que Google no encontró
// exacta, o un puesto de votación mal ubicado (Transporte › Distancia al puesto,
// punto 44). Se toca el mapa donde queda; tocar otra parte lo mueve. approximate:
// donde lo había puesto Google (el barrio o la calle), en naranja, para orientarse.
// address y search: la dirección que se conoce y «Buscarlo en Google Maps ↗» (no
// cuesta), para mirar dónde queda antes de tocar el mapa.

const BARRANQUILLA = { lat: 10.9685, lng: -74.7813 }

function TapToPlace({ onPlace }) {
  useMapEvents({ click: (e) => onPlace({ lat: e.latlng.lat, lng: e.latlng.lng }) })
  return null
}

export default function MapPointSheet({
  title,
  subtitle,
  start = null,
  approximate = false,
  help,
  note = '',
  saveLabel = 'Guardar el punto',
  address,
  noAddress = 'Sin dirección',
  search = null,
  onSave,
  onClose,
}) {
  const [point, setPoint] = useState(approximate ? null : start)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const center = start ?? BARRANQUILLA

  async function save() {
    if (!point || saving) return
    setSaving(true)
    setError('')
    try {
      await onSave(point)
    } catch (err) {
      setError(err?.response?.data?.message || 'No se pudo guardar el punto')
      setSaving(false)
    }
  }

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose} wide>
      <div className="space-y-3">
        {help && <p className="text-[14px] text-ink-2">{help}</p>}
        {(address !== undefined || search) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card-sm bg-field px-3.5 py-2.5">
            <span className="min-w-0 flex-[1_1_220px] text-[14px] text-ink">
              <span className="block text-[12px] text-ink-2">Dirección</span>
              {address || <span className="text-ink-2">{noAddress}</span>}
            </span>
            {search && (
              <a href={search} target="_blank" rel="noreferrer" className={`${secondaryButton} min-h-10 px-3.5 text-[14px]`}>
                Buscarlo en Google Maps ↗
              </a>
            )}
          </div>
        )}
        <div className="h-[360px] overflow-hidden rounded-card-sm border border-hairline" aria-label="Mapa: toca donde queda">
          <MapContainer center={[center.lat, center.lng]} zoom={start ? 16 : 13} className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {approximate && start && (
              <Circle
                center={[start.lat, start.lng]}
                radius={250}
                pathOptions={{ color: '#D97706', weight: 2, dashArray: '6', fillOpacity: 0.06 }}
              />
            )}
            {point && (
              <CircleMarker
                center={[point.lat, point.lng]}
                radius={10}
                pathOptions={{ color: '#FFFFFF', weight: 3, fillColor: '#0066CC', fillOpacity: 1 }}
              />
            )}
            <TapToPlace onPlace={setPoint} />
          </MapContainer>
        </div>
        <p className="text-[13px] text-ink-2">
          {point ? 'Listo. Si no quedó bien, toca otra parte del mapa para moverlo.' : 'Toca el mapa justo donde queda.'}
          {approximate && start && ' En naranja, donde lo había puesto Google.'}
        </p>
        {note && <p className="text-[13px] text-ink-2">{note}</p>}
        {error && <p className="text-[13px] text-bad">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={!point || saving} className={primaryButton}>
            {saving ? 'Guardando…' : saveLabel}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
