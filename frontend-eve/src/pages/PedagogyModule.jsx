import { lazy, Suspense } from 'react'
import SubTabs from './SubTabs.jsx'

const PedagogyAdminPanel = lazy(() => import('./PedagogyAdminPanel.jsx'))
const AffiliatePedagogyAdminPanel = lazy(() => import('./AffiliatePedagogyAdminPanel.jsx'))
const ViewerPedagogyPanel = lazy(() => import('./ViewerPedagogyPanel.jsx'))
const ViewerAffiliatePedagogyPanel = lazy(() => import('./ViewerAffiliatePedagogyPanel.jsx'))

const TABS = [
  { id: 'leaders', label: 'Líderes' },
  { id: 'affiliates', label: 'Afiliados' },
]

// Pedagogía de Líderes y de Afiliados como pestañas de una misma pantalla
// (antes eran dos opciones sueltas del menú). Cada pestaña es el mismo panel
// de siempre: el de trabajo para Admin/Supervisor, y el de consulta para el
// Visor (con su formato propio, más cómodo para hojear).
// Supervisor no puede borrar rondas de Afiliados ni aplicar Correcciones.
function PedagogyModule({ role, subTab, onSelectSubTab }) {
  const readOnly = role === 'viewer'
  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Pedagogía</h2>
      <p className="text-sm text-gray-600 mb-4">Visitas a Líderes y rondas de Afiliados en campo.</p>
      <SubTabs tabs={TABS} active={subTab} onSelect={onSelectSubTab} />

      <Suspense fallback={null}>
        {subTab === 'leaders' && (readOnly ? <ViewerPedagogyPanel /> : <PedagogyAdminPanel canApplyCorrections={role === 'admin'} />)}
        {subTab === 'affiliates' &&
          (readOnly ? <ViewerAffiliatePedagogyPanel /> : <AffiliatePedagogyAdminPanel canDeleteRounds={role === 'admin'} />)}
      </Suspense>
    </div>
  )
}

export default PedagogyModule
