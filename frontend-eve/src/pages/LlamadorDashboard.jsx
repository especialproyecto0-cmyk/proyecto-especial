import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'

const LlamadorCallPanel = lazy(() => import('./LlamadorCallPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El rol Llamador solo existe para esto: buscar un Afiliado y registrar el
// resultado de la llamada — sin ver el resto de la organización, por eso un
// solo item de menú, igual que ReviewerDashboard.
function LlamadorDashboard({ user, onLogout }) {
  useHeartbeat()

  const menuItems = [{ id: 'calls', label: 'Llamadas' }]

  return (
    <AdminLayout items={menuItems} activeItem="calls" onSelectItem={() => {}} user={user} onLogout={onLogout} subtitle="Panel de Llamador">
      <Suspense fallback={<PanelFallback />}>
        <LlamadorCallPanel />
      </Suspense>
    </AdminLayout>
  )
}

export default LlamadorDashboard
