import { useEffect, useState } from 'react'
import api from '../api/axios.js'

const CHUNK = 100

// La miniatura de la cara de cada cédula que se ve (null: no tiene foto), para
// reconocer a la persona sin preguntarle el nombre. Pide solo las que faltan,
// de a 100 y con señal; sin señal salen las iniciales.
export default function useNotebookFaces(cedulas, enabled = true) {
  const [faces, setFaces] = useState(() => new Map())
  const key = enabled
    ? cedulas
        .filter((c) => !faces.has(c))
        .slice(0, CHUNK)
        .join(',')
    : ''

  useEffect(() => {
    if (!key) return undefined
    let alive = true
    const ask = key.split(',')
    api
      .post('/notebook/faces', { cedulas: ask })
      .then((res) => {
        if (!alive) return
        setFaces((prev) => {
          const next = new Map(prev)
          for (const c of ask) next.set(c, null)
          for (const f of res.data.faces ?? []) next.set(f.cedula, f.thumb)
          return next
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key])

  return faces
}
