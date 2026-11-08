import { useEffect, useSyncExternalStore } from 'react'

// El aviso de «Sin conexión» de arriba (NoSignalBanner) dice que no se puede
// guardar nada. Una pantalla que sí trabaja sin señal (Pasar lista, en «Mi
// libreta») lo cambia mientras está abierta.

let message = null
const listeners = new Set()

function setMessage(next) {
  message = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useOfflineMessage = () =>
  useSyncExternalStore(
    subscribe,
    () => message,
    () => null,
  )

// En la pantalla que trabaja sin señal: useWorksOffline('Sin conexión: lo que marques…')
export function useWorksOffline(text) {
  useEffect(() => {
    setMessage(text)
    return () => setMessage(null)
  }, [text])
}
