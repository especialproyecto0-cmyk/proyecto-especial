import { useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

// Las hojas del PDF dibujadas en pantalla (con pdf.js), igual en computador y
// celular — el visor de PDF del navegador no sirve en Android dentro de una
// ventana. Se carga aparte (solo al abrir una vista previa) y cada hoja se
// dibuja cuando se acerca a la pantalla: un informe de 100 hojas abre igual de rápido.
// Se usa la versión "legacy" de pdf.js para que funcione también en celulares viejos.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

// Tope del lienzo de cada hoja (en pixeles reales): más grande, los celulares no lo dibujan.
const MAX_CANVAS_WIDTH = 2600

function PdfPage({ pdf, number, ratio, zoom }) {
  const box = useRef(null)
  const canvas = useRef(null)
  const [near, setNear] = useState(number <= 2)

  useEffect(() => {
    if (near) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [near])

  useEffect(() => {
    if (!near) return
    let task = null
    let cancelled = false
    pdf
      .getPage(number)
      .then((page) => {
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const scale = Math.min((box.current.clientWidth * dpr) / base.width, MAX_CANVAS_WIDTH / base.width)
        const viewport = page.getViewport({ scale })
        canvas.current.width = Math.floor(viewport.width)
        canvas.current.height = Math.floor(viewport.height)
        task = page.render({ canvas: canvas.current, viewport })
        return task.promise
      })
      .catch(() => {}) // se canceló (se cerró la vista o cambió el zoom)
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [near, pdf, number, zoom])

  return (
    <div ref={box} className="bg-white shadow-md mx-auto" style={{ width: `${zoom * 100}%`, aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvas} className="block w-full h-full" aria-label={`Hoja ${number}`} />
    </div>
  )
}

function PdfPages({ blob, zoom, onPages }) {
  const [pdf, setPdf] = useState(null)
  const [ratio, setRatio] = useState(612 / 792)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let loading = null
    blob
      .arrayBuffer()
      .then((data) => {
        loading = pdfjs.getDocument({ data })
        return loading.promise
      })
      .then(async (doc) => {
        const first = await doc.getPage(1)
        const viewport = first.getViewport({ scale: 1 })
        if (cancelled) return
        setRatio(viewport.height / viewport.width)
        setPdf(doc)
        onPages?.(doc.numPages)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      loading?.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onPages solo avisa; el PDF cambia con el blob
  }, [blob])

  if (failed) {
    return (
      <p className="text-center text-sm text-gray-600 py-10">No se pudo mostrar la vista previa, pero puedes descargar el PDF igual.</p>
    )
  }
  if (!pdf) {
    return (
      <div className="flex justify-center py-16">
        <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
      </div>
    )
  }
  return (
    <div className="space-y-4">
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <PdfPage key={i} pdf={pdf} number={i + 1} ratio={ratio} zoom={zoom} />
      ))}
    </div>
  )
}

export default PdfPages
