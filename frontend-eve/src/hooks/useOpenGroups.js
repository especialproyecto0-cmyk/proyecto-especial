import { useState } from 'react'

// Abrir/cerrar grupos: con pocos, todos abiertos; con muchos, cerrados (se
// abren de a uno) — salvo al buscar, que se abren los que tienen resultados.
export default function useOpenGroups() {
  const [open, setOpen] = useState(() => new Set())
  const [closed, setClosed] = useState(() => new Set())
  const isOpen = (key, byDefault) => (byDefault ? !closed.has(key) : open.has(key))
  const toggle = (key, byDefault) => {
    const flip = (set) => {
      const next = new Set(set)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    }
    if (byDefault) setClosed(flip)
    else setOpen(flip)
  }
  return { isOpen, toggle }
}
