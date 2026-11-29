import { useEffect, useState } from 'react'
import { useOfflineMessage } from '../utils/offlineScreen.js'
import { NoticeBox } from './NoticeBox.jsx'

// Para los roles que no son digitador: mientras no hay conexión, un aviso
// arriba (ver TopBanners). El digitador tiene el suyo, con lo guardado sin
// señal (ver OfflineQueueBar.jsx).
// inline: dentro de la página de campo (el coordinador), con la misma caja de los otros avisos
function NoSignalBanner({ inline = false }) {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  useEffect(() => {
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  // Una pantalla que sí trabaja sin señal (Pasar lista) pone su propio aviso (ver utils/offlineScreen.js)
  const custom = useOfflineMessage()
  if (!offline) return null
  const text = custom ?? 'Sin conexión: lo que ves puede no estar al día y no se puede guardar nada hasta que vuelva.'
  if (inline)
    return (
      <NoticeBox tone="warn" icon="📴">
        {text}
      </NoticeBox>
    )
  return (
    <div role="status" className="bg-amber-50 border-b border-amber-300 text-amber-900 text-sm px-4 py-2 print:hidden">
      📴 {text}
    </div>
  )
}

export default NoSignalBanner
