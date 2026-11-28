import { useEffect, useMemo, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { Badge, primaryButton, secondaryButton } from './transportUi.jsx'
import { showError } from '../utils/notice.js'
import { directionsUrl, pointAddress, titleName } from '../utils/transport.js'
import { cityCenter } from '../utils/cityCenter.js'

// Super Admin › Puntos de transporte › «Ver en el mapa» (docs/contexto.md, punto 46): todos
// los puntos de la búsqueda de la lista (ciudad, activos o no, el texto), de una vez. Azul los
// activos, gris los desactivados. Tocar uno muestra su tarjeta con «Editar» y «Cómo llegar».
// Los que no tienen ubicación salen aparte, con «Ubicar». Nada de las campañas: ni sus carros
// ni sus encargados (igual que la lista).

const COLORS = {
  on: { fill: '#0066CC', line: '#004590', label: 'Activo' },
  off: { fill: '#8E8E93', line: '#636366', label: 'Desactivado' },
}
const located = (p) => p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined
const n = (value) => (value ?? 0).toLocaleString('es-CO')

// Encuadra todos los puntos cuando llegan (sin animación: si la ventana se cierra a mitad, Leaflet falla)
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

export default function PlatformPointsMap({ filters, onEdit, onClose }) {
  const [data, setData] = useState(null)
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    api
      .get('/platform/transport-points/map', { params: filters })
      .then((r) => setData(r.data))
      .catch((err) => {
        showError('No se pudieron cargar los puntos', err)
        onClose()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const spots = useMemo(() => (data?.points ?? []).filter(located), [data])
  const missing = useMemo(() => (data?.points ?? []).filter((p) => !located(p)), [data])
  const current = selected ? spots.find((p) => p.id === selected) : null
  const where = filters.city ? titleName(filters.city) : 'todas las ciudades'
  // Sin puntos ubicados, el mapa arranca en la ciudad del filtro (o en Barranquilla)
  const start = cityCenter(filters.city)
  const url = current ? directionsUrl(current) : null

  return (
    <Sheet
      title="Puntos en el mapa"
      subtitle={data ? `${data.total === 1 ? '1 punto' : `${n(data.total)} puntos`} · ${where}` : 'Cargando…'}
      onClose={onClose}
      xwide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
          {['on', 'off'].map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-3 w-3 rounded-full border-2"
                style={{ background: COLORS[k].fill, borderColor: COLORS[k].line }}
              />
              {COLORS[k].label}
            </span>
          ))}
          <span className="ml-auto">Los mismos de la lista, con la búsqueda que tengas puesta.</span>
        </div>
        {data && data.total > data.points.length && (
          <p className="rounded-card-sm bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
            Salen los primeros {n(data.points.length)} de {n(data.total)}. Escoge una ciudad para verlos todos.
          </p>
        )}

        <div className="h-[55vh] min-h-[320px] overflow-hidden rounded-card-sm border border-hairline" aria-label="Mapa de los puntos">
          <MapContainer center={start.center} zoom={start.zoom} className="h-full w-full">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitAll spots={spots} />
            {spots.map((p) => {
              const c = p.active ? COLORS.on : COLORS.off
              return (
                <CircleMarker
                  key={p.id}
                  center={[p.lat, p.lng]}
                  radius={9}
                  pathOptions={{
                    color: selected === p.id ? '#1D1D1F' : c.line,
                    weight: selected === p.id ? 4 : 2,
                    fillColor: c.fill,
                    fillOpacity: 0.95,
                  }}
                  eventHandlers={{ click: () => setSelected(p.id) }}
                >
                  <Tooltip direction="top" offset={[0, -8]}>
                    {p.name}
                  </Tooltip>
                </CircleMarker>
              )
            })}
          </MapContainer>
        </div>

        {current ? (
          <section aria-label="Punto escogido" className="space-y-2 rounded-card-sm border border-hairline p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-[1_1_240px]">
                <b className="block text-[15px] text-ink">{current.name}</b>
                <span className="block text-[13px] text-ink-2">{pointAddress(current) || 'Sin dirección'}</span>
                <span className="block text-[13px] text-ink-2">{titleName(current.city)}</span>
              </div>
              {current.active ? <Badge tone="ok">Activo</Badge> : <Badge>Desactivado</Badge>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onEdit(current)} className={`${primaryButton} min-h-10 px-4 text-[14px]`}>
                Editar
              </button>
              {url && (
                <a href={url} target="_blank" rel="noreferrer" className={`${secondaryButton} min-h-10 px-4 text-[14px]`}>
                  Cómo llegar ↗
                </a>
              )}
            </div>
          </section>
        ) : (
          <p className="text-[13px] text-ink-2">
            {data && spots.length === 0
              ? 'Ninguno de estos puntos tiene ubicación todavía.'
              : 'Toca un punto del mapa para ver su dirección.'}
          </p>
        )}

        {missing.length > 0 && (
          <section aria-label="Sin ubicación" className="space-y-2 rounded-card-sm bg-amber-50 p-3">
            <p className="text-[13px] font-semibold text-amber-900">
              Sin ubicación en el mapa ({n(missing.length)}): las campañas no los ven en su mapa hasta que los ubiques.
            </p>
            <ul className="divide-y divide-amber-200">
              {missing.slice(0, 50).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[13px] text-amber-900">
                  <span className="min-w-0">
                    <b>{p.name}</b> · {pointAddress(p) || 'Sin dirección'}
                  </span>
                  <button type="button" onClick={() => onEdit(p)} className={`${secondaryButton} min-h-9 px-3 text-[13px]`}>
                    Ubicar
                  </button>
                </li>
              ))}
            </ul>
            {missing.length > 50 && <p className="text-[12px] text-amber-900">Y {n(missing.length - 50)} más: búscalos en la lista.</p>}
          </section>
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
