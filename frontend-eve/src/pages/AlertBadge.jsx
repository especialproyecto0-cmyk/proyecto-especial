import { useEffect, useId, useRef, useState } from 'react'
import { alertsDetail, alertsTitle } from '../utils/coordinatorAlerts.js'

// ⚠ 56: las alertas de un coordinador en poco espacio (Digitadores ›
// Coordinadores). El detalle sale en un recuadro: en el computador al pasar
// el mouse; en el celular (o con clic) al tocarlo, y se cierra al tocar
// afuera o con Escape. Si abajo no cabe, se abre hacia arriba; si a la
// derecha no cabe, hacia la izquierda.

const n = (value) => (value ?? 0).toLocaleString('es-CO')

function AlertBadge({ alerts, name }) {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [place, setPlace] = useState({ up: false, left: false })
  const box = useRef(null)
  const id = useId()
  const open = hover || pinned

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (!box.current?.contains(e.target)) {
        setPinned(false)
        setHover(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setPinned(false)
        setHover(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const total = alerts?.withAlerts ?? 0
  if (!total) return null
  const detail = alertsDetail(alerts)

  // Hacia arriba si abajo no cabe (y arriba hay más espacio); hacia la
  // izquierda si a la derecha no caben los 256 px del recuadro
  function measure() {
    const rect = box.current?.getBoundingClientRect()
    if (!rect) return
    const below = window.innerHeight - rect.bottom
    setPlace({ up: below < 90 + detail.length * 24 && rect.top > below, left: rect.left + 264 > window.innerWidth })
  }

  return (
    <span
      ref={box}
      className="relative inline-block"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return
        measure()
        setHover(true)
      }}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
    >
      <button
        type="button"
        onClick={() => {
          measure()
          setPinned((v) => !v)
        }}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${name}: ${alertsTitle(alerts)}. Ver cuáles`}
        className="h-7 px-2.5 rounded-full border border-amber-300 bg-amber-50 text-amber-900 text-[12.5px] font-semibold hover:bg-amber-100"
      >
        ⚠ {n(total)}
      </button>
      {open && (
        // El espacio entre el ⚠ y el recuadro es parte de él: así el mouse llega sin que se cierre
        <div
          id={id}
          className={`absolute z-30 ${place.left ? 'right-0' : 'left-0'} ${place.up ? 'bottom-full pb-1.5' : 'top-full pt-1.5'}`}
        >
          <div className="w-64 max-w-[calc(100vw-6rem)] rounded-card-sm border border-hairline bg-surface shadow-card p-3 text-[13px] text-ink">
            <p className="font-semibold text-amber-900">⚠ {alertsTitle(alerts)}</p>
            <ul className="mt-1.5 space-y-1">
              {detail.map((d) => (
                <li key={d.kind} className="flex gap-2">
                  <b className="w-10 shrink-0 text-right tabular-nums">{n(d.count)}</b>
                  <span>{d.label}</span>
                </li>
              ))}
            </ul>
            {detail.length > 1 && <p className="mt-2 text-[12px] text-ink-2">Un registro puede tener más de una alerta.</p>}
          </div>
        </div>
      )}
    </span>
  )
}

export default AlertBadge
