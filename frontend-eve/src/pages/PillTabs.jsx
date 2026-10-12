import useActiveTabInView from '../hooks/useActiveTabInView.js'

// Pestañas de segundo nivel, en pastillas: van debajo de una barra de SubTabs
// (Pedagogía › Líderes / Afiliados) y se ven distintas a ella para que se note
// cuál manda. Pedagogía de Líderes y de Afiliados usan esta misma fila.
// tabs: [{ id, label, count?, countClass? }] — count > 0 sale entre paréntesis.
// En el celular la fila se desliza de lado, como SubTabs.
function PillTabs({ tabs, active, onSelect }) {
  const rowRef = useActiveTabInView(active)
  return (
    <div ref={rowRef} role="tablist" className="flex gap-2 mb-4 overflow-x-auto pb-1">
      {tabs.map((t) => {
        const on = active === t.id
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onSelect(t.id)}
            className={`shrink-0 whitespace-nowrap min-h-9 px-3.5 py-1.5 rounded-full border text-sm transition-colors ${
              on
                ? 'bg-accent border-accent text-white font-medium'
                : 'bg-surface border-hairline text-ink-2 hover:text-ink hover:border-accent/50'
            }`}
          >
            {t.label}
            {t.count > 0 && <span className={`ml-1 ${on ? 'text-white/90' : (t.countClass ?? '')}`}>({t.count})</span>}
          </button>
        )
      })}
    </div>
  )
}

export default PillTabs
