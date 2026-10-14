import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import { locationFailureState } from '../utils/geolocation.js'
import { LogoutButton } from './AccountControls.jsx'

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
const MESSAGES = {
  denied: 'Bloqueaste el permiso de ubicación. Actívalo en la configuración de tu navegador (o del teléfono) para poder entrar.',
  unavailable:
    'Tu teléfono no nos dio la ubicación a tiempo. Revisa que la Localización esté encendida y vuelve a intentar — mejor cerca de una ventana o al aire libre.',
  save_failed: 'Ya tenemos tu ubicación, pero no se pudo guardar. Revisa tu conexión a internet y vuelve a intentar.',
  unsupported: 'Tu navegador no soporta ubicación — no se puede continuar.',
}

function LocationRequired({ status, onRequest, onLogout }) {
  const message =
    MESSAGES[status] ?? 'Este panel necesita saber dónde estás, para que el Admin sepa dónde estás trabajando.'
  const isRetry = status === 'denied' || status === 'unavailable' || status === 'save_failed'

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
            {status === 'requesting' ? 'Buscando tu ubicación...' : isRetry ? 'Reintentar' : 'Activar ubicación'}
          </button>
        )}
        {(status === 'denied' || status === 'needed' || status === 'unavailable') && <LocationSteps os={detectOS()} />}
        <div className="mt-4">
          <LogoutButton onLogout={onLogout} label="Cerrar sesión" />
        </div>
      </div>
    </div>
  )
}

function getPosition(options) {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options))
}

// Envuelve el panel de un Pedagogo (Líderes o Afiliados) y decide si hace
// falta pedir ubicación antes de dejarlo entrar — según el interruptor
// "Exigir ubicación" de Configuración (ver SettingsPanel.jsx). Si está
// apagado, entra derecho, sin pedir nada, y el heartbeat va sin ubicación
// (no sale en el mapa de "dónde están", pero tampoco se le exige nada).
//
// Si está prendido, solo se entra DESPUÉS de que la ubicación quedó guardada
// en el backend (users.lat/lng). Antes se entraba con solo tener el permiso
// (o incluso si el GPS no respondía), y la posición se dejaba para el
// heartbeat de fondo — si ese nunca la conseguía, el Pedagogo trabajaba sin
// que su ubicación se guardara jamás.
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

    // Con el permiso ya dado, se busca y guarda la ubicación de una vez (sin
    // esperar el botón) — pero igual hay que tenerla guardada para entrar.
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((result) => {
        if (result.state === 'granted') captureAndSave()
        else setLocationStatus(result.state === 'denied' ? 'denied' : 'needed')
      })
      .catch(() => setLocationStatus('needed'))
  }, [settings])

  // Pide la posición y la guarda en el backend con el mismo heartbeat que usa
  // el resto del tiempo; solo con las dos cosas hechas se deja entrar. 30s de
  // espera: en iPhone el primer GPS bajo techo puede tardar.
  async function captureAndSave() {
    setLocationStatus('requesting')
    try {
      const position = await getPosition({ timeout: 30_000, maximumAge: 60_000 })
      await api.patch('/users/heartbeat', { lat: position.coords.latitude, lng: position.coords.longitude })
      setLocationStatus('granted')
    } catch (error) {
      setLocationStatus(locationFailureState(error))
    }
  }

  useHeartbeat({ withLocation: !!settings?.requireLocation && locationStatus === 'granted' })

  if (settings === null) return <PanelFallback />
  if (!settings.requireLocation) return children
  if (locationStatus === 'checking') return <PanelFallback />
  if (locationStatus !== 'granted') return <LocationRequired status={locationStatus} onRequest={captureAndSave} onLogout={onLogout} />
  return children
}

export default LocationGate
