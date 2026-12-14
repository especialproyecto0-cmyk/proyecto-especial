import { useEffect } from 'react'
import api from '../api/axios.js'
import { freshCoords } from '../utils/geolocation.js'
import { ACCESS_UNTIL_EVENT } from '../utils/accessDeadline.js'
import { CAMPAIGN_EVENT } from '../utils/look.js'

const HEARTBEAT_INTERVAL_MS = 30_000 // cada 30 segundos

// Mientras el componente que use este hook esté montado en pantalla (ej. el
// Dashboard después de iniciar sesión), manda un "sigo aquí" al backend cada
// 30 segundos. El backend guarda la hora en lastSeenAt, y así se puede saber
// quién está "en línea" ahora mismo (ver CredentialsPanel.jsx).
//
// withLocation: true (hoy solo lo usa el Pedagogo) — además manda su
// ubicación GPS con cada heartbeat, para el mapa de Pedagogía del Admin. Si
// el navegador no da permiso o falla, igual manda el heartbeat normal, sin
// ubicación — nunca bloquea el "sigo aquí" por esto.
//
// La ubicación se sigue con watchPosition (el aparato avisa cada vez que
// tiene una posición nueva) y el heartbeat manda la última conocida. Antes
// se pedía de cero con getCurrentPosition cada 30s y 10s de espera: en
// iPhone/Safari esa espera se vencía seguido, el heartbeat salía sin
// ubicación, y el Admin nunca veía al Pedagogo en el mapa.
// enabled: false si ya lo manda otra pantalla que la contiene (el líder con pestañas, ver CoordinatorHome)
function useHeartbeat({ withLocation = false, enabled = true } = {}) {
  useEffect(() => {
    if (!enabled) return undefined
    let lastPosition = null
    let watchId = null

    if (withLocation && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          const isFirst = lastPosition === null
          lastPosition = position
          // La primera posición se manda de una vez — no tiene sentido esperar
          // hasta 30s para que el Admin vea dónde está.
          if (isFirst) send()
        },
        () => {
          // Error puntual (sin señal, timeout): se queda con la última que
          // tenga; si es vieja, freshCoords() la descarta solo.
        },
        { maximumAge: 60_000, timeout: 30_000 },
      )
    }

    function send() {
      const coords = withLocation ? freshCoords(lastPosition) : null
      api
        .patch('/users/heartbeat', coords ?? undefined)
        // El servidor responde el plazo de acceso de quien está adentro: el
        // aviso "Tu acceso vence…" (AccessDeadlineBanner) lo escucha.
        .then((res) => {
          window.dispatchEvent(new CustomEvent(ACCESS_UNTIL_EVENT, { detail: res.data?.accessUntil ?? null }))
          // Y cómo debe verse la app (modo discreto, ver utils/look.js)
          if (res.data?.campaign) window.dispatchEvent(new CustomEvent(CAMPAIGN_EVENT, { detail: res.data.campaign }))
        })
        .catch(() => {})
    }

    // Safari pausa los timers con la pantalla bloqueada o en otra app — al
    // volver, se manda de una vez en vez de esperar al siguiente turno.
    function onVisible() {
      if (document.visibilityState === 'visible') send()
    }

    send() // el primero, de una vez, sin esperar 30s
    const intervalId = setInterval(send, HEARTBEAT_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisible)
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    }
  }, [withLocation, enabled])
}

export default useHeartbeat
