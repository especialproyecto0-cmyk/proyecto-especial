import useActiveTabInView from '../hooks/useActiveTabInView.js'

// Pestañas de una pantalla (Organización, Cargas, Pedagogía) — antes cada una
// tenía su propia copia de estos botones.
// tabs: [{ id, label }]
// En el celular van en UNA fila que se desliza de lado (antes se partían en
// dos o tres renglones y empujaban todo hacia abajo). En el computador, si no
// caben (las del Super Admin), pasan al siguiente renglón: ninguna queda escondida.
function SubTabs({ tabs, active, onSelect }) {
  const rowRef = useActiveTabInView(active)
  return (
    <div
      ref={rowRef}
      role="tablist"
      className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit max-w-full overflow-x-auto md:flex-wrap md:overflow-visible"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onSelect(tab.id)}
          className={`shrink-0 whitespace-nowrap text-sm px-4 py-2 md:py-1.5 rounded-md transition-colors ${
            active === tab.id ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export default SubTabs
