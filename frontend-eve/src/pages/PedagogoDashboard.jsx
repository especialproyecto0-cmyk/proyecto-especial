import { lazy, Suspense, useEffect, useState } from 'react'
import AdminLayout from './AdminLayout.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'

const PedagogyFieldPanel = lazy(() => import('./PedagogyFieldPanel.jsx'))
const AffiliatePedagogyFieldPanel = lazy(() => import('./AffiliatePedagogyFieldPanel.jsx'))

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// El trabajo de Pedagogía depende de la ubicación (mapa de líderes, ubicación
// en el heartbeat) — pedirla "de fondo" en el primer heartbeat no siempre
// dispara el diálogo del sistema en todos los navegadores (ej. Safari en
// iPhone, que solo lo muestra si viene de un gesto directo del usuario). Por
// eso, antes de dejar entrar al panel, se pide con un botón.
function LocationRequired({ status, onRequest, onLogout }) {
  const message =
    status === 'denied'
      ? 'Bloqueaste el permiso de ubicación. Actívalo en la configuración de tu navegador (o del teléfono) para poder entrar.'
      : status === 'unsupported'
        ? 'Tu navegador no soporta ubicación — no se puede continuar.'
        : 'Este panel necesita saber dónde estás, para ubicarte a ti y a tus líderes en el mapa.'

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="bg-white rounded-lg shadow p-6 max-w-sm text-center">
        <p className="font-medium text-gray-800 mb-2">Se necesita tu ubicación</p>
        <p className="text-sm text-gray-500 mb-4">{message}</p>
        {status !== 'unsupported' && (
          <button
            onClick={onRequest}
            disabled={status === 'requesting'}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {status === 'requesting' ? 'Pidiendo permiso...' : status === 'denied' ? 'Reintentar' : 'Activar ubicación'}
          </button>
        )}
        <button onClick={onLogout} className="block mx-auto mt-3 text-xs text-gray-400 hover:underline">
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}

// El rol Pedagogo solo existe para esto: visitar líderes de campo y dejar la
// nota — sin ver censo, credenciales ni el resto de la organización, mismo
// patrón que ReviewerDashboard (un solo item de menú, dashboard chiquito).
function PedagogoDashboard({ user, onLogout }) {
  const [locationStatus, setLocationStatus] = useState('checking')
  const [activeItem, setActiveItem] = useState('pedagogy')

  useEffect(() => {
    function resolve(state) {
      setLocationStatus(state)
    }

    if (!navigator.geolocation) {
      Promise.resolve().then(() => resolve('unsupported'))
      return
    }
    if (!navigator.permissions?.query) {
      Promise.resolve().then(() => resolve('needed'))
      return
    }

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => resolve(result.state === 'granted' ? 'granted' : result.state === 'denied' ? 'denied' : 'needed'))
      .catch(() => resolve('needed'))
  }, [])

  function requestLocation() {
    setLocationStatus('requesting')
    navigator.geolocation.getCurrentPosition(
      () => setLocationStatus('granted'),
      () => setLocationStatus('denied'),
      { timeout: 10_000, maximumAge: 60_000 },
    )
  }

  // Manda su ubicación junto con cada heartbeat, mientras tenga la app
  // abierta — así el Admin puede ver en un mapa dónde está cada Pedagogo.
  useHeartbeat({ withLocation: locationStatus === 'granted' })

  const menuItems = [
    { id: 'pedagogy', label: 'Pedagogía' },
    { id: 'affiliatePedagogy', label: 'Pedagogía de Afiliados' },
  ]

  if (locationStatus === 'checking') {
    return <PanelFallback />
  }

  if (locationStatus !== 'granted') {
    return <LocationRequired status={locationStatus} onRequest={requestLocation} onLogout={onLogout} />
  }

  return (
    <AdminLayout items={menuItems} activeItem={activeItem} onSelectItem={setActiveItem} user={user} onLogout={onLogout} subtitle="Panel de Pedagogo">
      <Suspense fallback={<PanelFallback />}>
        {activeItem === 'pedagogy' && <PedagogyFieldPanel />}
        {activeItem === 'affiliatePedagogy' && <AffiliatePedagogyFieldPanel />}
      </Suspense>
    </AdminLayout>
  )
}

export default PedagogoDashboard
