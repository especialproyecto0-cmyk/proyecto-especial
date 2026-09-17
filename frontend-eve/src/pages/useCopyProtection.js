import { useEffect } from 'react'

// Bloqueos básicos de "primera línea": esto NO es seguridad real — cualquiera
// que sepa abrir las herramientas de desarrollador (F12) lo salta en segundos.
// Sirve para que alguien SIN conocimientos técnicos no pueda copiar, seleccionar
// texto o hacer clic derecho sin darse cuenta de que existe una forma de saltárselo.
function useCopyProtection() {
  useEffect(() => {
    function blockContextMenu(e) {
      e.preventDefault()
    }

    function blockSelection(e) {
      e.preventDefault()
    }

    function blockCopyCut(e) {
      e.preventDefault()
    }

    function blockShortcuts(e) {
      const key = e.key.toLowerCase()
      // Ctrl+C (copiar), Ctrl+X (cortar), Ctrl+U (ver código fuente), Ctrl+S (guardar página)
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'u', 's'].includes(key)) {
        e.preventDefault()
      }
      // F12 y Ctrl+Shift+I/J/C — accesos directos comunes a las herramientas de desarrollador
      if (e.key === 'F12') {
        e.preventDefault()
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(key)) {
        e.preventDefault()
      }
    }

    document.addEventListener('contextmenu', blockContextMenu)
    document.addEventListener('selectstart', blockSelection)
    document.addEventListener('copy', blockCopyCut)
    document.addEventListener('cut', blockCopyCut)
    document.addEventListener('keydown', blockShortcuts)

    // También por CSS, mientras el componente que use este hook esté montado
    document.body.style.userSelect = 'none'
    document.body.style.webkitUserSelect = 'none'

    // Al salir de esta pantalla (ej. si algún día el Admin comparte el mismo
    // árbol de componentes), quitamos todos los bloqueos — así no afecta a
    // otras partes de la app por accidente
    return () => {
      document.removeEventListener('contextmenu', blockContextMenu)
      document.removeEventListener('selectstart', blockSelection)
      document.removeEventListener('copy', blockCopyCut)
      document.removeEventListener('cut', blockCopyCut)
      document.removeEventListener('keydown', blockShortcuts)
      document.body.style.userSelect = ''
      document.body.style.webkitUserSelect = ''
    }
  }, [])
}

export default useCopyProtection