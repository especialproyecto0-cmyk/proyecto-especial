import { useState, useEffect, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import api from '../api/axios.js'

// Cada sección del Admin se carga sola, solo cuando se abre. Antes estos 15
// imports iban directo (sin lazy) y Vite los metía TODOS en el mismo bundle
// que Login — un leader que solo sube una foto se bajaba y ejecutaba también
// jspdf, xlsx, leaflet y html2canvas, que solo usan Informes/Censo/Mapa.
// Medido: ese bundle único pesaba 1.5 MB (470 KB gzip) antes de este cambio.
const PhotoReviewPanel = lazy(() => import('./PhotoReviewPanel.jsx'))
const OrganizationPanel = lazy(() => import('./OrganizationPanel.jsx'))
const ViewerSearchPanel = lazy(() => import('./ViewerSearchPanel.jsx'))
const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))
const CoordinatorsUploadWithGroup = lazy(() => import('./CoordinatorsUploadWithGroup.jsx'))
const LeadersUploadWithCoordinator = lazy(() => import('./LeadersUploadWithCoordinator.jsx'))
const AffiliatesSimpleUpload = lazy(() => import('./AffiliatesSimpleUpload.jsx'))
const CredentialsPanel = lazy(() => import('./CredentialsPanel.jsx'))
const ReportsPanel = lazy(() => import('./ReportsPanel.jsx'))
const GraphsPanel = lazy(() => import('./GraphsPanel.jsx'))
const CensusPanel = lazy(() => import('./CensusPanel.jsx'))
const ExternalCrossPanel = lazy(() => import('./ExternalCrossPanel.jsx'))
const PedagogyAdminPanel = lazy(() => import('./PedagogyAdminPanel.jsx'))
const AffiliatePedagogyAdminPanel = lazy(() => import('./AffiliatePedagogyAdminPanel.jsx'))
const CallsAdminPanel = lazy(() => import('./CallsAdminPanel.jsx'))
const SettingsPanel = lazy(() => import('./SettingsPanel.jsx'))
const ManualCreatePanel = lazy(() => import('./ManualCreatePanel.jsx'))
const ExportPanel = lazy(() => import('./ExportPanel.jsx'))
const MapPlanner = lazy(() => import('./MapPlanner.jsx'))
const TransportPanel = lazy(() => import('./TransportPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

function AdminDashboard({ user, onLogout }) {
  useHeartbeat()
  // clientMode (variable de entorno CLIENT_MODE de esta instalación, ver
  // system.service.ts) le esconde a un cliente las herramientas que son solo
  // tuyas — hasta que se sabe si aplica, no se decide ni la pestaña inicial
  // ni el menú, para no mostrar "Revisión de Fotos" un instante y luego
  // quitarla de encima.
  const [clientMode, setClientMode] = useState(null)
  const [activeItem, setActiveItem] = useState(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [censusPendingCount, setCensusPendingCount] = useState(0)
  const [uploadsSubTab, setUploadsSubTab] = useState('excel')
  const [orgSubTab, setOrgSubTab] = useState('groups')

  // Filtros que "viajan" entre paneles cuando navegas desde un drill-down
  // (ej. clic en "ver líderes" de un coordinador puntual)
  const [leadersFilter, setLeadersFilter] = useState(null)
  const [affiliatesFilter, setAffiliatesFilter] = useState(null)

  useEffect(() => {
    api
      .get('/system/settings')
      .then((res) => {
        setClientMode(res.data.clientMode)
        setActiveItem(res.data.clientMode ? 'organization' : 'review')
      })
      .catch(() => {
        setClientMode(false)
        setActiveItem('review')
      })
  }, [])

  const menuItems = [
    ...(!clientMode ? [{ id: 'review', label: 'Revisión de Fotos', badge: pendingCount }] : []),
    { id: 'organization', label: 'Organización' },
    { id: 'search', label: 'Buscar' },
    ...(!clientMode ? [{ id: 'credentials', label: 'Credenciales' }] : []),
    { id: 'reports', label: 'Informes' },
    { id: 'graphs', label: 'Gráficas' },
    ...(!clientMode ? [{ id: 'census', label: 'Censo Electoral', badge: censusPendingCount }] : []),
    { id: 'externalCross', label: 'Comparar con otra Base de Datos' },
    { id: 'pedagogy', label: 'Pedagogía Líderes' },
    { id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' },
    { id: 'calls', label: 'Llamadas' },
    { id: 'map', label: 'Mapa de planeación' },
    ...(!clientMode ? [{ id: 'transport', label: 'Transporte' }] : []),
    { id: 'uploads', label: 'Cargas' },
    { id: 'settings', label: 'Configuración' },
  ]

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

  // Al cambiar de sub-pestaña manualmente (no por drill-down), limpiamos el filtro heredado
  function handleSelectOrgSubTab(subTab) {
    if (subTab === 'leaders') setLeadersFilter(null)
    if (subTab === 'affiliates') setAffiliatesFilter(null)
    setOrgSubTab(subTab)
  }

  if (activeItem === null) return <PanelFallback />

  return (
    <AdminLayout
      items={menuItems}
      activeItem={activeItem}
      onSelectItem={setActiveItem}
      user={user}
      onLogout={onLogout}
    >
      <PersonDetailProvider>
        <Suspense fallback={<PanelFallback />}>
          {activeItem === 'search' && <ViewerSearchPanel />}

          {activeItem === 'review' && <PhotoReviewPanel onCountChange={setPendingCount} />}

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

          {activeItem === 'credentials' && <CredentialsPanel />}

          {activeItem === 'map' && <MapPlanner user={user} />}

          {activeItem === 'reports' && <ReportsPanel />}

          {activeItem === 'graphs' && <GraphsPanel />}

          {activeItem === 'census' && <CensusPanel onCountChange={setCensusPendingCount} />}

          {activeItem === 'externalCross' && <ExternalCrossPanel />}

          {activeItem === 'pedagogy' && <PedagogyAdminPanel />}

          {activeItem === 'affiliatePedagogy' && <AffiliatePedagogyAdminPanel />}

          {activeItem === 'calls' && <CallsAdminPanel />}

          {activeItem === 'transport' && <TransportPanel />}

          {activeItem === 'uploads' && (
            <div>
              <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas masivas</h2>

              <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit">
                <button
                  onClick={() => setUploadsSubTab('excel')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    uploadsSubTab === 'excel' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Por Excel
                </button>
                <button
                  onClick={() => setUploadsSubTab('manual')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    uploadsSubTab === 'manual' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Manual (uno por uno)
                </button>
                <button
                  onClick={() => setUploadsSubTab('export')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    uploadsSubTab === 'export' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Exportar
                </button>
              </div>

              {uploadsSubTab === 'excel' && (
                <div className="space-y-4">
                  {/* Estos 2 ahora exigen elegir el Grupo/Coordinador ANTES de subir el archivo,
                      igual que en Elector — así es imposible subir sin la jerarquía completa */}
                  <CoordinatorsUploadWithGroup />
                  <LeadersUploadWithCoordinator />

                  <ExcelUploadCard
                    title="Cargar Afiliados — con jerarquía en el Excel"
                    endpoint="/affiliates/bulk-upload"
                    requiredColumns={['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS']}
                    optionalColumns={['COORDINA', 'DIRECCION', 'BARRIO', 'CIUDAD', 'TELCELU', 'TELFIJO', 'EMAIL', 'SEXO', 'FECNAC']}
                  />

                  <AffiliatesSimpleUpload />
                </div>
              )}

              {uploadsSubTab === 'manual' && <ManualCreatePanel />}

              {uploadsSubTab === 'export' && <ExportPanel />}
            </div>
          )}

          {activeItem === 'settings' && <SettingsPanel />}
        </Suspense>
      </PersonDetailProvider>
    </AdminLayout>
  )
}
export default AdminDashboard