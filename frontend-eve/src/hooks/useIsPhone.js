import { useEffect, useState } from 'react'
import { isPhone } from '../utils/screen.js'

// true en pantallas de celular (menos de 768px); se actualiza si cambia el
// ancho (girar el teléfono, achicar la ventana). Sirve para pintar SOLO la
// versión que se ve (tarjetas o tabla) en vez de las dos y esconder una.
export default function useIsPhone() {
  const [phone, setPhone] = useState(isPhone)
  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 767px)')
    if (!query) return
    const onChange = () => setPhone(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return phone
}
