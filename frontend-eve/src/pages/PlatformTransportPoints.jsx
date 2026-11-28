import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { titleName } from '../utils/transport.js'
import { cityCenter, startingCity } from '../utils/cityCenter.js'
import { Badge, Card, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

const PlatformPointsMap = lazy(() => import('./PlatformPointsMap.jsx'))

// Super Admin › Puntos de transporte (ver docs/adr/0005): los lugares de la
// ciudad a donde llegan los carros el día de elecciones. Sirven a todas las
// campañas de la ciudad; cada una escoge los suyos y no ve lo de las demás.
// Uno que alguna campaña ya usa no se borra: se desactiva.
export default function PlatformTransportPoints() {
  const [q, setQ] = useState('')
  const [city, setCity] = useState('')
  const [active, setActive] = useState('true')
  const [list, setList] = useState(null)
  const [editing, setEditing] = useState(null)
  const [mapOpen, setMapOpen] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(
    (offset = 0) => {
      api
        .get('/platform/transport-points', { params: { q, city, active, offset } })
        .then((r) => setList((prev) => (offset > 0 && prev ? { ...r.data, points: [...prev.points, ...r.data.points] } : r.data)))
        .catch((err) => showError('No se pudieron cargar los puntos', err))
    },
    [q, city, active],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])

  async function toggle(p) {
    if (p.active) {
      const ok = await confirm({
        title: `Desactivar ${p.name}`,
        message:
          'Deja de salir para escoger. Las campañas que ya lo usan lo siguen viendo, con un aviso para pasar sus coordinadores a otro punto.',
        confirmLabel: 'Desactivar',
        danger: true,
      })
      if (!ok) return
    }
    try {
      await api.post(`/platform/transport-points/${p.id}/active`, { active: !p.active })
      load(0)
    } catch (err) {
      showError('No se pudo cambiar', err)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[220px]">
          <h2 className="text-[18px] font-semibold text-ink">Puntos de transporte</h2>
        </div>
        <button type="button" onClick={() => setMapOpen(true)} className={secondaryButton}>
          Ver en el mapa
        </button>
        <button type="button" onClick={() => setEditing({})} className={primaryButton}>
          + Nuevo punto
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, dirección o localidad"
          aria-label="Buscar punto"
          className={`${inputClass} w-full sm:w-80`}
        />
        {list?.cities?.length > 0 && (
          <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Ciudad" className={`${inputClass} w-auto`}>
            <option value="">Todas las ciudades</option>
            {list.cities.map((c) => (
              <option key={c.city} value={c.city}>
                {titleName(c.city)} · {c.count}
              </option>
            ))}
          </select>
        )}
        <select value={active} onChange={(e) => setActive(e.target.value)} aria-label="Cuáles ver" className={`${inputClass} w-auto`}>
          <option value="true">Activos</option>
          <option value="false">Desactivados</option>
          <option value="">Todos</option>
        </select>
      </div>
      <Card>
        {!list ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : list.points.length === 0 ? (
          <p className="text-[14px] text-ink-2">
            {q || city ? 'Ninguno con esa búsqueda.' : 'Todavía no hay puntos. Crea el primero con «+ Nuevo punto».'}
          </p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-[14px]">
              <thead>
                <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                  <th className="px-4 py-2">Punto</th>
                  <th className="px-2 py-2">Dirección</th>
                  <th className="px-2 py-2">Ciudad</th>
                  <th className="px-2 py-2">Mapa</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {list.points.map((p) => (
                  <tr key={p.id} className={`border-t border-hairline ${p.active ? '' : 'text-ink-2'}`}>
                    <td className="px-4 py-2.5">
                      <b className="block">{p.name}</b>
                      <span className="text-[12px] text-ink-2">{p.zone ?? ''}</span>
                    </td>
                    <td className="px-2 py-2.5">{p.address}</td>
                    <td className="px-2 py-2.5">{titleName(p.city)}</td>
                    <td className="px-2 py-2.5">{p.lat !== null ? <Badge tone="ok">Ubicado</Badge> : <Badge>Sin ubicar</Badge>}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <button type="button" onClick={() => setEditing(p)} className="px-1.5 text-[13px] font-semibold text-accent">
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => toggle(p)}
                        className={`px-1.5 text-[13px] font-semibold ${p.active ? 'text-bad' : 'text-accent'}`}
                      >
                        {p.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {list && list.points.length < list.total && (
        <button type="button" onClick={() => load(list.points.length)} className={secondaryButton}>
          Ver más (van {list.points.length} de {list.total})
        </button>
      )}
      {mapOpen && (
        <Suspense fallback={null}>
          <PlatformPointsMap
            filters={{ q, city, active }}
            onClose={() => setMapOpen(false)}
            onEdit={(p) => {
              setMapOpen(false)
              setEditing(p)
            }}
          />
        </Suspense>
      )}
      {editing && (
        <PointForm
          point={editing}
          cities={list?.cities ?? []}
          filterCity={city}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load(0)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

function ClickToPlace({ onPlace }) {
  useMapEvents({ click: (e) => onPlace([e.latlng.lat, e.latlng.lng]) })
  return null
}

// Mientras no haya un punto puesto, el mapa se va a la ciudad que se escribe
function FollowCity({ center, zoom, placed }) {
  const map = useMap()
  const [lat, lng] = center
  useEffect(() => {
    if (!placed) map.setView([lat, lng], zoom, { animate: false })
  }, [map, lat, lng, zoom, placed])
  return null
}

function PointForm({ point, cities, filterCity, onClose, onSaved }) {
  const [form, setForm] = useState({
    city: titleName(point.city || startingCity(filterCity, cities)),
    name: point.name ?? '',
    address: point.address ?? '',
    zone: point.zone ?? '',
  })
  const [where, setWhere] = useState(point.lat !== null && point.lat !== undefined ? [point.lat, point.lng] : null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  // Dónde arranca el mapa sin punto: en la ciudad del punto (punto 81, ítem 1)
  const start = cityCenter(form.city, cities)

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const body = { ...form, lat: where?.[0] ?? null, lng: where?.[1] ?? null }
    try {
      if (point.id) await api.patch(`/platform/transport-points/${point.id}`, body)
      else await api.post('/platform/transport-points', body)
      showSuccess(point.id ? 'Se guardó el punto' : `Se creó ${form.name}`)
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar')
      setSaving(false)
    }
  }

  return (
    <Sheet title={point.id ? `Editar ${point.name}` : 'Nuevo punto'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Nombre del punto
            <input
              type="text"
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Parque Las Américas"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Ciudad
            <input type="text" value={form.city} onChange={(e) => set({ city: e.target.value })} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Dirección
            <input
              type="text"
              value={form.address}
              onChange={(e) => set({ address: e.target.value })}
              placeholder="Cra 71D con Cl 6 Sur"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Localidad o barrio (opcional)
            <input
              type="text"
              value={form.zone}
              onChange={(e) => set({ zone: e.target.value })}
              placeholder="Kennedy"
              className={inputClass}
            />
          </label>
        </div>
        <div>
          <p className="mb-1 text-[13px] font-semibold text-ink">
            Ubicación en el mapa (opcional) <span className="font-normal text-ink-2">· toca el mapa donde queda</span>
          </p>
          <div className="h-64 overflow-hidden rounded-card-sm border border-hairline">
            <MapContainer center={where ?? start.center} zoom={where ? 16 : start.zoom} className="h-full w-full">
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <ClickToPlace onPlace={setWhere} />
              <FollowCity center={start.center} zoom={start.zoom} placed={Boolean(where)} />
              {where && (
                <CircleMarker center={where} radius={10} pathOptions={{ color: '#fff', weight: 3, fillColor: '#0066CC', fillOpacity: 1 }} />
              )}
            </MapContainer>
          </div>
          {where && (
            <button type="button" onClick={() => setWhere(null)} className="mt-1 text-[13px] font-semibold text-accent hover:underline">
              Quitar la ubicación
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-card-sm bg-bad/10 px-3 py-2 text-[14px] text-bad">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving ? 'Guardando…' : point.id ? 'Guardar' : 'Crear punto'}
          </button>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
        </div>
      </form>
    </Sheet>
  )
}
