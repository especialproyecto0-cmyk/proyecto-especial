import { useEffect, useRef } from 'react'

// Visor de fotos de toda la app: la foto en grande sobre fondo oscuro, con
// flechas (o deslizando en el celular) para pasar entre varias, y debajo qué
// es. Se cierra con la X, tocando afuera o con Esc.
//
// photos: [{ url, caption }]; index: la que se ve; onIndex(i): cambiar; onClose().
function PhotoViewer({ photos, index, onIndex, onClose }) {
  const touchStart = useRef(null)
  const count = photos.length
  const photo = photos[index]
  const go = (delta) => onIndex?.((index + delta + count) % count)

  // En captura y cortando ahí: con el visor abierto, Esc cierra solo la foto
  // (no la ficha ni el modal que haya debajo, que también escuchan Esc).
  useEffect(() => {
    function onKey(e) {
      const handled = e.key === 'Escape' || (count > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft'))
      if (!handled) return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') onClose()
      else onIndex?.((index + (e.key === 'ArrowRight' ? 1 : -1) + count) % count)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [index, count, onIndex, onClose])

  if (!photo) return null

  const arrow = 'absolute top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 text-white text-2xl hover:bg-black/70'
  return (
    <div
      className="fixed inset-0 bg-black/95 z-[1300] flex flex-col items-center justify-center p-4"
      onClick={(e) => {
        e.stopPropagation() // que no cierre también la ficha o el modal de abajo
        onClose()
      }}
      onTouchStart={(e) => (touchStart.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchStart.current === null || count < 2) return
        const dx = e.changedTouches[0].clientX - touchStart.current
        touchStart.current = null
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1)
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Foto"
      data-photo-viewer=""
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClose()
        }}
        aria-label="Cerrar foto"
        className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/50 text-white text-xl hover:bg-black/70"
      >
        ✕
      </button>
      <img
        src={photo.url}
        alt={photo.caption ?? 'Foto'}
        className="max-w-full max-h-[80vh] object-contain rounded"
        onClick={(e) => e.stopPropagation()}
      />
      {(photo.caption || count > 1) && (
        <p className="text-sm text-white/90 text-center mt-3 px-2" onClick={(e) => e.stopPropagation()}>
          {photo.caption}
          {count > 1 && (
            <span className="text-white/60">
              {photo.caption ? ' · ' : ''}
              {index + 1} de {count}
            </span>
          )}
        </p>
      )}
      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Foto anterior"
            className={`${arrow} left-2 sm:left-4`}
            onClick={(e) => {
              e.stopPropagation()
              go(-1)
            }}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Foto siguiente"
            className={`${arrow} right-2 sm:right-4`}
            onClick={(e) => {
              e.stopPropagation()
              go(1)
            }}
          >
            ›
          </button>
        </>
      )}
    </div>
  )
}

export default PhotoViewer
