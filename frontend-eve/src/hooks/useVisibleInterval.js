import { useEffect, useRef } from 'react'

// Refresco automático que se PAUSA cuando la pantalla no se ve (teléfono
// bloqueado, otra app u otra pestaña) y refresca de una vez al volver. Antes
// los paneles seguían pidiendo datos cada 15 s con la pantalla apagada:
// batería y datos del celular gastados en algo que nadie estaba mirando.
//
// callback: lo que se repite (puede ser async). Se usa siempre la última
// versión, sin reiniciar el reloj en cada render.
export default function useVisibleInterval(callback, ms) {
  const saved = useRef(callback)
  useEffect(() => {
    saved.current = callback
  }, [callback])

  useEffect(() => {
    let id = null
    const tick = () => saved.current()
    const start = () => {
      if (id === null) id = setInterval(tick, ms)
    }
    const stop = () => {
      if (id !== null) clearInterval(id)
      id = null
    }
    function onVisibility() {
      if (document.visibilityState === 'visible') {
        tick() // al volver, se pone al día de una vez
        start()
      } else {
        stop()
      }
    }
    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [ms])
}
