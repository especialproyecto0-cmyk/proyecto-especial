import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import {
  chipsWithCounts,
  COORD_HISTORY_CHIPS,
  DIGITIZER_HISTORY_CHIPS,
  historyParams,
  historyState,
  pageText,
  WHAT_LABELS,
  whenShort,
} from '../utils/activityHistory.js'

// «Historial» de la actividad (junto al calendario, ver CoordinatorActivity y DigitizerActivity): todo
// lo que digitó (y el digitador, lo que verificó), lo más nuevo primero, de a 50, con buscar, filtros y
// desde/hasta. En el computador una tabla; en el celular, tarjetas. base: «/coordinator-access/:c/activity»
// o «/digitizers/:c/activity». mode: 'coordinator' | 'digitizer'.

const field = 'mt-1 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal text-ink'

function ActivityHistory({ base, mode }) {
  const coordinator = mode === 'coordinator'
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('')
  const [by, setBy] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  // La búsqueda espera a que deje de escribir
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(q.trim())
      setOffset(0)
    }, 350)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    let alive = true
    const filters = { q: search, from, to, ...(coordinator ? { state: chip, by } : { kind: chip }) }
    api
      .get(`${base}/history`, { params: historyParams(filters, offset) })
      .then((res) => {
        if (!alive) return
        setData(res.data)
        setError('')
      })
      .catch((err) => alive && setError(isUnreachable(err) ? 'Sin señal: revisa la conexión.' : 'No se pudo cargar el historial.'))
    return () => {
      alive = false
    }
  }, [base, coordinator, search, chip, by, from, to, offset])

  const chips = chipsWithCounts(coordinator ? COORD_HISTORY_CHIPS : DIGITIZER_HISTORY_CHIPS, data?.counts)
  const items = data?.items ?? []
  const page = data?.page ?? 50
  const pick = (setter) => (value) => {
    setter(value)
    setOffset(0)
  }

  return (
    <section aria-label="Historial" className="space-y-3">
      <div
        className={`grid grid-cols-2 gap-3 ${coordinator ? 'sm:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]' : 'sm:grid-cols-[minmax(0,1.6fr)_repeat(2,minmax(0,1fr))]'}`}
      >
        <label className="col-span-2 sm:col-span-1 block text-[12px] font-semibold text-ink-2">
          Buscar
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o cédula" className={field} />
        </label>
        {coordinator && (
          <label className="col-span-2 sm:col-span-1 block text-[12px] font-semibold text-ink-2">
            Lo digitó
            <select value={by} onChange={(e) => pick(setBy)(e.target.value)} className={field}>
              <option value="">Todos</option>
              {(data?.typists ?? []).map((t) => (
                <option key={t.username} value={t.username}>
                  {t.helper || t.leader ? titleCaseName(t.name) : t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-[12px] font-semibold text-ink-2">
          Desde
          <input type="date" value={from} onChange={(e) => pick(setFrom)(e.target.value)} className={field} />
        </label>
        <label className="block text-[12px] font-semibold text-ink-2">
          Hasta
          <input type="date" value={to} onChange={(e) => pick(setTo)(e.target.value)} className={field} />
        </label>
      </div>

      <div
        role="group"
        aria-label={coordinator ? 'Cómo va' : 'Qué hizo'}
        className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible"
      >
        {chips.map(([id, label]) => (
          <button
            key={id || 'todo'}
            type="button"
            aria-pressed={chip === id}
            onClick={() => pick(setChip)(id)}
            className={`shrink-0 min-h-9 px-3.5 rounded-full text-[13px] ${chip === id ? 'bg-accent text-white font-semibold' : 'bg-field text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-[14px] text-bad">
          {error}
        </p>
      )}
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}

      {data && (
        <div className="rounded-card-sm border border-hairline overflow-hidden">
          <div role="table" aria-label="Lo que hizo" className="hidden md:block text-[14px]">
            <div
              role="row"
              className={`grid ${coordinator ? COORD_GRID : DIGIT_GRID} gap-3 px-4 py-2.5 bg-field text-[12px] font-semibold text-ink-2`}
            >
              <span role="columnheader">Cuándo</span>
              <span role="columnheader">Persona</span>
              {coordinator ? (
                <>
                  <span role="columnheader">Líder</span>
                  <span role="columnheader">Lo digitó</span>
                </>
              ) : (
                <>
                  <span role="columnheader">Qué hizo</span>
                  <span role="columnheader">De</span>
                </>
              )}
              <span role="columnheader">Cómo va</span>
              {coordinator && <span role="columnheader">Lo revisó</span>}
            </div>
            {items.map((r) => {
              const st = historyState(mode, r)
              return (
                <div
                  role="row"
                  key={`${r.kind ?? ''}${r.id ?? ''}${r.cedula}${r.at}`}
                  className={`grid ${coordinator ? COORD_GRID : DIGIT_GRID} gap-3 px-4 py-2.5 border-t border-hairline items-center`}
                >
                  <span role="cell" className="text-[13px] text-ink-2">
                    {whenShort(r.at)}
                  </span>
                  <span role="cell" className="min-w-0">
                    <span className="block text-ink break-words">{titleCaseName(r.name)}</span>
                    <span className="block text-[12px] text-ink-2">CC {r.cedula}</span>
                  </span>
                  {coordinator ? (
                    <>
                      <span role="cell" className="text-ink-2 break-words">
                        {titleCaseName(r.leaderName)}
                      </span>
                      <span role="cell" className="text-ink-2 break-words">
                        {r.typedBy ? titleCaseName(r.typedBy) : 'Él'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span role="cell" className="text-ink-2">
                        {WHAT_LABELS[r.what] ?? r.what}
                      </span>
                      <span role="cell" className="text-ink-2 break-words">
                        {r.place ? titleCaseName(r.place) : '—'}
                      </span>
                    </>
                  )}
                  <span role="cell" className="min-w-0">
                    <span className={`inline-block text-[12px] font-semibold rounded-full px-2.5 py-0.5 ${st.className}`}>{st.label}</span>
                    {r.reason && <span className="block text-[12px] text-ink-2 mt-0.5 break-words">{r.reason}</span>}
                  </span>
                  {coordinator && (
                    <span role="cell" className="text-[13px] text-ink-2 break-words">
                      {r.reviewedBy
                        ? `${titleCaseName(r.reviewedBy)}${r.decidedAt ? ` · ${whenShort(r.decidedAt).split(' · ')[0]}` : ''}`
                        : '—'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>

          <ul aria-label="Lo que hizo" className="md:hidden divide-y divide-hairline">
            {items.map((r) => {
              const st = historyState(mode, r)
              return (
                <li key={`${r.kind ?? ''}${r.id ?? ''}${r.cedula}${r.at}`} className="px-3.5 py-3 space-y-1">
                  <div className="flex items-baseline gap-2">
                    <span className="flex-1 min-w-0 text-[15px] font-semibold text-ink break-words">{titleCaseName(r.name)}</span>
                    <span className={`shrink-0 text-[11.5px] font-semibold rounded-full px-2 py-0.5 ${st.className}`}>{st.label}</span>
                  </div>
                  <p className="text-[12.5px] text-ink-2">
                    CC {r.cedula}
                    {coordinator ? ` · líder ${titleCaseName(r.leaderName)}` : ` · ${WHAT_LABELS[r.what] ?? r.what}`}
                    {!coordinator && r.place ? ` · ${titleCaseName(r.place)}` : ''}
                  </p>
                  <p className="text-[12.5px] text-ink-2">
                    {whenShort(r.at)}
                    {coordinator && ` · digitó ${r.typedBy ? titleCaseName(r.typedBy) : 'él'}`}
                  </p>
                  {r.reason && <p className="text-[12.5px] text-ink-2 break-words">{r.reason}</p>}
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-t border-hairline text-[13px] text-ink-2">
            <span className="flex-1 min-w-0">
              {pageText(offset, items.length, data.total)}
              {data.total > 0 ? ' · lo más nuevo primero' : ''}
            </span>
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - page))}
              className="min-h-10 px-3 rounded-card-sm border border-hairline bg-surface text-ink disabled:opacity-40"
            >
              ‹ Anteriores
            </button>
            <button
              type="button"
              disabled={offset + items.length >= data.total}
              onClick={() => setOffset(offset + page)}
              className="min-h-10 px-3 rounded-card-sm border border-hairline bg-surface text-accent disabled:opacity-40"
            >
              Siguientes ›
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

const COORD_GRID = 'grid-cols-[150px_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,1.2fr)_minmax(0,1fr)]'
const DIGIT_GRID = 'grid-cols-[150px_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]'

export default ActivityHistory
