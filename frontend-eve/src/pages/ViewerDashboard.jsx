import { useState, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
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

const MENU_ITEMS = [
  { id: 'search', label: 'Buscar' },
  { id: 'organization', label: 'Organización' },
  { id: 'reports', label: 'Informes' },
  { id: 'graphs', label: 'Gráficas' },
  { id: 'pedagogy', label: 'Pedagogía Líderes' },
  { id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' },
  { id: 'map', label: 'Mapa de planeación' },
  { id: 'transport', label: 'Transporte' },
]

function ViewerDashboard({ user, onLogout }) {
  useHeartbeat()

  const [activeItem, setActiveItem] = useState('search')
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
    <AdminLayout
      items={MENU_ITEMS}
      activeItem={activeItem}
      onSelectItem={setActiveItem}
      user={user}
      onLogout={onLogout}
      subtitle="Panel de Consulta"
    >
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
      </PersonDetailProvider>
    </AdminLayout>
  )
}

export default ViewerDashboard
