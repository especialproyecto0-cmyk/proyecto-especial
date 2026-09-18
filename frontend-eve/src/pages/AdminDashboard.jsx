import { useState } from 'react'
import api from '../api/axios.js'
import AdminLayout from './AdminLayout.jsx'
import PhotoReviewPanel from './PhotoReviewPanel.jsx'
import OrganizationPanel from './OrganizationPanel.jsx'
import ExcelUploadCard from './ExcelUploadCard.jsx'
import CoordinatorsUploadWithGroup from './CoordinatorsUploadWithGroup.jsx'
import LeadersUploadWithCoordinator from './LeadersUploadWithCoordinator.jsx'
import AffiliatesSimpleUpload from './AffiliatesSimpleUpload.jsx'
import CredentialsPanel from './CredentialsPanel.jsx'
import ReportsPanel from './ReportsPanel.jsx'
import CensusPanel from './CensusPanel.jsx'
import ElectoralPanel from './ElectoralPanel.jsx'
import SettingsPanel from './SettingsPanel.jsx'
import ManualCreatePanel from './ManualCreatePanel.jsx'
import MapPlanner from './MapPlanner.jsx'
import useHeartbeat from './useHeartBeat.js'

function AdminDashboard({ user, onLogout }) {
  useHeartbeat()
  const [activeItem, setActiveItem] = useState('review')
  const [pendingCount, setPendingCount] = useState(0)
  const [uploadsSubTab, setUploadsSubTab] = useState('excel')
  const [orgSubTab, setOrgSubTab] = useState('groups')

  // Filtros que "viajan" entre paneles cuando navegas desde un drill-down
  // (ej. clic en "ver líderes" de un coordinador puntual)
  const [leadersFilter, setLeadersFilter] = useState(null)
  const [affiliatesFilter, setAffiliatesFilter] = useState(null)

  const menuItems = [
    { id: 'review', label: 'Revisión de Fotos', badge: pendingCount },
    { id: 'organization', label: 'Organización' },
    { id: 'credentials', label: 'Credenciales' },
    { id: 'reports', label: 'Informes' },
    { id: 'census', label: 'Censo Electoral' },
    { id: 'electoral', label: 'Estadísticas Electorales' },
    { id: 'map', label: 'Mapa de planeación' },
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

  return (
    <AdminLayout
      items={menuItems}
      activeItem={activeItem}
      onSelectItem={setActiveItem}
      user={user}
      onLogout={onLogout}
    >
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

      {activeItem === 'census' && <CensusPanel />}

      {activeItem === 'electoral' && <ElectoralPanel />}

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
                requiredColumns={['CC LIDER', 'CC AFILIADO', 'NOMBRES', 'APELLIDOS']}
                optionalColumns={['CC COORDINADOR', 'TELEFONO', 'DIRECCION', 'BARRIO', 'MUNICIPIO', 'EMAIL', 'MESA ETC..']}
              />

              <AffiliatesSimpleUpload />
            </div>
          )}

          {uploadsSubTab === 'manual' && <ManualCreatePanel />}
        </div>
      )}

      {activeItem === 'settings' && <SettingsPanel />}
    </AdminLayout>
  )
}
export default AdminDashboard