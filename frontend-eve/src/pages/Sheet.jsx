import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

// Ventana para un formulario corto (pedir digitadores, crear uno, asignarle):
// en el celular sube desde abajo; en el computador, centrada. Va directo al
// <body> como ConfirmDialog, y se cierra con Escape o tocando afuera.
// overFicha: abierta desde la ficha de una persona (que va en una capa más
// alta): va encima de ella, y Escape cierra solo esta ventana. xwide: casi
// todo el ancho del computador (p. ej. el calendario de actividad). Con una
// ventana abierta encima de otra (Descargar sobre el calendario), Escape
// cierra solo la de más arriba.
function Sheet({ title, subtitle, onClose, children, wide = false, xwide = false, overFicha = false }) {
  const id = useId()
  const rootRef = useRef(null)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      const open = document.querySelectorAll('[data-sheet]')
      if (open.length && open[open.length - 1] !== rootRef.current) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      ref={rootRef}
      data-sheet=""
      className={`fixed inset-0 bg-black/50 ${overFicha ? 'z-[1250]' : 'z-[60]'} flex items-end sm:items-center justify-center sm:p-4`}
      data-over-ficha={overFicha || undefined}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className={`bg-surface w-full ${xwide ? 'sm:max-w-6xl' : wide ? 'sm:max-w-xl' : 'sm:max-w-md'} max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-hairline sm:hidden" aria-hidden="true" />
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              {title}
            </p>
            {subtitle && <p className="text-[13px] text-ink-2 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 -mr-2 -mt-1 shrink-0 rounded-full text-ink-2 text-xl leading-none hover:bg-field"
          >
            ×
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export default Sheet
