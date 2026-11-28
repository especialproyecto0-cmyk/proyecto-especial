import { useEffect, useState } from 'react'
import { Circle, CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import Sheet from './Sheet.jsx'
import { primaryButton, secondaryButton } from './transportUi.jsx'

// Poner un punto en el mapa: la casa de un afiliado que Google no encontró
// exacta, o un puesto de votación mal ubicado (Transporte › Distancia al puesto,
// punto 44). Se toca el mapa donde queda; tocar otra parte lo mueve. approximate:
// donde lo había puesto Google (el barrio o la calle), en naranja, para orientarse.
// address y search: la dirección que se conoce y «Buscarlo en Google Maps ↗» (no
// cuesta), para mirar dónde queda antes de tocar el mapa. approximateNote: qué es lo
// naranja (en los puestos, lo dejó la carga inicial, no Google). ask: «Preguntarle a
// Google» (los puestos, punto 80): lo que encuentre sale en azul para revisarlo antes de
// guardar; askMissing, lo que se dice si no lo encuentra.

const BARRANQUILLA = { lat: 10.9685, lng: -74.7813 }

function TapToPlace({ onPlace }) {
  useMapEvents({ click: (e) => onPlace({ lat: e.latlng.lat, lng: e.latlng.lng }) })
  return null
}

// Lleva el mapa a lo que encontró Google (no a lo que se toca: eso ya se está viendo)
function GoTo({ point }) {
  const map = useMap()
  useEffect(() => {
    if (point) map.setView([point.lat, point.lng], 17, { animate: false })
  }, [map, point])
  return null
}

export default function MapPointSheet({
  title,
  subtitle,
  start = null,
  approximate = false,
  approximateNote = 'En naranja, donde lo había puesto Google.',
  help,
  note = '',
  saveLabel = 'Guardar el punto',
  address,
  noAddress = 'Sin dirección',
  search = null,
  ask = null,
  askMissing = 'Google no lo encontró exacto. Búscalo con «Buscarlo en Google Maps ↗» y tócalo en el mapa.',
  onSave,
  onClose,
}) {
  const [point, setPoint] = useState(approximate ? null : start)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Lo que respondió Google: 'asking', 'found' (el punto azul es el suyo), 'missing' o null
  const [google, setGoogle] = useState(null)
  const [googlePoint, setGooglePoint] = useState(null)
  const center = start ?? BARRANQUILLA

  function place(p) {
    setPoint(p)
    if (google === 'found' || google === 'missing') setGoogle(null)
  }

  async function askGoogle() {
    if (!ask || google === 'asking') return
    setGoogle('asking')
    setError('')
    try {
      const r = await ask()
      if (r?.point) {
        setPoint(r.point)
        setGooglePoint(r.point)
        setGoogle('found')
      } else if (r?.problem) {
        setGoogle(null)
        setError(r.problem)
      } else setGoogle('missing')
    } catch (err) {
      setGoogle(null)
      setError(err?.response?.data?.message || 'No se pudo preguntarle a Google')
    }
  }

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
            <span className="flex flex-wrap gap-2">
              {ask && (
                <button
                  type="button"
                  onClick={askGoogle}
                  disabled={google === 'asking'}
                  className={`${secondaryButton} min-h-10 px-3.5 text-[14px]`}
                >
                  {google === 'asking' ? 'Preguntando…' : 'Preguntarle a Google'}
                </button>
              )}
              {search && (
                <a href={search} target="_blank" rel="noreferrer" className={`${secondaryButton} min-h-10 px-3.5 text-[14px]`}>
                  Buscarlo en Google Maps ↗
                </a>
              )}
            </span>
          </div>
        )}
        {ask && (!google || google === 'missing') && (
          <p className="text-[12px] text-ink-2">«Preguntarle a Google» usa 1 o 2 de las búsquedas gratis del mes y no guarda nada solo.</p>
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
            <TapToPlace onPlace={place} />
            <GoTo point={googlePoint} />
          </MapContainer>
        </div>
        {google === 'found' ? (
          <p role="status" className="rounded-card-sm bg-accent/10 px-3 py-2 text-[13px] text-ink">
            <b>Google lo ubicó aquí (en azul).</b> Revisa en el mapa que sea la entrada y toca «{saveLabel}». Si no es ahí, toca donde
            queda.
          </p>
        ) : (
          <p className="text-[13px] text-ink-2">
            {point ? 'Listo. Si no quedó bien, toca otra parte del mapa para moverlo.' : 'Toca el mapa justo donde queda.'}
            {approximate && start && ` ${approximateNote}`}
          </p>
        )}
        {google === 'missing' && (
          <p role="status" className="rounded-card-sm bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
            {askMissing}
          </p>
        )}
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
