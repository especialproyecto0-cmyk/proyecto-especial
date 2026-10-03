import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import { classifyGeoError } from '../utils/geolocation.js'

function PanelFallback() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

// Sin navigator.userAgent en otro lado del código — primera vez que hace
// falta distinguir Android de iPhone, para mostrarle a cada quien los pasos
// de SU celular primero (el otro sigue ahí, solo colapsado, por si falla la
// detección o alguien lo lee desde otro aparato).
function detectOS() {
  const ua = navigator.userAgent || ''
  if (/android/i.test(ua)) return 'android'
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios'
  return 'other'
}

function LocationSteps({ os }) {
  const [expanded, setExpanded] = useState(os === 'other' ? 'android' : os)

  return (
    <div className="mt-4 text-left">
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setExpanded('android')}
          className={`text-xs px-2 py-1 rounded ${expanded === 'android' ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600'}`}
        >
          Pasos para Android
        </button>
        <button
          onClick={() => setExpanded('ios')}
          className={`text-xs px-2 py-1 rounded ${expanded === 'ios' ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-600'}`}
        >
          Pasos para iPhone
        </button>
      </div>

      {expanded === 'android' ? (
        <ol className="text-xs text-gray-600 list-decimal list-inside space-y-1">
          <li>Toca el candado (o los 3 puntos) junto a la dirección, arriba del navegador.</li>
          <li>Entra a "Información del sitio" o "Permisos" y activa "Ubicación".</li>
          <li>Si no aparece esa opción, ve a Ajustes del teléfono → Apps → Chrome → Permisos → Ubicación → Permitir.</li>
          <li>Revisa también que la Ubicación del teléfono esté prendida (Ajustes → Ubicación).</li>
          <li>Vuelve aquí y toca "Reintentar".</li>
        </ol>
      ) : (
        <ol className="text-xs text-gray-600 list-decimal list-inside space-y-1">
          <li>Ve a Ajustes del iPhone → Privacidad y Seguridad → Localización, y actívala.</li>
          <li>Baja hasta Safari (o el navegador que uses) y elige "Preguntar" o "Permitir".</li>
          <li>Vuelve a esta página y toca "Reintentar".</li>
        </ol>
      )}
    </div>
  )
}

// El trabajo de Pedagogía depende de la ubicación (mapa del Admin, ubicación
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
        : 'Este panel necesita saber dónde estás, para que el Admin sepa dónde estás trabajando.'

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
        {(status === 'denied' || status === 'needed') && <LocationSteps os={detectOS()} />}
        <button onClick={onLogout} className="block mx-auto mt-3 text-xs text-gray-400 hover:underline">
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}

// Envuelve el panel de un Pedagogo (Líderes o Afiliados) y decide si hace
// falta pedir ubicación antes de dejarlo entrar — según el interruptor
// "Exigir ubicación" de Configuración (ver SettingsPanel.jsx). Si está
// apagado, entra derecho, sin pedir nada, y el heartbeat va sin ubicación
// (no sale en el mapa de "dónde están", pero tampoco se le exige nada).
function LocationGate({ onLogout, children }) {
  const [settings, setSettings] = useState(null)
  const [locationStatus, setLocationStatus] = useState('checking')

  useEffect(() => {
    api
      .get('/system/settings')
      .then((res) => setSettings(res.data))
      // Si falla, se asume que sí hace falta (el comportamiento de siempre) en vez
      // de dejar pasar a todo el mundo sin pedir nada por un error de red puntual.
      .catch(() => setSettings({ requireLocation: true }))
  }, [])

  useEffect(() => {
    if (!settings?.requireLocation) return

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
      .then((result) => setLocationStatus(result.state === 'granted' ? 'granted' : result.state === 'denied' ? 'denied' : 'needed'))
      .catch(() => setLocationStatus('needed'))
  }, [settings])

  // Solo un permiso negado de verdad bloquea la entrada. Si el permiso está
  // pero el GPS no respondió a tiempo (pasa en iPhone, sobre todo bajo techo),
  // se deja entrar: el seguimiento del heartbeat sigue intentando por detrás.
  // Antes cualquier error caía en "Bloqueaste el permiso", aunque Safari sí
  // lo tuviera.
  function requestLocation() {
    setLocationStatus('requesting')
    navigator.geolocation.getCurrentPosition(
      () => setLocationStatus('granted'),
      (error) => setLocationStatus(classifyGeoError(error) === 'denied' ? 'denied' : 'granted'),
      { timeout: 20_000, maximumAge: 60_000 },
    )
  }

  useHeartbeat({ withLocation: !!settings?.requireLocation && locationStatus === 'granted' })

  if (settings === null) return <PanelFallback />
  if (!settings.requireLocation) return children
  if (locationStatus === 'checking') return <PanelFallback />
  if (locationStatus !== 'granted') return <LocationRequired status={locationStatus} onRequest={requestLocation} onLogout={onLogout} />
  return children
}

export default LocationGate
