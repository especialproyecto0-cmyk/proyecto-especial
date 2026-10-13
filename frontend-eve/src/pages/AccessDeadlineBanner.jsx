import { useEffect, useState } from 'react'
import { ACCESS_UNTIL_EVENT, accessBannerText } from '../utils/accessDeadline.js'

// "⏱ Tu acceso vence hoy a las 6:15 p. m." — arriba, solo cuando a la cuenta
// le quedan menos de 24 horas de plazo (Credenciales › Plazo). El plazo llega
// con cada heartbeat (ver useHeartBeat), así que si el Admin lo amplía, el
// aviso se va solo en el siguiente.
function AccessDeadlineBanner() {
  const [accessUntil, setAccessUntil] = useState(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    const onUpdate = (e) => setAccessUntil(e.detail ?? null)
    window.addEventListener(ACCESS_UNTIL_EVENT, onUpdate)
    // Cada minuto vuelve a mirar la hora (por si entra en las últimas 24 h sin que cambie el plazo)
    const id = setInterval(() => setTick((t) => t + 1), 60_000)
    return () => {
      window.removeEventListener(ACCESS_UNTIL_EVENT, onUpdate)
      clearInterval(id)
    }
  }, [])

  const text = accessBannerText(accessUntil)
  if (!text) return null
  return (
    <div
      role="status"
      className="sticky top-0 z-[60] bg-orange-50 border-b border-orange-300 text-orange-900 text-sm px-4 py-2 print:hidden"
    >
      ⏱ {text}
    </div>
  )
}

export default AccessDeadlineBanner
