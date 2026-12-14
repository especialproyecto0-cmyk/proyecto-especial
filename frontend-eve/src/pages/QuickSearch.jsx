import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { navigate } from '../hooks/useHashRoute.js'
import { pathForScreen } from '../utils/hashRoute.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { titleCaseName } from '../utils/homeSummary.js'

const ROLE_LABEL = { coordinator: 'Coordinador', leader: 'Líder', affiliate: 'Afiliado', person: 'Sin rol' }
const MAX_SHOWN = 8

// La línea de "a quién pertenece" de cada resultado, para distinguir dos
// personas con el mismo nombre sin tener que abrir la ficha.
function chainOf(result) {
  if (result.type === 'coordinator') return result.groupName ?? 'Sin grupo'
  if (result.type === 'leader') return `Coord. ${titleCaseName(result.coordinatorName)}`
  if (result.type === 'affiliate') return `Líder ${titleCaseName(result.leaderName)}`
  return ''
}

// Buscador fijo arriba de todas las pantallas (Admin, Supervisor, Visor):
// cédula, nombre, celular… → elegir un resultado abre su ficha encima de lo
// que estés viendo, sin cambiar de pantalla. Enter lleva a "Buscar" con la
// lista completa. Antes había que ir al menú "Buscar" cada vez.
function QuickSearch() {
  const personDetail = usePersonDetail()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const boxRef = useRef(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      Promise.resolve().then(() => setResults(null))
      return
    }
    let cancelled = false
    const id = setTimeout(() => {
      api
        .get('/lookup/search', { params: { q: trimmed } })
        .then((res) => {
          if (cancelled) return
          setResults(res.data)
          setHighlight(0)
        })
        .catch(() => !cancelled && setResults([]))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [query])

  useEffect(() => {
    function onClickOutside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const shown = (results ?? []).slice(0, MAX_SHOWN)

  function choose(result) {
    personDetail?.openPerson(result.person.cedula)
    setOpen(false)
    setQuery('')
  }

  function seeAll() {
    navigate({ path: pathForScreen('search'), query: { q: query.trim() } })
    setOpen(false)
    setQuery('') // la búsqueda sigue en la página de Buscar
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((h) => Math.min(h + 1, shown.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => Math.max(h - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (shown[highlight]) choose(shown[highlight])
      else if (query.trim().length >= 2) seeAll()
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={boxRef} className="relative w-full max-w-md">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="w-4 h-4 text-ink-2 absolute left-3 top-1/2 -translate-y-1/2">
        <circle cx="11" cy="11" r="7" />
        <path strokeLinecap="round" d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Buscar persona por cédula, nombre o celular…"
        aria-label="Buscar persona"
        className="w-full border border-hairline rounded-card-sm pl-9 pr-3 py-1.5 text-sm text-ink bg-field placeholder:text-ink-2/80 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {open && results !== null && (
        <div className="absolute z-[1000] mt-1 w-full bg-surface border border-hairline rounded-card-sm shadow-card overflow-hidden">
          {shown.length === 0 ? (
            <p className="px-3 py-2 text-sm text-gray-400">No se encontró nada con eso.</p>
          ) : (
            <ul role="listbox">
              {shown.map((r, i) => (
                <li key={`${r.type}-${r.person.cedula}`} role="option" aria-selected={i === highlight}>
                  <button
                    type="button"
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => choose(r)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 ${i === highlight ? 'bg-purple-50' : ''}`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm text-gray-800 truncate">{titleCaseName(fullName(r.person))}</span>
                      <span className="block text-xs text-gray-400 truncate">
                        CC {r.person.cedula}
                        {chainOf(r) && ` · ${chainOf(r)}`}
                      </span>
                    </span>
                    <span className="text-[11px] text-purple-700 bg-purple-50 rounded-full px-2 py-0.5 shrink-0">{ROLE_LABEL[r.type]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={seeAll} className="w-full text-left px-3 py-2 text-xs text-purple-700 border-t border-gray-100 hover:bg-gray-50">
            Ver todos los resultados en Buscar ↵
          </button>
        </div>
      )}
    </div>
  )
}

export default QuickSearch
