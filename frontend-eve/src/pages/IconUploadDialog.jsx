import { useEffect, useRef, useState } from 'react'
import { ownPreview, squareCrop } from '../utils/neutralIcons.js'

// «Subir el tuyo» (docs/contexto.md, punto 63): escoger una imagen, moverla y acercarla dentro del cuadro, y
// ver cómo queda en la pestaña y en el celular. «Usar este ícono» la deja en la vista previa; la gente la ve
// cuando se guarda. Las imágenes de cada tamaño se arman al guardar (ver neutralIcons.js, ownPngs).
const VIEW = 260
const MAX_FILE = 10 * 1024 * 1024

export default function IconUploadDialog({ onUse, onClose }) {
  const [img, setImg] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ dx: 0, dy: 0 })
  const [error, setError] = useState('')
  const canvasRef = useRef(null)
  const drag = useRef(null)
  const inputRef = useRef(null)

  const crop = img ? squareCrop(img.naturalWidth, img.naturalHeight, zoom, pos.dx, pos.dy) : null

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !img || !crop) return
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, VIEW, VIEW)
    ctx.drawImage(img, crop.sx, crop.sy, crop.side, crop.side, 0, 0, VIEW, VIEW)
  }, [img, crop?.sx, crop?.sy, crop?.side]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError('Escoge una imagen PNG o JPG.')
    if (file.size > MAX_FILE) return setError('Esa imagen pesa demasiado. Escoge una de menos de 10 MB.')
    setError('')
    const url = URL.createObjectURL(file)
    const next = new Image()
    next.onload = () => {
      setImg(next)
      setZoom(1)
      setPos({ dx: 0, dy: 0 })
    }
    next.onerror = () => setError('No se pudo abrir esa imagen. Prueba con otra.')
    next.src = url
  }

  function onPointerDown(e) {
    if (!img) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, start: pos }
  }

  function onPointerMove(e) {
    if (!drag.current || !img || !crop) return
    const perPx = crop.side / VIEW
    const slackX = (img.naturalWidth - crop.side) / 2
    const slackY = (img.naturalHeight - crop.side) / 2
    const clamp = (v) => Math.max(-1, Math.min(1, v))
    const dx = slackX > 0 ? clamp(drag.current.start.dx - ((e.clientX - drag.current.x) * perPx) / slackX) : 0
    const dy = slackY > 0 ? clamp(drag.current.start.dy - ((e.clientY - drag.current.y) * perPx) / slackY) : 0
    setPos({ dx, dy })
  }

  const preview = img && crop ? ownPreview(img, crop, 128) : null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="subir-icono"
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1">
          <h2 id="subir-icono" className="text-lg font-semibold text-gray-800">
            Subir tu ícono
          </h2>
          <p className="text-sm text-gray-600">
            {img
              ? 'Mueve la imagen y acércala hasta que quede como quieres dentro del cuadro.'
              : 'Escoge una imagen PNG o JPG, mejor cuadrada.'}
          </p>
        </div>

        <input ref={inputRef} type="file" accept="image/png,image/jpeg" onChange={pick} className="sr-only" aria-label="Escoger imagen" />

        {img ? (
          <div className="flex flex-wrap items-start gap-5">
            <div className="space-y-3">
              <canvas
                ref={canvasRef}
                width={VIEW}
                height={VIEW}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
                className="block cursor-move touch-none rounded-[60px] border-2 border-purple-500"
                style={{ width: VIEW, height: VIEW }}
                aria-label="Tu imagen, dentro del cuadro que se va a usar. Arrástrala para moverla."
                role="img"
              />
              <label className="block text-sm font-medium text-gray-700">
                Acercar
                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="mt-1 block w-full accent-purple-600"
                />
              </label>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="min-h-[44px] rounded border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Escoger otra imagen
              </button>
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <p className="text-sm font-medium text-gray-800">Así queda</p>
              <div className="flex w-fit items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
                <img src={preview} alt="" className="h-4 w-4" />
                <span className="text-xs text-gray-700">La pestaña</span>
              </div>
              <div className="flex flex-col items-start gap-1">
                <img src={preview} alt="" className="h-16 w-16" />
                <span className="text-xs text-gray-700">La app instalada</span>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs text-gray-600">
                <li>Se guarda como PNG en los tamaños de la pestaña, el iPhone y Android.</li>
                <li>Que no diga EVE ni el nombre de un candidato.</li>
              </ul>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M12 15V5M8 9l4-4 4 4M5 15v3.5h14V15" />
            </svg>
            Escoger imagen
          </button>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded border border-gray-300 px-4 text-sm text-gray-700 hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!img}
            onClick={() => onUse({ img, crop, preview: ownPreview(img, crop, 192) })}
            className="min-h-[44px] rounded bg-purple-600 px-4 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50"
          >
            Usar este ícono
          </button>
        </div>
        <p className="text-right text-xs text-gray-500">Queda en la vista previa; la gente lo ve cuando guardes los cambios.</p>
      </section>
    </div>
  )
}
