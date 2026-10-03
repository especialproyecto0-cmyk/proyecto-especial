import GroupsPanel from './GroupsPanel.jsx'
import CoordinatorsPanel from './CoordinatorsPanel.jsx'
import LeadersPanel from './LeadersPanel.jsx'
import AffiliatesPanel from './AffiliatesPanel.jsx'

// Este panel se controla desde AFUERA (AdminDashboard), no con estado propio,
// para que el drill-down (Coordinador -> Líder -> Afiliado) pueda cambiar
// de sub-pestaña y de filtro al mismo tiempo desde otro panel
// readOnly (Visor): las tablas se ven igual, cada nombre abre su ficha, pero
// sin "Editar" — antes el Visor abría el formulario de edición y el servidor
// le rechazaba el guardado.
function OrganizationPanel({ subTab, onSelectSubTab, leadersFilter, affiliatesFilter, onViewLeaders, onViewAffiliates, readOnly = false }) {
  const tabs = [
    { id: 'groups', label: 'Grupos' },
    { id: 'coordinators', label: 'Coordinadores' },
    { id: 'leaders', label: 'Líderes' },
    { id: 'affiliates', label: 'Afiliados' },
  ]

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Organización</h2>
      <p className="text-sm text-gray-600 mb-4">Grupos, Coordinadores, Líderes y Afiliados — toda tu jerarquía en un solo lugar.</p>

      <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onSelectSubTab(tab.id)}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              subTab === tab.id ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'groups' && <GroupsPanel readOnly={readOnly} />}
      {subTab === 'coordinators' && <CoordinatorsPanel onViewLeaders={onViewLeaders} readOnly={readOnly} />}
      {subTab === 'leaders' && <LeadersPanel initialCoordinatorFilter={leadersFilter} onViewAffiliates={onViewAffiliates} readOnly={readOnly} />}
      {subTab === 'affiliates' && <AffiliatesPanel initialLeaderFilter={affiliatesFilter} readOnly={readOnly} />}
    </div>
  )
}

export default OrganizationPanel