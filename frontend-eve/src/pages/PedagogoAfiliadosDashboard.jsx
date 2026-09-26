import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'

const AffiliatePedagogyFieldPanel = lazy(() => import('./AffiliatePedagogyFieldPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El rol Pedagogo de Afiliados solo existe para esto: subir la foto de cada
// afiliado de sus líderes asignados, ronda por ronda — credenciales y panel
// totalmente aparte del Pedagogo de Líderes (PedagogoDashboard), aunque en la
// vida real sea la misma persona. A diferencia de ese panel, este no depende
// de la ubicación (no hay mapa acá), así que no hace falta pedir permiso.
function PedagogoAfiliadosDashboard({ user, onLogout }) {
  useHeartbeat()

  const menuItems = [{ id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' }]

  return (
    <AdminLayout
      items={menuItems}
      activeItem="affiliatePedagogy"
      onSelectItem={() => {}}
      user={user}
      onLogout={onLogout}
      subtitle="Panel de Pedagogo de Afiliados"
    >
      <Suspense fallback={<PanelFallback />}>
        <AffiliatePedagogyFieldPanel />
      </Suspense>
    </AdminLayout>
  )
}

export default PedagogoAfiliadosDashboard
