import { useEffect, useState } from 'react'
import api from '../api/axios.js'

// Cuántas cuentas eliminadas hay (para el botón «Eliminados N», punto 49): se vuelve a
// pedir cuando cambia reloadKey. base: 'users' (Credenciales) o 'digitizers' (Cargas › Digitadores).
export default function useRemovedTotal(base, reloadKey) {
  const [total, setTotal] = useState(0)
  useEffect(() => {
    let alive = true
    api
      .get(`/${base}/removed`, { params: { limit: 0 } })
      .then((res) => alive && setTotal(res.data.total ?? 0))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [base, reloadKey])
  return total
}
