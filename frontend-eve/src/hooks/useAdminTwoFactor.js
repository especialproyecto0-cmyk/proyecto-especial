import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { trustedFor } from '../utils/trustedDevice.js'

// Verificación en dos pasos del Admin de campaña (docs/contexto.md, punto 48; ver pages/AdminSecurity.jsx).
// Cómo está su verificación. active: la campaña la pide y ya la activó (para pedir el código
// al cerrar sesiones, ver OpenSessions.jsx). Dando soporte, el servidor no la muestra.
export default function useAdminTwoFactor(user) {
  const isAdmin = user?.role === 'admin' && !user?.impersonatedBy
  const username = user?.username
  const [status, setStatus] = useState(null)
  const load = useCallback(async () => {
    if (!isAdmin) return
    try {
      const trusted = trustedFor(username)
      setStatus((await api.post('/auth/two-factor', trusted ? { trusted } : {})).data)
    } catch {
      setStatus(null)
    }
  }, [isAdmin, username])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])
  return { status, active: Boolean(isAdmin && status?.campaignOn && status?.enabledAt), reload: load }
}
