import { useState, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'

// El rol Supervisor es un "admin" recortado: Organización, Informes,
// Gráficas, Comparar con otra Base de Datos, Pedagogía (Líderes y Afiliados)
// y Mapa de planeación — nunca Revisión de Fotos, Credenciales, Censo
// Electoral, Cargas ni Configuración (eso sigue siendo solo de Admin). Mismos
// componentes que usa AdminDashboard, en un dashboard aparte para no mezclar
// el menú/roles de ambos.
const OrganizationPanel = lazy(() => import('./OrganizationPanel.jsx'))
const ViewerSearchPanel = lazy(() => import('./ViewerSearchPanel.jsx'))
const ReportsPanel = lazy(() => import('./ReportsPanel.jsx'))
const GraphsPanel = lazy(() => import('./GraphsPanel.jsx'))
const ExternalCrossPanel = lazy(() => import('./ExternalCrossPanel.jsx'))
const PedagogyAdminPanel = lazy(() => import('./PedagogyAdminPanel.jsx'))
const AffiliatePedagogyAdminPanel = lazy(() => import('./AffiliatePedagogyAdminPanel.jsx'))
const MapPlanner = lazy(() => import('./MapPlanner.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

const MENU_ITEMS = [
  { id: 'organization', label: 'Organización' },
  { id: 'search', label: 'Buscar' },
  { id: 'reports', label: 'Informes' },
  { id: 'graphs', label: 'Gráficas' },
  { id: 'externalCross', label: 'Comparar con otra Base de Datos' },
  { id: 'pedagogy', label: 'Pedagogía Líderes' },
  { id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' },
  { id: 'map', label: 'Mapa de planeación' },
]

function SupervisorDashboard({ user, onLogout }) {
  useHeartbeat()

  const [activeItem, setActiveItem] = useState('organization')
  const [orgSubTab, setOrgSubTab] = useState('groups')
  const [leadersFilter, setLeadersFilter] = useState(null)
  const [affiliatesFilter, setAffiliatesFilter] = useState(null)

  function goToLeaders(coordinatorCedula) {
    setLeadersFilter(coordinatorCedula)
    setOrgSubTab('leaders')
    setActiveItem('organization')
  }

  function goToAffiliates(leaderCedula) {
    setAffiliatesFilter(leaderCedula)
    setOrgSubTab('affiliates')
    setActiveItem('organization')
  }

  function handleSelectOrgSubTab(subTab) {
    if (subTab === 'leaders') setLeadersFilter(null)
    if (subTab === 'affiliates') setAffiliatesFilter(null)
    setOrgSubTab(subTab)
  }

  return (
    <AdminLayout items={MENU_ITEMS} activeItem={activeItem} onSelectItem={setActiveItem} user={user} onLogout={onLogout}>
      <PersonDetailProvider>
        <Suspense fallback={<PanelFallback />}>
          {activeItem === 'search' && <ViewerSearchPanel />}

          {activeItem === 'organization' && (
            <OrganizationPanel
              subTab={orgSubTab}
              onSelectSubTab={handleSelectOrgSubTab}
              leadersFilter={leadersFilter}
              affiliatesFilter={affiliatesFilter}
              onViewLeaders={goToLeaders}
              onViewAffiliates={goToAffiliates}
            />
          )}

          {activeItem === 'reports' && <ReportsPanel hideReportIds={['credentials']} />}

          {activeItem === 'graphs' && <GraphsPanel />}

          {activeItem === 'externalCross' && <ExternalCrossPanel />}

          {activeItem === 'pedagogy' && <PedagogyAdminPanel />}

          {activeItem === 'affiliatePedagogy' && <AffiliatePedagogyAdminPanel canDeleteRounds={false} />}

          {activeItem === 'map' && <MapPlanner user={user} />}
        </Suspense>
      </PersonDetailProvider>
    </AdminLayout>
  )
}

export default SupervisorDashboard
