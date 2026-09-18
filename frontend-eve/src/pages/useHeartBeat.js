import { useEffect } from 'react'
import api from '../api/axios.js'

const HEARTBEAT_INTERVAL_MS = 30_000 // cada 30 segundos

// Mientras el componente que use este hook esté montado en pantalla (ej. el
// Dashboard después de iniciar sesión), manda un "sigo aquí" al backend cada
// 30 segundos. El backend guarda la hora en lastSeenAt, y así se puede saber
// quién está "en línea" ahora mismo (ver CredentialsPanel.jsx).
function useHeartbeat() {
  useEffect(() => {
    // Un heartbeat inmediato al montar, para no esperar 30s para el primero
    api.patch('/users/heartbeat').catch(() => {})

    const intervalId = setInterval(() => {
      api.patch('/users/heartbeat').catch(() => {})
    }, HEARTBEAT_INTERVAL_MS)

    return () => clearInterval(intervalId)
  }, [])
}

export default useHeartbeat