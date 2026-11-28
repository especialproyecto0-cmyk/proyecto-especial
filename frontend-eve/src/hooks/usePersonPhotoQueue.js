import { useCallback, useEffect, useRef, useState } from 'react'
import useVisibleInterval from './useVisibleInterval.js'
import { forgetPersonPhoto, isNoSignal, keepPersonPhoto, keptPersonPhotos } from '../utils/personPhotoQueue.js'
import { uploadCoordinatorPersonPhoto } from '../utils/photoUpload.js'
import { mustBeSignedIn, signedInAs } from '../utils/offlineQueue.js'

// La foto de la persona que pone el coordinador (la suya o la de un líder).
// save(cedula, file) la sube; sin señal la guarda en este equipo y responde
// 'kept' (ver personPhotoQueue.js), y se sube sola al volver la señal: al
// abrir, al volver la conexión y cada minuto mientras se ve la pantalla.
// pending: { cédula: dirección para verla } de las que esperan subir.
export default function usePersonPhotoQueue(owner, { onUploaded } = {}) {
  const [pending, setPending] = useState({})
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const urls = useRef({})
  const uploadedRef = useRef(onUploaded)
  useEffect(() => {
    uploadedRef.current = onUploaded
  }, [onUploaded])

  const refresh = useCallback(async () => {
    const kept = await keptPersonPhotos(owner).catch(() => [])
    const next = {}
    for (const p of kept) {
      urls.current[p.cedula] ??= URL.createObjectURL(p.file)
      next[p.cedula] = urls.current[p.cedula]
    }
    setPending(next)
    return kept
  }, [owner])

  const flush = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const kept = await refresh()
      let uploaded = 0
      for (const p of kept) {
        // Salió y entró otra persona mientras subía: lo que falta espera a quien la guardó (ver signedInAs)
        if (!signedInAs(owner)) break
        try {
          await uploadCoordinatorPersonPhoto(p.cedula, p.file, { before: () => mustBeSignedIn(owner) })
          await forgetPersonPhoto(owner, p.cedula)
          uploaded++
        } catch (err) {
          if (isNoSignal(err)) break // todavía sin señal: se intenta otra vez después
          // Un «no» del servidor (ya tenía foto, ya no es su líder…): esa no se sube
          await forgetPersonPhoto(owner, p.cedula)
          setNotice(err.serverMessage || 'Una foto guardada sin señal no se pudo subir. Vuelve a tomarla.')
        }
      }
      if (kept.length) await refresh()
      if (uploaded) uploadedRef.current?.()
    } finally {
      busy.current = false
    }
  }, [owner, refresh])

  useEffect(() => {
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [flush])
  useVisibleInterval(flush, 60_000)
  useEffect(() => {
    const kept = urls.current
    return () => Object.values(kept).forEach((url) => URL.revokeObjectURL(url))
  }, [])

  const save = useCallback(
    async (cedula, file) => {
      try {
        // Sin conexión ni se intenta (ahorra los reintentos): va derecho al equipo
        if (navigator.onLine === false) throw Object.assign(new Error('Sin señal'), { final: false })
        await uploadCoordinatorPersonPhoto(cedula, file)
        return 'saved'
      } catch (err) {
        if (!isNoSignal(err)) throw err
        try {
          await keepPersonPhoto(owner, cedula, file)
        } catch {
          throw new Error('Sin señal, y este celular no deja guardar la foto. Inténtalo cuando vuelva la señal.')
        }
        await refresh()
        return 'kept'
      }
    },
    [owner, refresh],
  )

  return { pending, save, notice, clearNotice: () => setNotice('') }
}
