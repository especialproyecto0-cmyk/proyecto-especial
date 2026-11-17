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
      // Solo lee (GET); la ficha de este equipo va en un encabezado, no en la dirección
      setStatus((await api.get('/auth/two-factor', trusted ? { headers: { 'X-Eve-Trusted': trusted } } : undefined)).data)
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
