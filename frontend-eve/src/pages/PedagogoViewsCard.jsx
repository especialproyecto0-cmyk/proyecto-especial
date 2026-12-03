import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import { showError, showInfo } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { VIEWS, VIEW_TEXT, countText, handoutsText, viewCounts } from '../utils/activities.js'

// Pedagogía › Asignaciones (solo el Admin): qué ve cada pedagogo de líderes en su celular
// (punto 64). Desde el punto 87: todos empiezan en «Solo Visitas»; se cambian uno por uno o
// varios de una vez (casillas y «Que vean: …»); el conteo de cada opción sirve de filtro; y la
// columna «Le repartiste» dice en qué actividades para coordinadores le repartieron coordinadores
// (esas le salen aunque tenga «Solo Visitas»).
const FILTERS = [
  ['all', 'Todos'],
  ['visits', VIEW_TEXT.visits],
  ['both', VIEW_TEXT.both],
  ['activities', VIEW_TEXT.activities],
]

export default function PedagogoViewsCard() {
  const [rows, setRows] = useState(null)
  const [saving, setSaving] = useState(null)
  const [filter, setFilter] = useState('all')
  const [picked, setPicked] = useState(() => new Set())
  const [bulkView, setBulkView] = useState('both')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .get('/activities/pedagogos')
      .then((r) => setRows(r.data ?? []))
      .catch(() => setRows([]))
  }, [])

  const counts = useMemo(() => viewCounts(rows), [rows])
  const shown = useMemo(() => (rows ?? []).filter((r) => filter === 'all' || r.view === filter), [rows, filter])
  const allPicked = shown.length > 0 && shown.every((r) => picked.has(r.userId))

  async function change(row, view) {
    setSaving(row.userId)
    try {
      await api.patch(`/activities/pedagogos/${row.userId}/view`, { view })
      setRows((list) => list.map((r) => (r.userId === row.userId ? { ...r, view } : r)))
    } catch (err) {
      showError(`No se pudo cambiar lo que ve ${titleCaseName(row.name ?? '') || 'el pedagogo'}`, err)
    } finally {
      setSaving(null)
    }
  }

  async function changePicked() {
    const userIds = [...picked]
    if (userIds.length === 0) return
    setBusy(true)
    try {
      const r = await api.patch('/activities/pedagogos/views', { userIds, view: bulkView })
      const ids = new Set(userIds)
      setRows((list) => list.map((p) => (ids.has(p.userId) ? { ...p, view: bulkView } : p)))
      setPicked(new Set())
      showInfo(`Listo: ${countText(r.data?.changed ?? userIds.length, 'pedagogo queda', 'pedagogos quedan')} en «${VIEW_TEXT[bulkView]}».`)
    } catch (err) {
      showError('No se pudo cambiar lo que ven los pedagogos', err)
    } finally {
      setBusy(false)
    }
  }

  function pick(userId, on) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(userId)
      else next.delete(userId)
      return next
    })
  }

  if (!rows || rows.length === 0) return null
  return (
    <section aria-label="Qué ve cada pedagogo" className="mt-6 rounded-card bg-surface shadow-card-sm py-4 space-y-3">
      <div className="px-4">
        <p className="text-[16px] font-semibold text-ink">Qué ve cada pedagogo en su celular</p>
        <p className="text-[13px] text-ink-2 mt-0.5">
          Todos empiezan en «Solo Visitas». «Actividades» le sale si tiene «Visitas y Actividades» y hay una abierta para pedagogos, o si le
          repartiste coordinadores en una actividad para coordinadores (esa le sale siempre).
        </p>
      </div>

      <div className="px-4 flex flex-wrap gap-2" role="group" aria-label="Cuáles ver">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => {
              setFilter(id)
              setPicked(new Set())
            }}
            className={`h-10 px-4 rounded-full border text-[14px] ${filter === id ? 'bg-ink text-white border-ink font-semibold' : 'bg-surface border-hairline text-ink'}`}
          >
            {label} {Number(counts[id] ?? 0).toLocaleString('es-CO')}
          </button>
        ))}
      </div>

      {picked.size > 0 ? (
        <div
          role="region"
          aria-label="Cambiar los escogidos"
          className="mx-4 rounded-card-sm bg-ink text-white px-3 py-2.5 flex flex-wrap items-center gap-2"
        >
          <strong className="text-[15px] font-semibold">{picked.size === 1 ? '1 escogido' : `${picked.size} escogidos`}</strong>
          <label className="flex items-center gap-2 text-[14px] text-white/80">
            Que vean:
            <select
              value={bulkView}
              onChange={(e) => setBulkView(e.target.value)}
              aria-label="Qué van a ver los escogidos"
              className="h-10 rounded-card-sm bg-surface px-2 text-[14px] text-ink"
            >
              {VIEWS.map((id) => (
                <option key={id} value={id}>
                  {VIEW_TEXT[id]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={changePicked}
            disabled={busy}
            className="h-10 px-4 rounded-card-sm bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover disabled:opacity-50"
          >
            {busy ? 'Cambiando…' : 'Cambiar'}
          </button>
          <button type="button" onClick={() => setPicked(new Set())} className="h-10 px-2 text-[14px] underline ml-auto">
            Quitar la selección
          </button>
        </div>
      ) : (
        shown.length > 1 && <p className="px-4 text-[13px] text-ink-2">Marca varios (o todos) para cambiarlos de una vez.</p>
      )}

      {shown.length === 0 ? (
        <p className="px-4 text-[14px] text-ink-2">Ninguno con «{VIEW_TEXT[filter]}».</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-[860px] w-full text-[14px]">
            <thead>
              <tr className="border-y border-hairline text-left text-[12px] uppercase tracking-wide text-ink-2">
                <th className="pl-4 pr-1 py-2 w-10">
                  <input
                    type="checkbox"
                    checked={allPicked}
                    onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.userId)) : new Set())}
                    aria-label={filter === 'all' ? 'Escoger a todos' : `Escoger a todos los de «${VIEW_TEXT[filter]}»`}
                    className="w-5 h-5 align-middle"
                  />
                </th>
                <th className="px-2 py-2 font-semibold">Pedagogo</th>
                <th className="px-2 py-2 font-semibold">Coordinadores asignados</th>
                <th className="px-2 py-2 font-semibold">Líderes</th>
                <th className="px-2 py-2 font-semibold">Ve en el celular</th>
                <th className="px-4 py-2 font-semibold">Le repartiste</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const name = titleCaseName(r.name ?? '') || 'Sin nombre'
                return (
                  <tr key={r.userId} className={`border-b border-hairline/60 ${picked.has(r.userId) ? 'bg-accent/5' : ''}`}>
                    <td className="pl-4 pr-1 py-2.5">
                      <input
                        type="checkbox"
                        checked={picked.has(r.userId)}
                        onChange={(e) => pick(r.userId, e.target.checked)}
                        aria-label={`Escoger a ${name}`}
                        className="w-5 h-5 align-middle"
                      />
                    </td>
                    <td className="px-2 py-2.5 font-medium text-ink">
                      {name}
                      {r.suspended && <span className="ml-1 text-[12px] text-ink-2">(suspendida)</span>}
                    </td>
                    <td className="px-2 py-2.5 text-ink-2">
                      {r.coordinators === 0
                        ? 'Ninguno'
                        : `${titleCaseName(r.coordinatorNames)}${r.coordinators > 3 ? ` y ${r.coordinators - 3} más` : ''}`}
                    </td>
                    <td className="px-2 py-2.5">{r.leaders.toLocaleString('es-CO')}</td>
                    <td className="px-2 py-2.5">
                      <select
                        value={r.view}
                        onChange={(e) => change(r, e.target.value)}
                        disabled={saving === r.userId}
                        aria-label={`Qué ve ${name} en el celular`}
                        className="h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink disabled:opacity-60"
                      >
                        {VIEWS.map((id) => (
                          <option key={id} value={id}>
                            {VIEW_TEXT[id]}
                            {id === 'visits' ? ' (como viene)' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-[13px] text-ink-2">{handoutsText(r.handouts)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-4 text-[13px] text-ink-2">
        ¿Alguien que solo registra actividades? Créalo como pedagogo de líderes y déjale «Solo Actividades»: no ve las visitas, solo lo que le
        repartas.
      </p>
    </section>
  )
}
