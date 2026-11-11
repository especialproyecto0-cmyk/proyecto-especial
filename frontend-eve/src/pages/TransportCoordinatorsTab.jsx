import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { titleName } from '../utils/transport.js'
import { Badge, Card, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

const FILTERS = [
  ['all', 'Todos'],
  ['withCars', 'Con carros'],
  ['noPoint', 'Sin punto'],
  ['noCars', 'Sin carros'],
]

// Transporte › Carros por coordinador: el número fijo de carros de cada uno y
// su punto. Lo define la campaña; el coordinador lo ve y no lo cambia.
export default function TransportCoordinatorsTab({ readOnly }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(null)
  const [points, setPoints] = useState([])
  const [editing, setEditing] = useState(null)

  const load = useCallback(
    (offset = 0) => {
      api
        .get('/transport/plan/coordinators', { params: { q, filter, offset } })
        .then((r) =>
          setPage((prev) => (offset > 0 && prev ? { ...r.data, coordinators: [...prev.coordinators, ...r.data.coordinators] } : r.data)),
        )
        .catch((err) => showError('No se pudieron cargar los coordinadores', err))
    },
    [q, filter],
  )
  useEffect(() => {
    const t = setTimeout(() => load(0), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])
  useEffect(() => {
    api
      .get('/transport/plan/overview')
      .then((r) => setPoints(r.data.points.map((p) => ({ id: p.pointId, name: p.point?.name ?? 'Punto' }))))
      .catch(() => setPoints([]))
  }, [])

  const counts = page?.counts
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar coordinador por nombre o cédula"
          aria-label="Buscar coordinador"
          className={`${inputClass} w-full sm:w-96`}
        />
        <div role="group" aria-label="Cuáles ver" className="flex gap-1.5 overflow-x-auto">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${filter === id ? 'bg-accent font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
            >
              {label}
              {counts ? ` · ${counts[id]}` : ''}
            </button>
          ))}
        </div>
        {counts && <span className="ml-auto text-[14px] text-ink-2">{counts.cars.toLocaleString('es-CO')} carros en total</span>}
      </div>

      <Card>
        {!page ? (
          <p className="text-[14px] text-ink-2">Cargando…</p>
        ) : page.coordinators.length === 0 ? (
          <p className="text-[14px] text-ink-2">No hay coordinadores con esa búsqueda.</p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-[14px]">
              <thead>
                <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                  <th className="px-4 py-2">Coordinador</th>
                  <th className="px-2 py-2">Carros (fijo)</th>
                  <th className="px-2 py-2">Punto</th>
                  <th className="px-2 py-2">De confianza</th>
                  <th className="px-2 py-2">La empresa pone</th>
                  {!readOnly && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody>
                {page.coordinators.map((c) => {
                  const noPoint = c.splits.some((s) => !s.pointId)
                  return (
                    <tr
                      key={c.cedula}
                      className={`border-t border-hairline ${noPoint ? 'bg-warn/5' : ''} ${c.cars === 0 ? 'text-ink-2' : ''}`}
                    >
                      <td className="px-4 py-2.5">
                        <b className="block text-ink">{titleName(c.name)}</b>
                        <span className="text-[12px] text-ink-2">{c.leaders === 1 ? '1 líder' : `${c.leaders} líderes`}</span>
                      </td>
                      <td className="px-2 py-2.5 font-display text-[18px] font-semibold">{c.cars}</td>
                      <td className="px-2 py-2.5">
                        {c.splits.length === 0 ? (
                          <span className="text-ink-2">Sin carros</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {c.splits.map((s, i) =>
                              s.pointId ? (
                                <Badge key={i}>
                                  {s.pointName}
                                  {c.splits.length > 1 ? ` · ${s.cars}` : ''}
                                </Badge>
                              ) : (
                                <Badge key={i} tone="warn">
                                  Sin punto · {s.cars}
                                </Badge>
                              ),
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5">{c.cars ? c.trusted : '—'}</td>
                      <td className="px-2 py-2.5 font-semibold">{c.cars ? c.company : '—'}</td>
                      {!readOnly && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setEditing(c)}
                            className="text-[13px] font-semibold text-accent hover:underline"
                            aria-label={`Cambiar los carros de ${titleName(c.name)}`}
                          >
                            Cambiar
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {page && page.coordinators.length < (counts?.[filter] ?? 0) && (
        <button type="button" onClick={() => load(page.coordinators.length)} className={secondaryButton}>
          Ver más (van {page.coordinators.length} de {counts[filter]})
        </button>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <p className="rounded-card-sm bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-2 shadow-card-sm">
          <b className="text-ink">El coordinador lo ve, pero no lo cambia.</b> En su panel le sale su número, su punto y cuántos lleva de
          confianza.
        </p>
        <p className="rounded-card-sm bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-2 shadow-card-sm">
          <b className="text-ink">Dos puntos:</b> si sus líderes están lejos entre sí, «+ Otro punto» reparte su número.
        </p>
        <p className="rounded-card-sm bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-2 shadow-card-sm">
          <b className="text-ink">Si le bajas carros</b> a uno que ya anotó más de confianza que el número nuevo, la app te pregunta antes de
          guardar.
        </p>
      </div>

      {editing && (
        <CarsSheet
          coordinator={editing}
          points={points}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load(0)
          }}
        />
      )}
    </div>
  )
}

// Los carros de un coordinador: en un punto o repartidos en varios
function CarsSheet({ coordinator, points, onClose, onSaved }) {
  const [rows, setRows] = useState(() =>
    coordinator.splits.length
      ? coordinator.splits.map((s) => ({ pointId: s.pointId ?? '', cars: String(s.cars) }))
      : [{ pointId: '', cars: '' }],
  )
  const [saving, setSaving] = useState(false)
  const [confirm, confirmDialog] = useConfirm()
  const total = rows.reduce((s, r) => s + (Number(r.cars) || 0), 0)
  const set = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  async function save(confirmed = false) {
    setSaving(true)
    try {
      const splits = rows
        .filter((r) => Number(r.cars) > 0)
        .map((r) => ({ pointId: r.pointId ? Number(r.pointId) : null, cars: Number(r.cars) }))
      const r = await api.put(`/transport/plan/coordinators/${coordinator.cedula}`, { splits, confirm: confirmed })
      if (r.data.needsConfirm) {
        setSaving(false)
        const ok = await confirm({
          title: `¿Bajarle a ${r.data.cars}?`,
          message: `${titleName(coordinator.name)} ya anotó ${r.data.trusted} carros de confianza, más que el número nuevo. Sus carros de confianza se quedan anotados; habla con él para que quite los que sobran.`,
          confirmLabel: `Dejarle ${r.data.cars}`,
        })
        if (ok) await save(true)
        return
      }
      showSuccess(`${titleName(coordinator.name)}: ${r.data.cars === 1 ? '1 carro' : `${r.data.cars} carros`}`)
      onSaved()
    } catch (err) {
      showError('No se pudo guardar', err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title={titleName(coordinator.name)} subtitle={`${coordinator.trusted} de confianza anotados`} onClose={onClose}>
      <div className="space-y-3">
        {points.length === 0 && (
          <p className="rounded-card-sm bg-warn/10 px-3 py-2 text-[13px] text-ink">
            La campaña todavía no tiene puntos. Escógelos en la pestaña «Puntos».
          </p>
        )}
        {rows.map((r, i) => (
          <div key={i} className="flex items-end gap-2">
            <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-ink">
              {i === 0 ? 'Punto' : 'Otro punto'}
              <select value={r.pointId} onChange={(e) => set(i, { pointId: e.target.value })} className={inputClass}>
                <option value="">Sin punto todavía</option>
                {points.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-24 flex-col gap-1 text-[13px] font-semibold text-ink">
              Carros
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="999"
                value={r.cars}
                onChange={(e) => set(i, { cars: e.target.value })}
                className={inputClass}
              />
            </label>
            {rows.length > 1 && (
              <button
                type="button"
                aria-label="Quitar este punto"
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                className="h-11 w-11 text-[20px] text-ink-2"
              >
                ×
              </button>
            )}
          </div>
        ))}
        {rows.length < 5 && (
          <button
            type="button"
            onClick={() => setRows((rs) => [...rs, { pointId: '', cars: '' }])}
            className="text-[14px] font-semibold text-accent hover:underline"
          >
            + Otro punto
          </button>
        )}
        <p className="text-[14px] text-ink">
          En total: <b>{total === 1 ? '1 carro' : `${total} carros`}</b>
          {total > 0 && ` · la empresa pone ${Math.max(0, total - coordinator.trusted)}`}
        </p>
        <div className="flex gap-2">
          <button type="button" disabled={saving} onClick={() => save(false)} className={primaryButton}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
        </div>
      </div>
      {confirmDialog}
    </Sheet>
  )
}
