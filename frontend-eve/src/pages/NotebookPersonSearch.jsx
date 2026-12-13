import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { ROLE_LABEL } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Buscar a alguien de la campaña para «Mi libreta»: para una nota, para la
// lista de una reunión o al pasar lista («De EVE»). kind: 'person' (cualquiera
// con rol), 'coordinator' (con cuántos líderes tiene; sin escribir, los primeros) o
// 'leader' (con cuántos afiliados y su coordinador: «¿Con qué líder quedan?» de Contactos).
// actionLabel: lo que dice el botón de cada uno («Agregar», «Escoger»).
// exclude: cédulas que ya están (salen con «Ya está»). pickPath: la ruta de
// la búsqueda (el Admin, en los filtros de la Libreta del Visor, usa la suya).
export default function NotebookPersonSearch({
  kind = 'person',
  label,
  placeholder,
  exclude,
  onPick,
  autoFocus = false,
  pickPath = '/notebook/pick',
  actionLabel = 'Agregar',
}) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ loading: false, rows: [], error: '', for: null })

  useEffect(() => {
    const q = query.trim()
    if (kind === 'person' && q.length < 2) return
    let cancelled = false
    const timer = setTimeout(() => {
      setState((s) => ({ ...s, loading: true, error: '' }))
      api
        .get(pickPath, { params: { kind, q } })
        .then((res) => !cancelled && setState({ loading: false, rows: res.data.rows, error: '', for: q }))
        .catch(
          () =>
            !cancelled &&
            setState({
              loading: false,
              rows: [],
              error: navigator.onLine === false ? 'Sin señal: para buscar hace falta conexión.' : 'No se pudo buscar. Intenta de nuevo.',
              for: q,
            }),
        )
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, kind, pickPath])

  const q = query.trim()
  const waiting = kind === 'person' && q.length < 2
  const rows = waiting ? [] : state.rows

  return (
    <div>
      <label className="block">
        <span className="block text-[14px] font-medium text-ink mb-1.5">{label}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          className="w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink"
        />
      </label>
      <div aria-live="polite">
        {waiting && <p className="text-[13px] text-ink-2 mt-2">Escribe al menos 2 letras del nombre o la cédula.</p>}
        {!waiting && state.loading && <p className="text-[13px] text-ink-2 mt-2">Buscando…</p>}
        {!waiting && !state.loading && state.error && <p className="text-[13px] text-bad mt-2">{state.error}</p>}
        {!waiting && !state.loading && !state.error && state.for === q && rows.length === 0 && (
          <p className="text-[13px] text-ink-2 mt-2">No encontramos a nadie con «{q}» en la campaña.</p>
        )}
      </div>
      {rows.length > 0 && (
        <ul className="mt-2 border border-hairline rounded-card-sm divide-y divide-hairline max-h-64 overflow-y-auto">
          {rows.map((p) => {
            const already = exclude?.has(p.cedula)
            const detail =
              kind === 'coordinator'
                ? `${p.leaders} ${p.leaders === 1 ? 'líder' : 'líderes'}`
                : kind === 'leader'
                  ? [`${p.affiliates} ${p.affiliates === 1 ? 'afiliado' : 'afiliados'}`, p.coordinatorName ? `Coord. ${titleCaseName(p.coordinatorName)}` : null]
                      .filter(Boolean)
                      .join(' · ')
                  : [ROLE_LABEL[p.role], p.detail].filter(Boolean).join(' · ')
            return (
              <li key={p.cedula}>
                <button
                  type="button"
                  disabled={already}
                  onClick={() => onPick(p)}
                  className="w-full min-h-12 px-3 py-2 flex items-center gap-3 text-left hover:bg-field disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-medium text-ink truncate">{titleCaseName(p.name)}</span>
                    <span className="block text-[13px] text-ink-2 truncate">{detail}</span>
                  </span>
                  <span className={`shrink-0 text-[13px] font-semibold ${already ? 'text-ink-2' : 'text-accent'}`}>
                    {already ? 'Ya está' : actionLabel}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
