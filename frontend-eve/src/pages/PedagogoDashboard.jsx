import { lazy, Suspense } from 'react'
import AdminLayout from './AdminLayout.jsx'
import LocationGate from './LocationGate.jsx'

const PedagogyFieldPanel = lazy(() => import('./PedagogyFieldPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El rol Pedagogo solo existe para esto: visitar líderes de campo y dejar la
// nota — sin ver censo, credenciales ni el resto de la organización, mismo
// patrón que ReviewerDashboard (un solo item de menú, dashboard chiquito).
// La ubicación (si hace falta pedirla) la maneja LocationGate.
function PedagogoDashboard({ user, onLogout }) {
  const menuItems = [{ id: 'pedagogy', label: 'Pedagogía Líderes' }]

  return (
    <LocationGate onLogout={onLogout}>
      <AdminLayout items={menuItems} activeItem="pedagogy" onSelectItem={() => {}} user={user} onLogout={onLogout} subtitle="Panel de Pedagogo">
        <Suspense fallback={<PanelFallback />}>
          <PedagogyFieldPanel />
        </Suspense>
      </AdminLayout>
    </LocationGate>
  )
}

export default PedagogoDashboard
