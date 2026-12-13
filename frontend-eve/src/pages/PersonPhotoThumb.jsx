import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { titleCaseName } from '../utils/homeSummary.js'

// La foto de la persona (la de registro, no la del volante) en las listas del verificador de otra campaña: una miniatura
// que se toca para verla grande. photo: { thumb, full } (ver backend campaign-verify/verify-photos.ts). Si la miniatura no
// está (fotos de antes), se usa la grande; sin foto, «Sin foto».

export function PersonPhotoThumb({ photo, name, size = 'w-10 h-10' }) {
  const [open, setOpen] = useState(false)
  const [src, setSrc] = useState(photo?.thumb || photo?.full || null)
  if (!photo || !src)
    return (
      <span
        className={`${size} shrink-0 rounded-md bg-field text-[10px] leading-tight text-ink-2 flex items-center justify-center text-center`}
      >
        Sin foto
      </span>
    )
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Ver la foto de ${name}`}
        className={`${size} shrink-0 rounded-md overflow-hidden bg-field`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => (photo.full && src !== photo.full ? setSrc(photo.full) : setSrc(null))}
          className="w-full h-full object-cover"
        />
      </button>
      {open && <PhotoZoom src={photo.full || src} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}

export function PhotoZoom({ src, name, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div
      className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-label={`Foto de ${name}`}
    >
      <figure className="flex flex-col items-center gap-2 max-w-full max-h-full" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={`Foto de ${name}`} className="max-w-[92vw] max-h-[80vh] object-contain rounded-card-sm bg-surface" />
        <figcaption className="text-[14px] text-white">{titleCaseName(name)}</figcaption>
      </figure>
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar la foto"
        className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white/90 text-ink text-2xl"
      >
        ×
      </button>
    </div>,
    document.body,
  )
}
