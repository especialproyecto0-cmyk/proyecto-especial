import { useEffect, useId } from 'react'
import { createPortal } from 'react-dom'

// Pregunta de confirmación de la app, en vez de confirm() del navegador (que
// arriba muestra la dirección de la página, "eve-sigma-five.vercel.app dice",
// y se ve feo). Úsala con useConfirm (hooks/useConfirm.jsx).
// Va directo al <body>: el menú lateral se abre con un transform, y un "fixed"
// adentro quedaría del ancho del menú en vez de cubrir la pantalla.
// danger: el botón de confirmar en rojo (quitar, borrar).
function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancelar', danger = false, onConfirm, onCancel }) {
  const id = useId()

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70] p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={message ? `${id}-text` : undefined}
        className="bg-surface rounded-card p-5 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
          {title}
        </p>
        {message && (
          <p id={`${id}-text`} className="text-sm text-ink-2 mt-1.5">
            {message}
          </p>
        )}
        <div className="flex gap-2 mt-5">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="h-11 px-4 rounded-lg border border-gray-300 text-[15px] text-ink-2 hover:bg-field"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 h-11 px-4 rounded-lg text-white text-[15px] font-medium ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-accent hover:bg-accent-hover'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default ConfirmDialog
