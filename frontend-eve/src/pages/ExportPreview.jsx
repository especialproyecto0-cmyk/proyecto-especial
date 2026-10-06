import { useEffect, useMemo, useState, lazy, Suspense } from 'react'
import { setPreviewListener, sheetColumns } from '../utils/exportPreview.js'

// Ventana de vista previa de los informes: antes de bajar el archivo se ve
// cómo queda. PDF: las hojas tal cual se imprimen, con Imprimir (computador),
// Compartir (celular: WhatsApp, Drive, imprimir desde el teléfono) y Descargar.
// Excel: las primeras filas de cada hoja y Descargar.
// Se monta una sola vez en App.jsx; los exportadores la abren con
// previewOrSave() (utils/exportPreview.js).

const PdfPages = lazy(() => import('./PdfPages.jsx'))

const EXCEL_PREVIEW_ROWS = 200
const ZOOMS = [
  [1, 'Ajustar'],
  [1.5, '150%'],
  [2, '200%'],
]

const isPhone = () => window.matchMedia?.('(pointer: coarse)').matches ?? false

// Imprimir el PDF sin bajarlo: en un marco oculto, con el diálogo de impresión
// del navegador. Safari no imprime bien un PDF dentro de un marco: ahí se abre en otra pestaña.
function printPdf(blob) {
  const url = URL.createObjectURL(blob)
  const safari = /^((?!chrome|chromium|android|crios|edg).)*safari/i.test(navigator.userAgent)
  if (safari) {
    window.open(url, '_blank')
    return
  }
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.src = url
  frame.onload = () => {
    setTimeout(() => {
      try {
        frame.contentWindow.focus()
        frame.contentWindow.print()
      } catch {
        window.open(url, '_blank')
      }
    }, 150)
  }
  document.body.appendChild(frame)
  // El diálogo de impresión ya copió el documento; se limpia después
  setTimeout(() => {
    frame.remove()
    URL.revokeObjectURL(url)
  }, 120000)
}

function pdfFile(preview) {
  return new File([preview.blob], preview.filename, { type: 'application/pdf' })
}

function canShare(preview) {
  try {
    return preview.kind === 'pdf' && isPhone() && !!navigator.canShare?.({ files: [pdfFile(preview)] })
  } catch {
    return false
  }
}

function ExcelSheets({ sheets }) {
  const [active, setActive] = useState(0)
  const sheet = sheets[Math.min(active, sheets.length - 1)]
  const shown = useMemo(() => sheet.rows.slice(0, EXCEL_PREVIEW_ROWS), [sheet])
  const columns = useMemo(() => sheetColumns(shown), [shown])

  return (
    <div className="bg-white shadow-md rounded">
      {sheets.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto p-2 border-b border-gray-200">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              onClick={() => setActive(i)}
              className={`shrink-0 text-xs px-3 py-1.5 rounded-full border ${
                i === active ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
              }`}
            >
              {s.name} <span className="opacity-70">({s.rows.length})</span>
            </button>
          ))}
        </div>
      )}
      <div className="overflow-auto max-h-[calc(100vh-14rem)]">
        <table className="text-xs border-collapse min-w-full">
          <thead className="sticky top-0">
            <tr>
              {columns.map((c) => (
                <th
                  key={c}
                  className="bg-purple-600 text-white font-medium text-left px-2 py-1.5 whitespace-nowrap border-r border-purple-500"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={i} className={i % 2 ? 'bg-gray-50' : 'bg-white'}>
                {columns.map((c) => (
                  <td key={c} className="px-2 py-1 border-b border-r border-gray-100 whitespace-nowrap text-gray-800">
                    {String(row[c] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.rows.length > EXCEL_PREVIEW_ROWS && (
        <p className="text-xs text-gray-500 px-3 py-2 border-t border-gray-200">
          Aquí se ven las primeras {EXCEL_PREVIEW_ROWS} de {sheet.rows.length.toLocaleString('es-CO')} filas — el Excel trae todas.
        </p>
      )}
    </div>
  )
}

function ExportPreview() {
  const [preview, setPreview] = useState(null)
  const [pages, setPages] = useState(null)
  const [zoom, setZoom] = useState(1)

  useEffect(
    () =>
      setPreviewListener((p) => {
        setPreview(p)
        setPages(null)
        setZoom(1)
      }),
    [],
  )

  useEffect(() => {
    if (!preview) return
    const onKey = (e) => e.key === 'Escape' && setPreview(null)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [preview])

  if (!preview) return null

  const isPdf = preview.kind === 'pdf'
  const isEmpty = preview.kind === 'empty'
  const share = canShare(preview)
  const phone = isPhone()
  const totalRows = isPdf || isEmpty ? 0 : preview.sheets.reduce((s, sh) => s + sh.rows.length, 0)
  const meta = isEmpty
    ? 'Sin datos'
    : isPdf
      ? pages
        ? `${pages} ${pages === 1 ? 'hoja' : 'hojas'} · carta horizontal`
        : 'Preparando…'
      : `Excel · ${preview.sheets.length > 1 ? `${preview.sheets.length} hojas · ` : ''}${totalRows.toLocaleString('es-CO')} filas`

  async function handleShare() {
    try {
      await navigator.share({ files: [pdfFile(preview)], title: preview.filename })
    } catch {
      // se canceló el compartir
    }
  }

  const btn = 'text-sm px-4 py-2 rounded font-medium whitespace-nowrap'
  const actions = isEmpty ? null : (
    <>
      {isPdf && !phone && (
        <button onClick={() => printPdf(preview.blob)} className={`${btn} bg-gray-800 text-white hover:bg-gray-900`}>
          🖨 Imprimir
        </button>
      )}
      {share && (
        <button onClick={handleShare} className={`${btn} bg-gray-800 text-white hover:bg-gray-900 flex-1 sm:flex-none`}>
          Compartir / Imprimir
        </button>
      )}
      <button onClick={() => preview.save()} className={`${btn} bg-purple-600 text-white hover:bg-purple-700 flex-1 sm:flex-none`}>
        Descargar {isPdf ? 'PDF' : 'Excel'}
      </button>
    </>
  )

  return (
    <div className="fixed inset-0 z-[3000] bg-black/60 flex sm:p-4" role="dialog" aria-modal="true" aria-label="Vista previa">
      <div className="bg-gray-100 w-full h-full sm:max-w-6xl sm:mx-auto sm:rounded-xl overflow-hidden flex flex-col shadow-2xl">
        <div className="bg-white border-b border-gray-200 px-3 sm:px-4 py-2.5 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-purple-600">Vista previa</p>
            <p className="text-sm font-medium text-gray-800 truncate" title={preview.filename}>
              {preview.filename}
            </p>
            <p className="text-xs text-gray-500">{meta}</p>
          </div>
          {isPdf && (
            <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label="Tamaño">
              {ZOOMS.map(([z, label]) => (
                <button
                  key={z}
                  onClick={() => setZoom(z)}
                  aria-pressed={zoom === z}
                  className={`text-xs px-2 py-1.5 ${zoom === z ? 'bg-purple-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="hidden sm:flex gap-2">{actions}</div>
          <button
            onClick={() => setPreview(null)}
            className="shrink-0 w-9 h-9 rounded-full text-gray-500 hover:bg-gray-100 text-xl leading-none"
            aria-label="Cerrar vista previa"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-auto p-3 sm:p-6">
          {isEmpty ? (
            <div className="bg-white rounded-lg shadow-md max-w-md mx-auto mt-6 p-6 text-center">
              <p className="text-base font-medium text-gray-800 mb-1">No hay datos con esta selección</p>
              <p className="text-sm text-gray-500">
                Con los filtros y las personas elegidas, este informe sale vacío — no se generó ningún archivo. Prueba con otra selección.
              </p>
            </div>
          ) : isPdf ? (
            <Suspense
              fallback={
                <div className="flex justify-center py-16">
                  <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
                </div>
              }
            >
              <PdfPages blob={preview.blob} zoom={zoom} onPages={setPages} />
            </Suspense>
          ) : (
            <ExcelSheets key={preview.filename} sheets={preview.sheets} />
          )}
        </div>

        {/* En el celular los botones van abajo, a mano del pulgar */}
        {actions && <div className="sm:hidden bg-white border-t border-gray-200 p-3 flex gap-2">{actions}</div>}
      </div>
    </div>
  )
}

export default ExportPreview
