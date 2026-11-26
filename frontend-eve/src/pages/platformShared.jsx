import { useState } from 'react'
import { searchMatcher } from '../utils/search.js'

// Piezas que comparten las pestañas del Super Admin (Campañas, Cruzar, Integrar).

// El usuario del responsable de la campaña, pequeño, debajo o al lado del nombre.
export function ResponsibleUser({ campaign, className = '' }) {
  if (!campaign?.responsible) return null
  return (
    <span className={`text-xs text-gray-400 font-normal ${className}`}>
      usuario <span className="font-mono">{campaign.responsible.username}</span>
    </span>
  )
}

// Elegir UNO de una lista larga (coordinadores, líderes, grupos) escribiendo
// parte del nombre o la cédula. items: [{ value, label, sub }].
// onlyWhenTyping: la lista sale solo al escribir (cuando hay varios en la
// misma pantalla, para que no se llene de listas).
export function SearchPick({ items, value, onChange, placeholder, ariaLabel, onlyWhenTyping = false }) {
  const [search, setSearch] = useState('')
  const selected = items.find((i) => i.value === value)

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 border border-gray-300 rounded px-3 py-2 text-sm bg-gray-50">
        <span className="min-w-0">
          <span className="text-gray-800">{selected.label}</span>
          {selected.sub && <span className="block text-xs text-gray-400">{selected.sub}</span>}
        </span>
        <button type="button" onClick={() => onChange('')} className="text-xs text-purple-600 hover:underline shrink-0">
          Cambiar
        </button>
      </div>
    )
  }

  const q = search.trim()
  const match = searchMatcher(search)
  const matches = (match ? items.filter((i) => match(i.label, i.value)) : items).slice(0, 50)
  const showList = !onlyWhenTyping || q.length > 0
  return (
    <div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-1 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      {showList && (
        <div className="max-h-48 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100">
          {matches.map((i) => (
            <button
              key={i.value}
              type="button"
              onClick={() => {
                onChange(i.value)
                setSearch('')
              }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-purple-50"
            >
              <span className="text-gray-800">{i.label}</span>
              {i.sub && <span className="block text-xs text-gray-400">{i.sub}</span>}
            </button>
          ))}
          {matches.length === 0 && <p className="px-3 py-2 text-xs text-gray-400">Nadie coincide.</p>}
        </div>
      )}
    </div>
  )
}

// La barra fija de abajo de Integrar específico: qué llevas y el botón para seguir.
export function BottomBar({ children }) {
  return (
    <div className="sticky bottom-3 z-10 bg-gray-800 text-white rounded-xl px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3 text-sm">
      {children}
    </div>
  )
}
