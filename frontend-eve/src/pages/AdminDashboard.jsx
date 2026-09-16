import { useState } from 'react'
import api from '../api/axios.js'
import AdminLayout from './AdminLayout.jsx'
import PhotoReviewPanel from './PhotoReviewPanel.jsx'
import CoordinatorsPanel from './CoordinatorsPanel.jsx'
import LeadersPanel from './LeadersPanel.jsx'
import AffiliatesPanel from './AffiliatesPanel.jsx'
import ExcelUploadCard from './ExcelUploadCard.jsx'
import AffiliatesSimpleUpload from './AffiliatesSimpleUpload.jsx'
import CredentialsPanel from './CredentialsPanel.jsx'
import ReportsPanel from './ReportsPanel.jsx'
import CensusPanel from './CensusPanel.jsx'

function AdminDashboard({ user, onLogout }) {
  const [activeItem, setActiveItem] = useState('review')
  const [pendingCount, setPendingCount] = useState(0)

  // Filtros que "viajan" entre paneles cuando navegas desde un drill-down
  // (ej. clic en "ver líderes" de un coordinador puntual)
  const [leadersFilter, setLeadersFilter] = useState(null)
  const [affiliatesFilter, setAffiliatesFilter] = useState(null)

  const menuItems = [
    { id: 'review', label: 'Revisar fotos', badge: pendingCount },
    { id: 'coordinators', label: 'Coordinadores' },
    { id: 'leaders', label: 'Líderes' },
    { id: 'affiliates', label: 'Afiliados' },
    { id: 'credentials', label: 'Credenciales' },
    { id: 'reports', label: 'Informes' },
    { id: 'census', label: 'Censo Electoral' },
    { id: 'uploads', label: 'Cargas masivas' },
  ]

  function goToLeaders(coordinatorCedula) {
    setLeadersFilter(coordinatorCedula)
    setActiveItem('leaders')
  }

  function goToAffiliates(leaderCedula) {
    setAffiliatesFilter(leaderCedula)
    setActiveItem('affiliates')
  }

  // Al entrar manualmente por el menú (no por drill-down), limpiamos el filtro heredado
  function handleSelectItem(id) {
    if (id === 'leaders') setLeadersFilter(null)
    if (id === 'affiliates') setAffiliatesFilter(null)
    setActiveItem(id)
  }

  return (
    <AdminLayout
      items={menuItems}
      activeItem={activeItem}
      onSelectItem={handleSelectItem}
      user={user}
      onLogout={onLogout}
    >
      {activeItem === 'review' && <PhotoReviewPanel onCountChange={setPendingCount} />}

      {activeItem === 'coordinators' && <CoordinatorsPanel onViewLeaders={goToLeaders} />}

      {activeItem === 'leaders' && (
        <LeadersPanel initialCoordinatorFilter={leadersFilter} onViewAffiliates={goToAffiliates} />
      )}

      {activeItem === 'affiliates' && <AffiliatesPanel initialLeaderFilter={affiliatesFilter} />}

      {activeItem === 'credentials' && <CredentialsPanel />}

      {activeItem === 'reports' && <ReportsPanel />}

      {activeItem === 'census' && <CensusPanel />}

      {activeItem === 'uploads' && (
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4">Cargas masivas</h2>

          <div className="space-y-4">
            <ExcelUploadCard
              title="Cargar Coordinadores"
              endpoint="/coordinators/bulk-upload"
              requiredColumns={['CC COORDINADOR', 'NOMBRES', 'APELLIDOS']}
              optionalColumns={['TELEFONO', 'EMAIL', 'DIRRECION', 'GRUPO']}
            />

            <ExcelUploadCard
              title="Cargar Líderes"
              endpoint="/leaders/bulk-upload"
              requiredColumns={['CC COORDINADOR', 'CC LIDER', 'NOMBRES', 'APELLIDOS']}
              optionalColumns={['TELEFONO', 'EMAIL']}
            />

            <ExcelUploadCard
              title="Cargar Afiliados — con jerarquía en el Excel"
              endpoint="/affiliates/bulk-upload"
              requiredColumns={['CC LIDER', 'CC AFILIADO', 'NOMBRES', 'APELLIDOS']}
              optionalColumns={['CC COORDINADOR', 'TELEFONO', 'EMAIL', 'MESA ETC..']}
            />

            <AffiliatesSimpleUpload />
          </div>
        </div>
      )}
    </AdminLayout>
  )
}
export default AdminDashboard