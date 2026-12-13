import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { remindStatus, shortDate } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PAGE = 20

// «Ver las 37 notas» de una persona, desde su ficha: con buscador, de a 20
export default function PersonNotesSheet({ cedula, name, onOpen, onClose }) {
  const [q, setQ] = useState('')
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: '' })

  const load = useCallback(
    (offset) => {
      setState((s) => ({ ...s, loading: true }))
      api
        .get(`/notebook/person/${encodeURIComponent(cedula)}/notes`, { params: { search: q.trim(), limit: PAGE, offset } })
        .then((res) =>
          setState((s) => ({
            rows: offset ? [...s.rows, ...res.data.rows] : res.data.rows,
            total: res.data.total,
            loading: false,
            error: '',
          })),
        )
        .catch(() => setState((s) => ({ ...s, loading: false, error: 'No se pudieron cargar las notas.' })))
    },
    [cedula, q],
  )

  useEffect(() => {
    const timer = setTimeout(() => load(0), q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])

  return (
    <Sheet
      title={`Mis notas de ${titleCaseName(name)}`}
      subtitle={`${state.total.toLocaleString('es-CO')} · las más nuevas primero`}
      onClose={onClose}
      overFicha
      wide
    >
      <label className="block">
        <span className="sr-only">Buscar en las notas</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar en lo que anotaste"
          className="w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink"
        />
      </label>
      {state.error && <p className="mt-2 text-[14px] text-bad">{state.error}</p>}
      {!state.loading && !state.error && state.rows.length === 0 && (
        <p className="mt-3 text-[14px] text-ink-2">{q.trim() ? `Ninguna nota con «${q.trim()}».` : 'No hay notas.'}</p>
      )}
      <ul className="mt-3 space-y-2">
        {state.rows.map((n) => {
          const remind = remindStatus(n)
          return (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => onOpen(n)}
                className="w-full text-left rounded-card-sm bg-field px-3 py-2.5 hover:bg-hairline/40"
              >
                <span className="block text-[14px] leading-snug text-ink whitespace-pre-line">{n.text}</span>
                <span className="block text-[12px] text-ink-2 mt-1">
                  {shortDate(n.createdAt)}
                  {remind && (
                    <span className={`ml-2 font-semibold ${remind.tone === 'later' ? 'text-ink-2' : 'text-warn'}`}>{remind.text}</span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {state.rows.length < state.total && (
        <button
          type="button"
          onClick={() => load(state.rows.length)}
          disabled={state.loading}
          className="mt-3 w-full min-h-11 rounded-card-sm bg-field text-[14px] font-semibold text-accent"
        >
          {state.loading ? 'Cargando…' : `Ver más (van ${state.rows.length} de ${state.total})`}
        </button>
      )}
    </Sheet>
  )
}
