import { useState } from 'react'
import { initials } from '../utils/notebook.js'

// La cara de la persona (miniatura redonda) al pasar lista y en la ficha; sin
// foto, o si no carga (sin señal), sus iniciales. strong: coordinador (iniciales
// en azul lleno). Va dentro del botón de la fila: no se toca aparte.
export default function NotebookFace({ name, thumb, strong = false, size = 'w-10 h-10 text-[14px]' }) {
  const [broken, setBroken] = useState(null)
  if (thumb && broken !== thumb) {
    return (
      <img
        src={thumb}
        alt=""
        loading="lazy"
        onError={() => setBroken(thumb)}
        className={`${size} shrink-0 rounded-full object-cover bg-field ${strong ? 'ring-2 ring-accent' : ''}`}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className={`${size} shrink-0 rounded-full flex items-center justify-center font-bold ${strong ? 'bg-accent text-white' : 'bg-accent/15 text-accent'}`}
    >
      {initials(name)}
    </span>
  )
}
