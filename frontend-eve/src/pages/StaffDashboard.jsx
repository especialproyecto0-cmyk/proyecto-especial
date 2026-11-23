import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import PersonDetailProvider from './PersonDetailProvider.jsx'
import QuickSearch from './QuickSearch.jsx'
import useDashboardNav from '../hooks/useDashboardNav.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import { menuFor } from '../utils/navigation.js'
import { campaignHas } from '../utils/campaignFeatures.js'
import { CampaignContext, CensusContext } from '../hooks/campaignContext.js'
import NoCensusNotice from './NoCensusNotice.jsx'
import api from '../api/axios.js'
import { useNotebookSync } from '../utils/notebookSync.js'
import { ownerOf } from '../utils/offlineQueue.js'

// Cada sección se carga sola, solo cuando se abre — así un rol no se baja
// jspdf, xlsx, leaflet ni html2canvas si no abre Informes, Censo o el Mapa.
const HomePanel = lazy(() => import('./HomePanel.jsx'))
const PhotoReviewPanel = lazy(() => import('./PhotoReviewPanel.jsx'))
const OrganizationPanel = lazy(() => import('./OrganizationPanel.jsx'))
const ViewerSearchPanel = lazy(() => import('./ViewerSearchPanel.jsx'))
const CredentialsPanel = lazy(() => import('./CredentialsPanel.jsx'))
const ReportsPanel = lazy(() => import('./ReportsPanel.jsx'))
const GraphsPanel = lazy(() => import('./GraphsPanel.jsx'))
const CensusPanel = lazy(() => import('./CensusPanel.jsx'))
const ExternalCrossPanel = lazy(() => import('./ExternalCrossPanel.jsx'))
const PedagogyModule = lazy(() => import('./PedagogyModule.jsx'))
const CallsAdminPanel = lazy(() => import('./CallsAdminPanel.jsx'))
const ActivitiesPanel = lazy(() => import('./ActivitiesPanel.jsx'))
const SettingsPanel = lazy(() => import('./SettingsPanel.jsx'))
const UploadsPanel = lazy(() => import('./UploadsPanel.jsx'))
const MapPlanner = lazy(() => import('./MapPlanner.jsx'))
const TransportHome = lazy(() => import('./TransportHome.jsx'))
const VerifyOriginPanel = lazy(() => import('./VerifyOriginPanel.jsx'))
const DigitizersPanel = lazy(() => import('./DigitizersPanel.jsx'))
const VerifyTeamTab = lazy(() => import('./VerifyTeamTab.jsx'))
const NotebookPanel = lazy(() => import('./NotebookPanel.jsx'))
const AdminNotebookPanel = lazy(() => import('./AdminNotebookPanel.jsx'))
const AffiliateReturnsPanel = lazy(() => import('./AffiliateReturnsPanel.jsx'))
const VisorContactsPanel = lazy(() => import('./VisorContactsPanel.jsx'))
const HistoryView = lazy(() => import('./HistoryView.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

const SUBTITLES = { admin: 'Panel de Admin', supervisor: 'Panel de Supervisor', viewer: 'Panel de Consulta' }

// El tipo de campaña y si tiene el cruce con el censo (punto 66), para las pantallas de adentro
function CampaignProviders({ type, censusOn, children }) {
  return (
    <CampaignContext.Provider value={type}>
      <CensusContext.Provider value={censusOn}>{children}</CensusContext.Provider>
    </CampaignContext.Provider>
  )
}

// Admin, Supervisor y Visor en UN solo dashboard (antes eran tres archivos que
// repetían lo mismo). Qué opciones ve cada rol está en utils/navigation.js;
// aquí solo están las diferencias de comportamiento, todas juntas:
// - Visor: solo consulta — Organización sin Editar, Transporte sin calcular,
//   Pedagogía en sus paneles de consulta, ficha sin Editar. El candado real
//   está en el backend (el Visor nunca está en un endpoint que escriba).
// - Supervisor: como Admin pero sin borrar rondas de Pedagogía de Afiliados
//   ni ver el informe de Credenciales.
// - Admin: además, los avisos del menú y el modo cliente (CLIENT_MODE, ver
//   system.service.ts), que le esconde a un cliente las herramientas tuyas.
function StaffDashboard({ user, onLogout }) {
  useHeartbeat()
  const role = user.role
  const isAdmin = role === 'admin'
  const readOnly = role === 'viewer'
  // Lo que el Visor marcó sin señal al pasar lista se sube apenas hay conexión (ver Mi libreta)
  useNotebookSync(ownerOf(user), readOnly)

  // Para Admin, hasta saber si aplica el modo cliente no se arma el menú ni se
  // decide la pantalla (para no mostrar un instante algo que luego se esconde).
  const [clientMode, setClientMode] = useState(isAdmin ? null : false)
  // Tipo de campaña (Concejal: todo; Edil: módulos limitados, ver
  // utils/campaignFeatures.js). Viene con el login, y el Admin lo confirma con
  // el servidor junto con el modo cliente (por si su sesión es de antes).
  const [campaignType, setCampaignType] = useState(user.campaign?.type ?? 'concejal')
  // Si el Super Admin le quitó el censo a la campaña (punto 66): sin «Censo electoral» y con el
  // aviso donde hace falta el puesto. Lo trae el «sigo aquí», sin volver a entrar.
  const censusOn = user.campaign?.censusEnabled !== false
  const [badges, setBadges] = useState({ photos: 0, census: 0, verifyReturns: 0, verify: 0, affiliateReturns: 0, visorContacts: 0 })
  // Otra campaña verifica esta antes de integrarla: sale «Verificación» (ver
  // VerifyOriginPanel). undefined: todavía no se sabe (el menú espera, para
  // que un enlace directo a #/por-corregir no se pierda)
  const [verifyReturns, setVerifyReturns] = useState(isAdmin ? undefined : null)
  // Afiliados eliminados que otro volvió a digitar (ver AffiliateReturnsPanel): la opción sale si hay
  // alguno y, una vez salió, se queda hasta salir de EVE (para no sacar al Admin de la página al
  // decidir el último). undefined: todavía no se sabe (el menú espera, por un enlace directo)
  const [returnsShown, setReturnsShown] = useState(isAdmin ? undefined : false)
  // Lo que el Visor mandó desde sus Contactos («Del Visor»): igual que «Volvieron a entrar»
  const [visorShown, setVisorShown] = useState(isAdmin ? undefined : false)

  const updateBadges = useCallback((summary) => {
    setBadges((b) => ({ ...b, photos: summary.photos.uploaded, census: summary.census.notCrossed }))
  }, [])
  const setPhotoBadge = useCallback((n) => setBadges((b) => ({ ...b, photos: n })), [])
  const setCensusBadge = useCallback((n) => setBadges((b) => ({ ...b, census: n })), [])
  const setVerifyBadge = useCallback((n) => setBadges((b) => ({ ...b, verify: n })), [])
  const setReturnsBadge = useCallback((n) => {
    setBadges((b) => ({ ...b, affiliateReturns: n }))
    if (n > 0) setReturnsShown(true)
  }, [])
  const setVisorBadge = useCallback((n) => {
    setBadges((b) => ({ ...b, visorContacts: n }))
    if (n > 0) setVisorShown(true)
  }, [])
  const loadVerifyReturns = useCallback(() => {
    api
      .get('/verify-returns')
      .then((res) => {
        setVerifyReturns(res.data)
        setBadges((b) => ({ ...b, verifyReturns: res.data.returned ?? 0 }))
      })
      .catch(() => setVerifyReturns(null))
  }, [])

  useEffect(() => {
    if (!isAdmin) return
    api
      .get('/system/settings')
      .then((res) => {
        if (res.data.campaignType) setCampaignType(res.data.campaignType)
        setClientMode(res.data.clientMode)
      })
      .catch(() => setClientMode(false))
    // Los avisos del menú (fotos por validar, sin cruzar) desde que se entra.
    api
      .get('/lookup/summary')
      .then((res) => updateBadges(res.data))
      .catch(() => {})
    loadVerifyReturns()
    api
      .get('/affiliate-removals/count')
      .then((res) => {
        const pending = res.data.pending ?? 0
        setBadges((b) => ({ ...b, affiliateReturns: pending }))
        setReturnsShown(pending > 0)
      })
      .catch(() => setReturnsShown(false))
  }, [isAdmin, updateBadges, loadVerifyReturns])

  // Lo de los coordinadores sin verificador: solo el admin lo puede verificar (Digitadores ›
  // Verificar). Solo donde los coordinadores digitan con su cuenta (no en Edil).
  const coordinatorsDigit = isAdmin && campaignHas(campaignType, 'credentials')
  useEffect(() => {
    if (!coordinatorsDigit) return
    api
      .get('/coordinator-verify/count')
      .then((res) => setVerifyBadge(res.data.alone ?? 0))
      .catch(() => {})
  }, [coordinatorsDigit, setVerifyBadge])

  // «Del Visor»: solo donde hay Visor (Credenciales; una Edil no tiene)
  useEffect(() => {
    if (!coordinatorsDigit) return
    api
      .get('/visor-contacts/count')
      .then((res) => {
        const pending = res.data.pending ?? 0
        setBadges((b) => ({ ...b, visorContacts: pending }))
        setVisorShown(pending > 0)
      })
      .catch(() => setVisorShown(false))
  }, [coordinatorsDigit])
  // Donde no hay Visor (una Edil) no se pregunta: no sale
  const visorItem = coordinatorsDigit ? visorShown : false

  // Otras campañas que esta verifica antes de integrarlas (lo prende el Super Admin): sale
  // «Verificar «X»» en Validación. undefined: todavía no se sabe (el menú espera, para que un
  // enlace directo a #/verificar-campana no se pierda). No en una Edil (no verifica a otras).
  const [fetchedSources, setFetchedSources] = useState(undefined)
  useEffect(() => {
    if (!coordinatorsDigit || clientMode === null) return
    api
      .get('/campaign-verify-team')
      .then((res) => setFetchedSources(res.data.sources ?? []))
      .catch(() => setFetchedSources([]))
  }, [coordinatorsDigit, clientMode])
  const verifySources = !isAdmin ? [] : clientMode === null ? undefined : coordinatorsDigit ? fetchedSources : []
  const verifyCampaignLabel =
    verifySources?.length === 1 ? `Verificar «${verifySources[0].name}»` : verifySources?.length > 1 ? 'Verificar otras campañas' : undefined

  const waiting = clientMode === null || verifyReturns === undefined || verifySources === undefined || returnsShown === undefined || visorItem === undefined
  const menuItems = waiting
    ? []
    : menuFor(role, {
        clientMode,
        badges: isAdmin ? badges : {},
        campaignType,
        noCensus: !censusOn,
        when: {
          verifyReturns: isAdmin && !!verifyReturns?.active,
          verifyCampaign: isAdmin && verifySources.length > 0,
          affiliateReturns: isAdmin && returnsShown,
          visorContacts: isAdmin && visorItem,
        },
        labels: verifyCampaignLabel ? { verifyCampaign: verifyCampaignLabel } : {},
      })
  const nav = useDashboardNav(waiting ? null : menuItems.map((i) => i.id))
  const { activeItem } = nav

  if (activeItem === null) return <PanelFallback />

  return (
    <CampaignProviders type={campaignType} censusOn={censusOn}>
      <PersonDetailProvider canEdit={!readOnly} notebook={readOnly} visorNotebook={isAdmin}>
        <AdminLayout
          items={menuItems}
          activeItem={activeItem}
          onSelectItem={nav.selectItem}
          user={user}
          onLogout={onLogout}
          subtitle={campaignType === 'edil' && user.campaign?.name ? user.campaign.name : SUBTITLES[role]}
          topBar={<QuickSearch />}
        >
          <Suspense fallback={<PanelFallback />}>
            {activeItem === 'home' && (
              <HomePanel
                allowedIds={menuItems.map((i) => i.id)}
                onNavigate={nav.selectItem}
                onSummary={isAdmin ? updateBadges : undefined}
              />
            )}

            {activeItem === 'search' && <ViewerSearchPanel />}

            {activeItem === 'notebook' && <NotebookPanel user={user} />}

            {activeItem === 'visorNotebook' && <AdminNotebookPanel />}

            {activeItem === 'organization' && (
              <OrganizationPanel
                subTab={nav.orgSubTab}
                onSelectSubTab={nav.selectOrgSubTab}
                leadersFilter={nav.leadersFilter}
                affiliatesFilter={nav.affiliatesFilter}
                onViewLeaders={nav.goToLeaders}
                onViewAffiliates={nav.goToAffiliates}
                readOnly={readOnly}
              />
            )}

            {activeItem === 'uploads' && (
              <UploadsPanel subTab={nav.uploadsSubTab} onSelectSubTab={nav.selectUploadsSubTab} onOpenDigitizers={() => nav.selectItem('digitizers')} />
            )}

            {activeItem === 'digitizers' && (
              <div>
                <h2 className="text-lg font-bold text-gray-800 mb-4">Digitadores</h2>
                <DigitizersPanel onVerifyCount={setVerifyBadge} />
              </div>
            )}

            {activeItem === 'verifyCampaign' && verifySources?.length > 0 && (
              <VerifyTeamTab sources={verifySources} onGoTeam={() => nav.selectItem('digitizers')} />
            )}

            {activeItem === 'review' && <PhotoReviewPanel onCountChange={setPhotoBadge} />}

            {activeItem === 'census' && <CensusPanel onCountChange={setCensusBadge} />}

            {activeItem === 'externalCross' && <ExternalCrossPanel />}

            {activeItem === 'verifyReturns' && <VerifyOriginPanel status={verifyReturns} onChange={loadVerifyReturns} />}

            {activeItem === 'affiliateReturns' && <AffiliateReturnsPanel onCountChange={setReturnsBadge} />}

            {activeItem === 'visorContacts' && <VisorContactsPanel onCountChange={setVisorBadge} />}

            {activeItem === 'reports' && (
              <ReportsPanel hideReportIds={isAdmin && campaignHas(campaignType, 'credentials') ? undefined : ['credentials']} />
            )}

            {activeItem === 'graphs' && <GraphsPanel />}

            {activeItem === 'pedagogy' && (
              <PedagogyModule role={role} subTab={nav.pedagogySubTab} onSelectSubTab={nav.selectPedagogySubTab} />
            )}

            {activeItem === 'activities' && <ActivitiesPanel role={role} />}

            {activeItem === 'calls' && <CallsAdminPanel canEdit={isAdmin} />}

            {activeItem === 'transport' && (
              <TransportHome readOnly={readOnly} clientMode={clientMode} subTab={nav.transportSubTab} onSelectSubTab={nav.selectTransportSubTab} />
            )}

            {activeItem === 'map' &&
              (censusOn ? (
                <MapPlanner user={user} />
              ) : (
                <NoCensusNotice
                  title="Mapa de planeación"
                  because="Sin el cruce no se sabe en qué puesto vota cada afiliado, por eso el mapa no muestra puestos ni cobertura."
                />
              ))}

            {activeItem === 'credentials' && <CredentialsPanel />}

            {activeItem === 'settings' && <SettingsPanel user={user} />}

            {activeItem === 'history' && <HistoryView scope="admin" />}
          </Suspense>
        </AdminLayout>
      </PersonDetailProvider>
    </CampaignProviders>
  )
}

export default StaffDashboard
