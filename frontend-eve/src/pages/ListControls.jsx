// Piezas para listas largas en el celular (ver utils/showMore.js).

// Filtros rápidos con su cuenta, en una fila que se desliza de lado en el
// celular en vez de ocupar varios renglones.
// options: [{ id, label, count }]
export function FilterChips({ options, active, onSelect, className = '' }) {
  if (options.length <= 1) return null
  return (
    <div className={`flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 ${className}`}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={active === o.id}
          onClick={() => onSelect(o.id)}
          className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-2 text-sm transition-colors ${
            active === o.id ? 'bg-purple-600 border-purple-600 text-white' : 'bg-surface border-hairline text-ink-2 hover:bg-field'
          }`}
        >
          {o.label} <span className={active === o.id ? 'text-white/75' : 'text-ink-2/70'}>{o.count}</span>
        </button>
      ))}
    </div>
  )
}

// Botón al final de la lista: "Ver más (faltan 80)".
export function ShowMoreButton({ remaining, onClick }) {
  if (remaining <= 0) return null
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full mt-3 py-3 rounded-lg border border-dashed border-hairline text-sm text-purple-700 font-medium hover:bg-purple-50"
    >
      Ver más ({remaining === 1 ? 'falta 1' : `faltan ${remaining.toLocaleString('es-CO')}`})
    </button>
  )
}

// Casilla de un grupo: marcada si están todos, a medias (raya) si solo algunos.
// state: 'all' | 'some' | 'none' (ver utils/leaderSelection.js).
export function TriCheckbox({ state, onChange, label, disabled = false, className = 'accent-purple-600' }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={disabled}
      checked={state === 'all'}
      ref={(el) => {
        if (el) el.indeterminate = state === 'some'
      }}
      onChange={onChange}
      className={`w-4 h-4 shrink-0 ${className}`}
    />
  )
}
