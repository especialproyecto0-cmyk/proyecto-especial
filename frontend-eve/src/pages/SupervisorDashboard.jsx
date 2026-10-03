import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import QuickSearch from './QuickSearch.jsx'
import useDashboardNav from '../hooks/useDashboardNav.js'
import { menuFor } from '../utils/navigation.js'
import useHeartbeat from '../hooks/useHeartBeat.js'

// El rol Supervisor es un "admin" recortado: Organización, Informes,
// Gráficas, Comparar con otra Base de Datos, Pedagogía (Líderes y Afiliados)
// y Mapa de planeación — nunca Revisión de Fotos, Credenciales, Censo
// Electoral, Cargas ni Configuración (eso sigue siendo solo de Admin). Mismos
// componentes que usa AdminDashboard, en un dashboard aparte para no mezclar
// el menú/roles de ambos.
const HomePanel = lazy(() => import('./HomePanel.jsx'))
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

function SupervisorDashboard({ user, onLogout }) {
  useHeartbeat()

  const menuItems = menuFor('supervisor')
  const nav = useDashboardNav(menuItems.map((i) => i.id))
  const { activeItem } = nav

  return (
    <PersonDetailProvider canEdit>
      <AdminLayout
        items={menuItems}
        activeItem={activeItem}
        onSelectItem={nav.selectItem}
        user={user}
        onLogout={onLogout}
        topBar={<QuickSearch />}
      >
        <Suspense fallback={<PanelFallback />}>
          {activeItem === 'home' && <HomePanel allowedIds={menuItems.map((i) => i.id)} onNavigate={nav.selectItem} />}

          {activeItem === 'search' && <ViewerSearchPanel />}

          {activeItem === 'organization' && (
            <OrganizationPanel
              subTab={nav.orgSubTab}
              onSelectSubTab={nav.selectOrgSubTab}
              leadersFilter={nav.leadersFilter}
              affiliatesFilter={nav.affiliatesFilter}
              onViewLeaders={nav.goToLeaders}
              onViewAffiliates={nav.goToAffiliates}
            />
          )}

          {activeItem === 'reports' && <ReportsPanel hideReportIds={['credentials']} />}

          {activeItem === 'graphs' && <GraphsPanel />}

          {activeItem === 'externalCross' && <ExternalCrossPanel />}

          {activeItem === 'pedagogy' && <PedagogyAdminPanel />}

          {activeItem === 'affiliatePedagogy' && <AffiliatePedagogyAdminPanel canDeleteRounds={false} />}

          {activeItem === 'map' && <MapPlanner user={user} />}
        </Suspense>
      </AdminLayout>
    </PersonDetailProvider>
  )
}

export default SupervisorDashboard
