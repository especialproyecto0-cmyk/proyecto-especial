import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import QuickSearch from './QuickSearch.jsx'
import useDashboardNav from '../hooks/useDashboardNav.js'
import { menuFor } from '../utils/navigation.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import api from '../api/axios.js'

// Cada sección del Admin se carga sola, solo cuando se abre. Antes estos 15
// imports iban directo (sin lazy) y Vite los metía TODOS en el mismo bundle
// que Login — un leader que solo sube una foto se bajaba y ejecutaba también
// jspdf, xlsx, leaflet y html2canvas, que solo usan Informes/Censo/Mapa.
// Medido: ese bundle único pesaba 1.5 MB (470 KB gzip) antes de este cambio.
const HomePanel = lazy(() => import('./HomePanel.jsx'))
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
  // tuyas — hasta que se sabe si aplica, no se arma el menú ni se decide la
  // pantalla, para no mostrar "Revisión de fotos" un instante y luego quitarla.
  const [clientMode, setClientMode] = useState(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [censusPendingCount, setCensusPendingCount] = useState(0)

  const updateBadges = useCallback((summary) => {
    setPendingCount(summary.photos.uploaded)
    setCensusPendingCount(summary.census.notCrossed)
  }, [])

  useEffect(() => {
    api
      .get('/system/settings')
      .then((res) => setClientMode(res.data.clientMode))
      .catch(() => setClientMode(false))
    // Los avisos del menú (fotos por validar, sin cruzar) desde que se entra,
    // no solo después de abrir esos módulos.
    api
      .get('/lookup/summary')
      .then((res) => updateBadges(res.data))
      .catch(() => {})
  }, [updateBadges])

  const menuItems = clientMode === null ? [] : menuFor('admin', { clientMode, badges: { photos: pendingCount, census: censusPendingCount } })
  const nav = useDashboardNav(clientMode === null ? null : menuItems.map((i) => i.id))
  const { activeItem } = nav

  if (activeItem === null) return <PanelFallback />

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
          {activeItem === 'home' && (
            <HomePanel allowedIds={menuItems.map((i) => i.id)} onNavigate={nav.selectItem} onSummary={updateBadges} />
          )}

          {activeItem === 'search' && <ViewerSearchPanel />}

          {activeItem === 'review' && <PhotoReviewPanel onCountChange={setPendingCount} />}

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
              <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas y exportes</h2>

              <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit">
                <button
                  onClick={() => nav.selectUploadsSubTab('excel')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    nav.uploadsSubTab === 'excel' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Por Excel
                </button>
                <button
                  onClick={() => nav.selectUploadsSubTab('manual')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    nav.uploadsSubTab === 'manual' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Manual (uno por uno)
                </button>
                <button
                  onClick={() => nav.selectUploadsSubTab('export')}
                  className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
                    nav.uploadsSubTab === 'export' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Exportar
                </button>
              </div>

              {nav.uploadsSubTab === 'excel' && (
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

              {nav.uploadsSubTab === 'manual' && <ManualCreatePanel />}

              {nav.uploadsSubTab === 'export' && <ExportPanel />}
            </div>
          )}

          {activeItem === 'settings' && <SettingsPanel />}
        </Suspense>
      </AdminLayout>
    </PersonDetailProvider>
  )
}
export default AdminDashboard