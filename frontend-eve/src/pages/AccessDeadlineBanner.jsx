import { useEffect, useState } from 'react'
import { ACCESS_BANNER_EVENT, ACCESS_UNTIL_EVENT, accessBanner, accessBannerHidden } from '../utils/accessDeadline.js'

// Plazo de acceso de quien está adentro (Credenciales › Plazo), arriba:
// - azul, mientras falte más de un día: "📅 Tu acceso es hasta el martes 20/10…".
//   Se puede cerrar; vuelve a salir si el Admin le cambia el plazo (se guarda
//   cuál fecha cerró, no "cerré el aviso").
// - naranja, con menos de 24 horas: "⏱ Tu acceso vence hoy a las 6:15 p. m.".
//   No se cierra.
// El plazo llega con cada heartbeat (ver useHeartBeat): si el Admin lo cambia,
// el aviso se actualiza solo en el siguiente. Va pegado arriba al bajar (ver TopBanners).
// En Digitar del coordinador no sale: ahí va junto con el plazo de digitar (ver hideAccessBanner).
const DISMISSED_KEY = 'eve:accessInfoDismissed'

function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

function AccessDeadlineBanner() {
  const [accessUntil, setAccessUntil] = useState(null)
  const [dismissed, setDismissed] = useState(readDismissed)
  const [, setTick] = useState(0)
  const [hidden, setHidden] = useState(accessBannerHidden)

  useEffect(() => {
    const onUpdate = (e) => setAccessUntil(e.detail ?? null)
    const onHidden = () => setHidden(accessBannerHidden())
    window.addEventListener(ACCESS_UNTIL_EVENT, onUpdate)
    window.addEventListener(ACCESS_BANNER_EVENT, onHidden)
    // Cada minuto vuelve a mirar la hora (pasar de azul a naranja sin que cambie el plazo)
    const id = setInterval(() => setTick((t) => t + 1), 60_000)
    return () => {
      window.removeEventListener(ACCESS_UNTIL_EVENT, onUpdate)
      window.removeEventListener(ACCESS_BANNER_EVENT, onHidden)
      clearInterval(id)
    }
  }, [])

  const banner = accessBanner(accessUntil)
  if (!banner || hidden) return null

  if (banner.tone === 'soon') {
    return (
      <div
        role="status"
        className="bg-orange-50 border-b border-orange-300 text-orange-900 text-sm px-4 py-2 print:hidden"
      >
        ⏱ {banner.text}
      </div>
    )
  }

  if (dismissed === accessUntil) return null
  function dismiss() {
    setDismissed(accessUntil)
    try {
      localStorage.setItem(DISMISSED_KEY, accessUntil)
    } catch {
      // sin almacenamiento: se cierra solo por ahora
    }
  }
  return (
    <div
      role="status"
      className="bg-blue-50 border-b border-blue-200 text-blue-900 text-sm pl-4 pr-1 flex items-center gap-2 print:hidden"
    >
      <span aria-hidden="true">📅</span>
      <span className="flex-1 min-w-0 py-2">{banner.text}</span>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Cerrar el aviso del plazo"
        className="shrink-0 w-11 h-11 flex items-center justify-center text-xl text-blue-800 hover:text-blue-950"
      >
        ×
      </button>
    </div>
  )
}

export default AccessDeadlineBanner
