// Pestañas de una pantalla (Organización, Cargas, Pedagogía) — antes cada una
// tenía su propia copia de estos botones.
// tabs: [{ id, label }]
function SubTabs({ tabs, active, onSelect }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit max-w-full">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onSelect(tab.id)}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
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
