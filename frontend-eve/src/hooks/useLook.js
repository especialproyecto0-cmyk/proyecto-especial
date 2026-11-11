import { useSyncExternalStore } from 'react'
import { currentLook, subscribeLook } from '../utils/look.js'

// Cómo se ve la app ahora (EVE o el nombre neutro del modo discreto, ver utils/look.js)
export default function useLook() {
  return useSyncExternalStore(subscribeLook, currentLook)
}
