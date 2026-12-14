import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import PersonLink from './PersonLink.jsx'
import useHashRoute from '../hooks/useHashRoute.js'
import BirthdayCalendar from './BirthdayCalendar.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const ROLE_BADGE = {
  coordinator: { label: 'Coordinador', className: 'bg-purple-100 text-purple-700' },
  leader: { label: 'Líder', className: 'bg-blue-100 text-blue-700' },
  affiliate: { label: 'Afiliado', className: 'bg-green-100 text-green-700' },
  person: { label: 'Sin rol asignado', className: 'bg-gray-100 text-gray-600' },
}

function ResultCard({ result }) {
  const badge = ROLE_BADGE[result.type]
  const p = result.person
  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <div className="flex items-center justify-between mb-1 gap-2">
        <PersonLink cedula={p.cedula} className="font-medium">
          {titleCaseName(fullName(p))}
        </PersonLink>
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${badge.className}`}>{badge.label}</span>
      </div>
      <p className="text-xs text-gray-400 mb-2">
        CC {p.cedula}
        {p.phone && (
          <>
            {' — Tel: '}
            <a href={`tel:${p.phone}`} className="text-purple-600 font-medium hover:underline">
              {p.phone}
            </a>
          </>
        )}
        {p.address && ` — ${p.address}`}
        {p.neighborhood && ` (${p.neighborhood})`}
      </p>

      {result.type === 'coordinator' && (
        <p className="text-sm text-gray-600">
          Grupo: {result.groupName ?? 'Sin grupo'} — {result.leaderCount} líder(es), {result.affiliateCount} afiliado(s)
        </p>
      )}
      {result.type === 'leader' && (
        <p className="text-sm text-gray-600">
          Coordinador: {titleCaseName(result.coordinatorName)} — Grupo: {result.groupName ?? 'Sin grupo'} — {result.affiliateCount} afiliado(s)
        </p>
      )}
      {result.type === 'affiliate' && (
        <p className="text-sm text-gray-600">
          Líder: {titleCaseName(result.leaderName)} — Coordinador: {titleCaseName(result.coordinatorName)} — Grupo: {result.groupName ?? 'Sin grupo'}
        </p>
      )}
      {result.type === 'person' && (
        <p className="text-sm text-gray-400">No tiene rol asignado en el sistema (ni Afiliado, ni Líder, ni Coordinador).</p>
      )}
    </div>
  )
}

// Buscador por cualquier campo (cédula, nombre, celular, email, dirección,
// barrio) — pensado para "consulta tal número" sin tener que saber de
// antemano si es Afiliado, Líder o Coordinador; el resultado ya trae toda
// la cadena (ver LookupService en el backend).
// initialQuery: lo que se escribió en el buscador de arriba antes de darle
// Enter (llega por la URL, ?q=...) — se vuelve a aplicar si cambia.
function GeneralSearch({ initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery)
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
  if (initialQuery !== prevInitialQuery) {
    setPrevInitialQuery(initialQuery)
    setQuery(initialQuery)
  }
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      Promise.resolve().then(() => {
        setResults([])
        setSearched(false)
      })
      return
    }

    Promise.resolve().then(() => setLoading(true))
    const id = setTimeout(() => {
      api.get('/lookup/search', { params: { q: trimmed } }).then((res) => {
        setResults(res.data)
        setSearched(true)
        setLoading(false)
      })
    }, 350)
    return () => clearTimeout(id)
  }, [query])

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Buscar</p>
      <p className="text-xs text-gray-500 mb-3">
        Por cédula, nombre, celular, email, dirección o barrio — entre Afiliados, Líderes y Coordinadores.
      </p>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Consultar un número de cédula, celular, nombre..."
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {loading && <p className="text-sm text-gray-500">Buscando...</p>}
      {!loading && searched && results.length === 0 && <p className="text-sm text-gray-400">No se encontró nada con eso.</p>}
      {!loading && results.length > 0 && (
        <div className="space-y-2">
          {results.map((r) => (
            <ResultCard key={`${r.type}-${r.person.cedula}`} result={r} />
          ))}
        </div>
      )}
    </div>
  )
}

function ViewerSearchPanel() {
  const route = useHashRoute()
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-800">Buscar y Cumpleaños</h2>
        <p className="text-sm text-gray-500">Consulta cualquier dato de un Afiliado, Líder o Coordinador, y mira quién cumple años.</p>
      </div>

      <GeneralSearch initialQuery={route.query.q ?? ''} />
      {/* Desde el aviso "🎂 Hoy cumplen" de Inicio (?ver=cumpleanos): baja directo a los cumpleaños */}
      <BirthdayCalendar focus={route.query.ver === 'cumpleanos'} />
    </div>
  )
}

export default ViewerSearchPanel
