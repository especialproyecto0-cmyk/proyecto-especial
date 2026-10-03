import { useState, lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'

const PhotoReviewPanel = lazy(() => import('./PhotoReviewPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El rol Revisor solo existe para esto: aprobar/rechazar fotos, sin ver censo,
// credenciales ni el resto de la organización — por eso un solo item de menú,
// en vez de reusar el dashboard del Admin (StaffDashboard) con casi todo bloqueado por rol.
function ReviewerDashboard({ user, onLogout }) {
  useHeartbeat()
  const [pendingCount, setPendingCount] = useState(0)

  const menuItems = [{ id: 'review', label: 'Revisión de Fotos', badge: pendingCount }]

  return (
    <AdminLayout items={menuItems} activeItem="review" onSelectItem={() => {}} user={user} onLogout={onLogout} subtitle="Panel de Revisor">
      <Suspense fallback={<PanelFallback />}>
        <PhotoReviewPanel onCountChange={setPendingCount} />
      </Suspense>
    </AdminLayout>
  )
}

export default ReviewerDashboard
