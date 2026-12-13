import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import NotebookFace from './NotebookFace.jsx'
import useNotebookFaces from '../hooks/useNotebookFaces.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { leaderAttendanceText, shortDate } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PAGE = 30

// En la ficha del coordinador: «Sus líderes en tus reuniones». Cuántos han ido
// al menos a una y cuántos nunca; botones Todos · Nunca han ido · Faltan mucho ·
// Más cumplidos; cada líder con su cara, «fue a 5 de 7» y la última vez (cuenta
// las reuniones donde estaba en la lista). El servidor lo cuenta en una consulta;
// aquí llega de a 30. Tocar un líder abre su ficha.
export default function PersonLeadersAttendance({ cedula, summary }) {
  const ficha = usePersonDetail()
  const [filter, setFilter] = useState(summary.never > 0 ? 'never' : 'all')
  const [q, setQ] = useState('')
  const [state, setState] = useState({ rows: [], total: 0, counts: null, loading: true, error: '' })

  const load = useCallback(
    (offset) => {
      setState((s) => ({ ...s, loading: true }))
      api
        .get(`/notebook/person/${encodeURIComponent(cedula)}/leaders`, { params: { filter, q: q.trim(), limit: PAGE, offset } })
        .then((res) =>
          setState((s) => ({
            rows: offset ? [...s.rows, ...res.data.rows] : res.data.rows,
            total: res.data.total,
            counts: res.data.counts,
            loading: false,
            error: '',
          })),
        )
        .catch(() => setState((s) => ({ ...s, loading: false, error: 'No se pudo cargar la asistencia de sus líderes.' })))
    },
    [cedula, filter, q],
  )

  useEffect(() => {
    const timer = setTimeout(() => load(0), q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])

  const faces = useNotebookFaces(
    state.rows.map((l) => l.cedula),
    navigator.onLine !== false,
  )
  const c = state.counts ?? { all: summary.total, never: summary.never, low: 0, wentAny: summary.wentAny }
  const chips = [
    ['all', 'Todos', c.all],
    ['never', 'Nunca han ido', c.never],
    ['low', 'Faltan mucho', c.low],
    ['top', 'Más cumplidos', null],
  ]

  return (
    <div className="bg-surface rounded-card shadow-card-sm p-4 space-y-3" role="group" aria-label="Sus líderes en tus reuniones">
      <div>
        <h3 className="text-[16px] font-semibold text-ink">Sus líderes en tus reuniones</h3>
        <p className="text-[14px] text-ink-2 mt-0.5">
          De sus {c.all.toLocaleString('es-CO')} líderes: <strong className="text-ink">{c.wentAny.toLocaleString('es-CO')}</strong> han ido
          al menos a una · <strong className={c.never > 0 ? 'text-bad' : 'text-ink'}>{c.never.toLocaleString('es-CO')} nunca</strong>
        </p>
      </div>
      <div role="group" aria-label="Cuáles ver" className="flex gap-1.5 overflow-x-auto pb-1">
        {chips.map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`shrink-0 min-h-9 px-3 rounded-full border text-[13px] ${filter === key ? 'border-accent bg-accent text-white font-semibold' : 'border-hairline bg-surface text-ink'}`}
          >
            {label}
            {n !== null ? ` · ${n.toLocaleString('es-CO')}` : ''}
          </button>
        ))}
      </div>
      {c.all > 8 && (
        <label className="block">
          <span className="sr-only">Buscar líder</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar líder por nombre o cédula"
            className="w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink"
          />
        </label>
      )}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {!state.loading && !state.error && state.rows.length === 0 && (
        <p className="text-[14px] text-ink-2">{q.trim() ? `Ningún líder con «${q.trim()}».` : 'Ninguno con ese filtro.'}</p>
      )}
      <ul className="divide-y divide-hairline">
        {state.rows.map((l) => (
          <li key={l.cedula}>
            <button
              type="button"
              onClick={() => ficha?.openPerson(l.cedula)}
              className="w-full flex items-center gap-3 py-2 text-left hover:bg-field/60"
              aria-label={`${l.name}: ${leaderAttendanceText(l)}. Ver su ficha`}
            >
              <NotebookFace name={l.name} thumb={faces.get(l.cedula)} />
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] font-semibold text-ink truncate">{titleCaseName(l.name)}</span>
                <span className="block text-[12px] text-ink-2">{l.affiliates.toLocaleString('es-CO')} afiliados</span>
              </span>
              <span className="shrink-0 w-[132px] text-right">
                <span className={`block text-[13px] ${l.went ? 'text-ink' : 'text-bad font-semibold'}`}>{leaderAttendanceText(l)}</span>
                <span className="block text-[12px] text-ink-2">{l.lastAt ? `Última: ${shortDate(l.lastAt)}` : '—'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {state.rows.length < state.total && (
        <button
          type="button"
          onClick={() => load(state.rows.length)}
          disabled={state.loading}
          className="w-full min-h-11 rounded-card-sm bg-field text-[14px] font-semibold text-accent"
        >
          {state.loading ? 'Cargando…' : `Ver más (van ${state.rows.length} de ${state.total})`}
        </button>
      )}
      <p className="text-[12px] text-ink-2">Cuenta tus reuniones que ya pasaron donde el líder estaba en la lista.</p>
    </div>
  )
}
