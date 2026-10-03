import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import QuickSearch from './QuickSearch.jsx'
import useDashboardNav from '../hooks/useDashboardNav.js'
import { menuFor } from '../utils/navigation.js'
import useHeartbeat from '../hooks/useHeartBeat.js'

// El rol Visor es de SOLO consulta — no puede crear, asignar, marcar, borrar
// ni calcular nada, en ninguna pantalla. A diferencia de Supervisor (que sí
// puede actuar en varias de estas mismas pantallas), acá el candado real
// está en el backend: este rol nunca se agrega a un endpoint que escriba,
// solo a los que consultan — así que aunque algún botón se escapara sin
// esconder, el servidor lo rechazaría igual. Organización/Informes/Gráficas
// ya eran de solo lectura de por sí (se reutilizan tal cual); Pedagogía
// (Líderes y Afiliados) usa paneles de consulta propios, con un formato más
// cómodo para hojear que el de pestañas de acciones del Admin; Transporte y
// el Mapa de planeación son los mismos de siempre, con su única acción que
// cuesta dinero (calcular distancias / marcar "Cubierto") escondida.
const HomePanel = lazy(() => import('./HomePanel.jsx'))
const ViewerSearchPanel = lazy(() => import('./ViewerSearchPanel.jsx'))
const OrganizationPanel = lazy(() => import('./OrganizationPanel.jsx'))
const ReportsPanel = lazy(() => import('./ReportsPanel.jsx'))
const GraphsPanel = lazy(() => import('./GraphsPanel.jsx'))
const ViewerPedagogyPanel = lazy(() => import('./ViewerPedagogyPanel.jsx'))
const ViewerAffiliatePedagogyPanel = lazy(() => import('./ViewerAffiliatePedagogyPanel.jsx'))
const MapPlanner = lazy(() => import('./MapPlanner.jsx'))
const TransportPanel = lazy(() => import('./TransportPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

function ViewerDashboard({ user, onLogout }) {
  useHeartbeat()

  const menuItems = menuFor('viewer')
  const nav = useDashboardNav(menuItems.map((i) => i.id))
  const { activeItem } = nav

  return (
    <PersonDetailProvider>
      <AdminLayout
        items={menuItems}
        activeItem={activeItem}
        onSelectItem={nav.selectItem}
        user={user}
        onLogout={onLogout}
        subtitle="Panel de Consulta"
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
              readOnly
            />
          )}

          {activeItem === 'reports' && <ReportsPanel hideReportIds={['credentials']} />}

          {activeItem === 'graphs' && <GraphsPanel />}

          {activeItem === 'pedagogy' && <ViewerPedagogyPanel />}

          {activeItem === 'affiliatePedagogy' && <ViewerAffiliatePedagogyPanel />}

          {activeItem === 'map' && <MapPlanner user={user} />}

          {activeItem === 'transport' && <TransportPanel readOnly />}
        </Suspense>
      </AdminLayout>
    </PersonDetailProvider>
  )
}

export default ViewerDashboard
