import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import LocationGate from './LocationGate.jsx'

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
// vida real sea la misma persona. Mismo LocationGate que ese panel — así
// también aparece en el mapa de "dónde están" del Admin (ver
// AffiliatePedagogyAdminPanel.jsx, pestaña Mapa), cuando el interruptor
// "Exigir ubicación" de Configuración está prendido.
function PedagogoAfiliadosDashboard({ user, onLogout }) {
  const menuItems = [{ id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' }]

  return (
    <LocationGate onLogout={onLogout}>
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
    </LocationGate>
  )
}

export default PedagogoAfiliadosDashboard
