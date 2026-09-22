import { useEffect } from 'react'
import api from '../api/axios.js'

const HEARTBEAT_INTERVAL_MS = 30_000 // cada 30 segundos

// Mientras el componente que use este hook esté montado en pantalla (ej. el
// Dashboard después de iniciar sesión), manda un "sigo aquí" al backend cada
// 30 segundos. El backend guarda la hora en lastSeenAt, y así se puede saber
// quién está "en línea" ahora mismo (ver CredentialsPanel.jsx).
//
// withLocation: true (hoy solo lo usa el Pedagogo) — además manda su
// ubicación GPS actual con cada heartbeat, para el mapa de Pedagogía del
// Admin. Si el navegador no da permiso o falla, igual manda el heartbeat
// normal, sin ubicación — nunca bloquea el "sigo aquí" por esto.
function useHeartbeat({ withLocation = false } = {}) {
  useEffect(() => {
    function send() {
      if (!withLocation || !navigator.geolocation) {
        api.patch('/users/heartbeat').catch(() => {})
        return
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          api
            .patch('/users/heartbeat', { lat: position.coords.latitude, lng: position.coords.longitude })
            .catch(() => {})
        },
        () => {
          api.patch('/users/heartbeat').catch(() => {})
        },
        { maximumAge: 60_000, timeout: 10_000 },
      )
    }

    send() // el primero, de una vez, sin esperar 30s
    const intervalId = setInterval(send, HEARTBEAT_INTERVAL_MS)
    return () => clearInterval(intervalId)
  }, [withLocation])
}

export default useHeartbeat
