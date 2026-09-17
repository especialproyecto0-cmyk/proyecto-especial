// Pestañas "Lista | Mapa" para los dashboards de Coordinador y Líder
function ViewTabs({ view, onChange }) {
  const tabs = [
    { id: 'list', label: 'Lista' },
    { id: 'map', label: 'Mapa' },
  ]
  return (
    <div className="flex gap-1 mb-4 bg-white rounded-lg shadow p-1 w-fit">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            view === tab.id ? 'bg-purple-600 text-white font-medium' : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export default ViewTabs
