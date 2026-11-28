import { useEffect, useMemo, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { primaryButton, secondaryButton } from './transportUi.jsx'
import { showError } from '../utils/notice.js'
import { directionsUrl, pointAddress, pointMapState, titleName } from '../utils/transport.js'
import { cityCenter } from '../utils/cityCenter.js'

// Transporte › Puntos › «Ver en el mapa» (docs/contexto.md, punto 46): todos los puntos de la
// campaña en un mapa, con su color (encargado, sin encargado, desactivado). Tocar uno muestra
// su tarjeta. Opcional: los demás puntos de la ciudad que la campaña no usa, para escoger.

const COLORS = {
  ok: { fill: '#0066CC', line: '#004590', label: 'Con encargado' },
  noManager: { fill: '#E30000', line: '#9E0000', label: 'Sin encargado' },
  off: { fill: '#8E8E93', line: '#636366', label: 'Desactivado' },
  other: { fill: '#FFFFFF', line: '#8E8E93', label: 'De la ciudad (no los usa la campaña)' },
}
const located = (p) => p && p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined

// Encuadra todos los puntos cuando cambia cuántos hay (usar uno solo le cambia el color: no se mueve).
// Sin animación: si la ventana se cierra a mitad de una animación, Leaflet falla.
function FitAll({ spots }) {
  const map = useMap()
  useEffect(() => {
    if (spots.length >= 2)
      map.fitBounds(
        spots.map((s) => [s.lat, s.lng]),
        { padding: [40, 40], maxZoom: 15, animate: false },
      )
    else if (spots.length === 1) map.setView([spots[0].lat, spots[0].lng], 15, { animate: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots.length])
  return null
}

// Los puntos de esas ciudades que la campaña no usa (de a 100, hasta 500)
async function loadOthers(cities) {
  const out = []
  for (const city of cities) {
    for (let offset = 0; offset < 500; offset += 100) {
      const r = await api.get('/transport/plan/available-points', { params: { city, offset } })
      out.push(...r.data.points.filter((p) => !p.used))
      if (offset + r.data.points.length >= (r.data.total ?? 0) || r.data.points.length === 0) break
    }
  }
  return out
}

function SpotCard({ spot, readOnly, onOpenPoint, onUse, using }) {
  const url = directionsUrl(spot.point)
  const plan = spot.plan
  return (
    <section aria-label="Punto escogido" className="space-y-2 rounded-card-sm border border-hairline p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-[1_1_240px]">
          <b className="block text-[15px] text-ink">{spot.point.name}</b>
          <span className="block text-[13px] text-ink-2">{pointAddress(spot.point) || 'Sin dirección'}</span>
          {plan && (
            <span className="block text-[13px] text-ink-2">{plan.deadline ? `Hora límite ${plan.deadline}` : 'Sin hora límite'}</span>
          )}
        </div>
        {plan && (
          <span className="text-right">
            <b className="block font-display text-[22px] leading-none">{plan.cars}</b>
            <span className="text-[12px] text-ink-2">carros</span>
          </span>
        )}
      </div>
      {plan ? (
        <>
          <p className={`text-[13px] ${plan.managerName ? 'text-ink' : 'font-semibold text-bad'}`}>
            {plan.managerName ? `Encargado: ${titleName(plan.managerName)}` : 'Sin encargado'}
            {plan.point && !plan.point.active && <span className="font-semibold text-[#8A4B00]"> · desactivado por el Super Admin</span>}
          </p>
          <p className="text-[13px] text-ink-2">
            {plan.coordinators.length
              ? plan.coordinators.map((c) => `${titleName(c.name)} ${c.cars}`).join(' · ')
              : 'Ningún coordinador todavía'}
          </p>
        </>
      ) : (
        <p className="text-[13px] text-ink-2">La campaña no usa este punto.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {plan && (
          <button type="button" onClick={() => onOpenPoint(plan.pointId)} className={`${primaryButton} min-h-10 px-4 text-[14px]`}>
            Abrir el punto
          </button>
        )}
        {!plan && !readOnly && (
          <button
            type="button"
            onClick={() => onUse(spot.point.id)}
            disabled={using}
            className={`${primaryButton} min-h-10 px-4 text-[14px]`}
          >
            {using ? 'Agregando…' : 'Usar este punto'}
          </button>
        )}
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className={`${secondaryButton} min-h-10 px-4 text-[14px]`}>
            Cómo llegar ↗
          </a>
        )}
      </div>
    </section>
  )
}

export default function TransportPointsMap({ plans, readOnly = false, onOpenPoint, onChanged, onClose }) {
  const [showOthers, setShowOthers] = useState(false)
  const [others, setOthers] = useState(null)
  const [selected, setSelected] = useState(null)
  const [using, setUsing] = useState(false)

  const cities = useMemo(() => [...new Set(plans.map((p) => p.point?.city).filter(Boolean))], [plans])
  // Sin puntos ubicados, el mapa arranca en la ciudad de la campaña (o en Barranquilla)
  const start = cityCenter(cities[0])
  useEffect(() => {
    if (!showOthers || others) return
    loadOthers(cities)
      .then(setOthers)
      .catch((err) => {
        showError('No se pudieron cargar los puntos de la ciudad', err)
        setShowOthers(false)
      })
  }, [showOthers, others, cities])

  const mine = plans
    .filter((p) => located(p.point))
    .map((p) => ({ id: `p${p.pointId}`, lat: p.point.lat, lng: p.point.lng, point: p.point, plan: p, state: pointMapState(p) }))
  const extra =
    showOthers && others
      ? others.filter((p) => located(p)).map((p) => ({ id: `o${p.id}`, lat: p.lat, lng: p.lng, point: p, plan: null, state: 'other' }))
      : []
  const spots = [...extra, ...mine]
  const missing = plans.filter((p) => !located(p.point))
  const current = selected ? spots.find((s) => s.id === selected) : null

  async function use(id) {
    setUsing(true)
    try {
      await api.post(`/transport/plan/points/${id}`)
      setOthers((list) => (list ?? []).filter((p) => p.id !== id))
      setSelected(`p${id}`)
      await onChanged()
    } catch (err) {
      showError('No se pudo usar ese punto', err)
    } finally {
      setUsing(false)
    }
  }

  return (
    <Sheet
      title="Puntos en el mapa"
      subtitle={`${plans.length === 1 ? '1 punto' : `${plans.length} puntos`} de la campaña`}
      onClose={onClose}
      xwide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
          {['ok', 'noManager', 'off', ...(showOthers ? ['other'] : [])].map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-3 w-3 rounded-full border-2"
                style={{ background: COLORS[k].fill, borderColor: COLORS[k].line }}
              />
              {COLORS[k].label}
            </span>
          ))}
          {!readOnly && (
            <label className="ml-auto inline-flex min-h-9 cursor-pointer items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={showOthers}
                onChange={(e) => setShowOthers(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Ver también los puntos de la ciudad que no uso
            </label>
          )}
        </div>
        {showOthers && !others && <p className="text-[13px] text-ink-2">Cargando los puntos de la ciudad…</p>}

        <div className="h-[55vh] min-h-[320px] overflow-hidden rounded-card-sm border border-hairline">
          <MapContainer center={start.center} zoom={start.zoom} className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitAll spots={spots} />
            {spots.map((s) => (
              <CircleMarker
                key={s.id}
                center={[s.lat, s.lng]}
                radius={s.state === 'other' ? 7 : 10}
                pathOptions={{
                  color: selected === s.id ? '#1D1D1F' : COLORS[s.state].line,
                  weight: selected === s.id ? 4 : 2,
                  fillColor: COLORS[s.state].fill,
                  fillOpacity: 0.95,
                }}
                eventHandlers={{ click: () => setSelected(s.id) }}
              >
                <Tooltip direction="top" offset={[0, -8]}>
                  {s.point.name}
                </Tooltip>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>

        {current ? (
          <SpotCard spot={current} readOnly={readOnly} onOpenPoint={onOpenPoint} onUse={use} using={using} />
        ) : (
          <p className="text-[13px] text-ink-2">Toca un punto del mapa para ver su dirección, el encargado y los carros.</p>
        )}

        {missing.length > 0 && (
          <p className="rounded-card-sm bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
            Sin ubicación en el mapa: {missing.map((p) => p.point?.name ?? 'Punto').join(', ')}. Pídele al Super Admin que los ubique en
            Puntos de transporte.
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cerrar
          </button>
        </div>
      </div>
    </Sheet>
  )
}
