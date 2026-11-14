import { useEffect, useMemo, useState, lazy, Suspense } from 'react'
import { setPreviewListener, sheetColumns, startingOptions } from '../utils/exportPreview.js'
import { rememberLastOutput } from '../utils/reportFormats.js'
import { parseHash } from '../utils/hashRoute.js'
import { currentScreen, exportPayload, reportExport } from '../utils/sensitiveLog.js'
import {
  DEFAULT_OPTIONS,
  ORIENTATIONS,
  PAPERS,
  SIZES,
  canonical,
  isFixed,
  optionsKey,
  orderedColumns,
  pageLabel,
  saveOptions,
} from '../utils/exportOptions.js'

// Ventana de vista previa de los informes: antes de bajar el archivo se ve
// cómo queda. PDF: las hojas tal cual se imprimen, con Imprimir (computador),
// Compartir (celular: WhatsApp, Drive, imprimir desde el teléfono) y Descargar.
// Excel: las primeras filas de cada hoja y Descargar.
// Arriba se elige cómo sale: papel (carta u oficio), horizontal o vertical,
// tamaño de letra y qué columnas (ver utils/exportOptions.js); el archivo se
// vuelve a armar al cambiar algo, y se recuerda para la próxima vez.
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

function pdfFile(blob, filename) {
  return new File([blob], filename, { type: 'application/pdf' })
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

function canShare(blob, filename) {
  try {
    return !!blob && isPhone() && !!navigator.canShare?.({ files: [pdfFile(blob, filename)] })
  } catch {
    return false
  }
}

// «Qué sale: todo» · «Qué sale: 3 de 5»
const partsLabel = (parts, hidden) => {
  const shown = parts.filter((p) => !hidden.includes(p.id)).length
  return shown === parts.length ? 'Qué sale: todo' : `Qué sale: ${shown} de ${parts.length}`
}

const chip = (active) =>
  `text-xs px-2.5 py-1.5 whitespace-nowrap ${active ? 'bg-purple-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`

// «Qué sale» (la ficha de una persona, ver utils/personSheetPdf.js): las partes que
// salen, con los atajos «Todo» y «Solo los datos». Siempre arranca con todo.
function PartsPicker({ parts, hidden, dataOnly, onChange, onClose }) {
  const hiddenSet = new Set(hidden)
  const toggle = (id) => onChange(hiddenSet.has(id) ? hidden.filter((h) => h !== id) : [...hidden, id])
  const pill = 'text-xs px-2.5 py-1 rounded-full border border-purple-200 text-purple-700 hover:bg-purple-50'
  return (
    <div
      role="dialog"
      aria-label="Qué sale en la ficha"
      className="absolute z-10 left-2 right-2 sm:left-4 sm:right-auto top-full mt-1 sm:w-80 bg-white border border-gray-200 rounded-lg shadow-xl p-3"
    >
      <div className="flex justify-between items-center gap-2 mb-2">
        <p className="text-sm font-medium text-gray-800">Qué sale en la ficha</p>
        <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 px-1" aria-label="Cerrar qué sale">
          ✕
        </button>
      </div>
      <div className="flex gap-2 mb-2">
        <button type="button" onClick={() => onChange([])} className={pill}>
          Todo
        </button>
        {dataOnly?.length > 0 && (
          <button type="button" onClick={() => onChange(parts.map((p) => p.id).filter((id) => !dataOnly.includes(id)))} className={pill}>
            Solo los datos
          </button>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto -mx-1 px-1 space-y-0.5">
        {parts.map((p) => (
          <label key={p.id} className="flex items-start gap-2 py-1.5 px-1 rounded hover:bg-gray-50 cursor-pointer">
            <input type="checkbox" checked={!hiddenSet.has(p.id)} onChange={() => toggle(p.id)} className="accent-purple-600 mt-0.5" />
            <span className="min-w-0">
              <span className="block text-sm text-gray-800">{p.label}</span>
              {p.hint && <span className="block text-xs text-gray-500">{p.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-500 mt-2 pt-2 border-t border-gray-100">El nombre y la cédula salen siempre.</p>
    </div>
  )
}

// Elegir columnas: cuáles salen y (si se puede) en qué orden. El # siempre va.
// resetTo: lo que deja «Restablecer» (si no, todas las columnas en su orden)
function ColumnPicker({ columns, choice, reorderable, resetTo = DEFAULT_OPTIONS.columns, onChange, onClose }) {
  const ordered = orderedColumns(columns, choice).filter((c) => !isFixed(c))
  const hidden = new Set(choice.hidden)
  const visibleCount = ordered.filter((c) => !hidden.has(canonical(c))).length

  function toggle(column) {
    const id = canonical(column)
    if (!hidden.has(id) && visibleCount <= 1) return // al menos una columna
    const next = hidden.has(id) ? choice.hidden.filter((h) => h !== id) : [...choice.hidden, id]
    onChange({ ...choice, hidden: next })
  }
  function move(index, delta) {
    const ids = ordered.map(canonical)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    onChange({ ...choice, order: ids })
  }

  return (
    <div className="absolute z-10 left-2 right-2 sm:left-4 sm:right-auto top-full mt-1 sm:w-80 bg-white border border-gray-200 rounded-lg shadow-xl p-3">
      <div className="flex justify-between items-center mb-2">
        <p className="text-sm font-medium text-gray-800">Columnas que salen</p>
        <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 px-1" aria-label="Cerrar columnas">
          ✕
        </button>
      </div>
      <div className="max-h-72 overflow-y-auto -mx-1 px-1 space-y-0.5">
        {ordered.map((c, i) => (
          <div key={c} className="flex items-center gap-2 py-1 px-1 rounded hover:bg-gray-50">
            <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer text-sm text-gray-700">
              <input type="checkbox" checked={!hidden.has(canonical(c))} onChange={() => toggle(c)} className="accent-purple-600" />
              <span className="truncate">{c}</span>
            </label>
            {reorderable && (
              <span className="flex shrink-0">
                <button
                  type="button"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  className="px-1.5 text-gray-500 disabled:opacity-25"
                  aria-label={`Subir ${c}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === ordered.length - 1}
                  className="px-1.5 text-gray-500 disabled:opacity-25"
                  aria-label={`Bajar ${c}`}
                >
                  ↓
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between mt-2 pt-2 border-t border-gray-100">
        <span className="text-xs text-gray-500">
          {visibleCount} de {ordered.length}
          {!reorderable && ' · el orden de las columnas es fijo'}
        </span>
        <button type="button" onClick={() => onChange(resetTo)} className="text-xs text-purple-600 hover:underline">
          Restablecer
        </button>
      </div>
    </div>
  )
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

// La salida que se está usando en el informe abierto — si se guarda como formato, va con él
function rememberOutput(columns, options) {
  rememberLastOutput(parseHash(window.location.hash).query.informe, { key: optionsKey(columns), options })
}

function ExportPreview() {
  const [preview, setPreview] = useState(null)
  const [options, setOptions] = useState(DEFAULT_OPTIONS)
  // El archivo armado: { preview, options, value: { blob | sheets, save } } — vale
  // solo si es de esta vista previa con estas opciones (si no, se está armando)
  const [result, setResult] = useState(null)
  // Informe grande: el archivo completo, que se arma aparte mientras se ve la
  // vista previa de las primeras filas — { value, progress, file: { blob, pages }, error }
  const [full, setFull] = useState(null)
  const [pages, setPages] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [picking, setPicking] = useState(false)
  // «Qué sale» (la ficha): las partes que se quitan. No se guarda: cada vez arranca con
  // todo (o con lo que se escogió en Fichas para imprimir)
  const [hiddenParts, setHiddenParts] = useState([])
  const [pickingParts, setPickingParts] = useState(false)
  const buildOptions = useMemo(() => (hiddenParts.length ? { ...options, hiddenParts } : options), [options, hiddenParts])

  useEffect(
    () =>
      setPreviewListener((p) => {
        const loaded = startingOptions(p)
        // La ficha de una persona (sin columnas) no es la salida de un informe: no se anota para sus formatos
        if (p.columns?.length && !p.startColumns) rememberOutput(p.columns, loaded)
        setPreview(p)
        setOptions(loaded)
        setPages(null)
        setZoom(1)
        setPicking(false)
        setHiddenParts(p.startHiddenParts ?? [])
        setPickingParts(false)
      }),
    [],
  )

  // Se arma (o se vuelve a armar) el archivo con el papel, la letra y las
  // columnas elegidas. Un instante después de pintar, para que se vea "Preparando…".
  useEffect(() => {
    if (!preview?.build) return
    const timer = setTimeout(() => setResult({ preview, options: buildOptions, value: preview.build(buildOptions) }), 30)
    return () => clearTimeout(timer)
  }, [preview, buildOptions])

  // Apenas sale la vista previa de un informe grande, se empieza a armar el
  // archivo completo (y se cancela si se cierra o se cambian las opciones)
  const fullBuilder = result?.value?.full
  useEffect(() => {
    if (!fullBuilder) return
    const value = result.value
    const job = fullBuilder((progress) => setFull((prev) => (prev?.value === value ? { ...prev, progress } : prev)))
    Promise.resolve().then(() => setFull({ value, progress: 0 }))
    job.promise
      .then((file) => setFull((prev) => (prev?.value === value ? { value, progress: 100, file } : prev)))
      .catch(() => setFull((prev) => (prev?.value === value ? { value, error: true } : prev)))
    return () => job.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se arma una vez por resultado (result.value)
  }, [fullBuilder])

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
  const built = result && result.preview === preview && result.options === buildOptions ? result.value : null

  const isPdf = preview.kind === 'pdf'
  const isEmpty = preview.kind === 'empty'
  const phone = isPhone()
  // Lo que se descarga, imprime o comparte: el archivo completo (en uno grande, cuando termine de armarse)
  const fullState = built?.full && full?.value === built ? full : null
  const fileBlob = built?.full ? (fullState?.file?.blob ?? null) : (built?.blob ?? null)
  const share = isPdf && canShare(fileBlob, preview.filename)
  const totalRows = built?.sheets ? built.sheets.reduce((s, sh) => s + sh.rows.length, 0) : 0
  const fmt = (n) => n.toLocaleString('es-CO')
  const meta = isEmpty
    ? 'Sin datos'
    : !built
      ? 'Preparando…'
      : isPdf && built.partial
        ? `Vista previa de las primeras ${fmt(built.partial.rows)} filas de ${fmt(built.partial.total)} · ${pageLabel(options.page).toLowerCase()}`
        : isPdf
          ? `${pages ? `${pages} ${pages === 1 ? 'hoja' : 'hojas'} · ` : ''}${pageLabel(options.page).toLowerCase()}`
          : `Excel · ${built.sheets.length > 1 ? `${built.sheets.length} hojas · ` : ''}${totalRows.toLocaleString('es-CO')} filas`
  const fullLine = !built?.full
    ? null
    : fullState?.file
      ? `Archivo completo listo: ${fmt(fullState.file.pages)} hojas`
      : fullState?.error
        ? 'No se pudo armar el archivo completo. Cierra y vuelve a intentar.'
        : `Armando el archivo completo… ${fullState?.progress ?? 0}%`

  function change(next) {
    setOptions(next)
    // Con startColumns (ej. las planillas de digitación, que tienen sus columnas
    // guardadas para la campaña) lo que se cambie aquí es solo para esta descarga
    if (preview.columns && !preview.startColumns) {
      saveOptions(preview.columns, next)
      if (preview.columns.length) rememberOutput(preview.columns, next)
    }
  }
  const setPage = (patch) => change({ ...options, page: { ...options.page, ...patch } })
  const choosable = (preview.columns ?? []).filter((c) => !isFixed(c))
  const shownColumns = choosable.filter((c) => !options.columns.hidden.includes(canonical(c))).length

  // Al historial de lo delicado: qué archivo, cuántas filas y qué columnas (nunca los datos)
  const report = (action) => reportExport(exportPayload({ preview, built, options, action, screen: currentScreen() }))

  async function handleShare() {
    try {
      await navigator.share({ files: [pdfFile(fileBlob, preview.filename)], title: preview.filename })
      report('compartir')
    } catch {
      // se canceló el compartir
    }
  }

  const btn = 'text-sm px-4 py-2 rounded font-medium whitespace-nowrap disabled:opacity-50'
  const actions = isEmpty ? null : (
    <>
      {isPdf && !phone && (
        <button
          onClick={() => {
            report('imprimir')
            printPdf(fileBlob)
          }}
          disabled={!fileBlob}
          className={`${btn} bg-gray-800 text-white hover:bg-gray-900`}
        >
          🖨 Imprimir
        </button>
      )}
      {share && (
        <button onClick={handleShare} className={`${btn} bg-gray-800 text-white hover:bg-gray-900 flex-1 sm:flex-none`}>
          Compartir / Imprimir
        </button>
      )}
      <button
        onClick={() => {
          report('descargar')
          if (built.full) downloadBlob(fileBlob, preview.filename)
          else built.save()
        }}
        disabled={!built || (isPdf && !fileBlob)}
        className={`${btn} bg-purple-600 text-white hover:bg-purple-700 flex-1 sm:flex-none`}
      >
        Descargar {isPdf ? 'PDF' : 'Excel'}
      </button>
    </>
  )

  const spinner = (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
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
            {fullLine && (
              <p className={`text-xs ${fullState?.error ? 'text-red-600' : fullState?.file ? 'text-green-700' : 'text-purple-700'}`}>
                {fullLine}
              </p>
            )}
          </div>
          {isPdf && (
            <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label="Tamaño">
              {ZOOMS.map(([z, label]) => (
                <button key={z} onClick={() => setZoom(z)} aria-pressed={zoom === z} className={chip(zoom === z)}>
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

        {/* Cómo sale: columnas (PDF y Excel), y papel, orientación y letra (PDF).
            En el celular la barra se desliza de lado; la lista de columnas va afuera de ella para no recortarse. */}
        {!isEmpty && (
          <div className="relative bg-white border-b border-gray-200">
            <div className="px-3 sm:px-4 py-2 flex items-center gap-2 overflow-x-auto">
              {preview.parts?.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setPickingParts((v) => !v)
                    setPicking(false)
                  }}
                  aria-expanded={pickingParts}
                  className={`shrink-0 text-xs px-3 py-1.5 rounded border ${
                    hiddenParts.length ? 'border-purple-400 bg-purple-50 text-purple-700 font-medium' : 'border-gray-300 bg-white text-gray-700'
                  } hover:bg-gray-50`}
                >
                  {partsLabel(preview.parts, hiddenParts)} ▾
                </button>
              )}
              {choosable.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPicking((v) => !v)}
                  aria-expanded={picking}
                  className="shrink-0 text-xs px-3 py-1.5 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                >
                  Columnas ({shownColumns} de {choosable.length}) ▾
                </button>
              )}
              {isPdf && (
                <>
                  <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label="Papel">
                    {Object.entries(PAPERS).map(([id, p]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPage({ paper: id })}
                        aria-pressed={options.page.paper === id}
                        className={chip(options.page.paper === id)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label="Orientación">
                    {Object.entries(ORIENTATIONS).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPage({ orientation: id })}
                        aria-pressed={options.page.orientation === id}
                        className={chip(options.page.orientation === id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label="Letra">
                    {Object.entries(SIZES).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPage({ size: id })}
                        aria-pressed={options.page.size === id}
                        className={chip(options.page.size === id)}
                      >
                        {id === 'compacta' ? 'A-' : id === 'grande' ? 'A+' : 'A'}
                        <span className="sr-only"> Letra {label.toLowerCase()}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {picking && (
              <ColumnPicker
                columns={preview.columns}
                choice={options.columns}
                reorderable={preview.reorderable !== false}
                resetTo={preview.startColumns ?? preview.defaultColumns}
                onChange={(columns) => change({ ...options, columns })}
                onClose={() => setPicking(false)}
              />
            )}
            {pickingParts && (
              <PartsPicker
                parts={preview.parts}
                hidden={hiddenParts}
                dataOnly={preview.dataOnlyParts}
                onChange={setHiddenParts}
                onClose={() => setPickingParts(false)}
              />
            )}
          </div>
        )}

        <div
          className="flex-1 overflow-auto p-3 sm:p-6"
          onClick={() => {
            if (picking) setPicking(false)
            if (pickingParts) setPickingParts(false)
          }}
        >
          {isEmpty ? (
            <div className="bg-white rounded-lg shadow-md max-w-md mx-auto mt-6 p-6 text-center">
              <p className="text-base font-medium text-gray-800 mb-1">No hay datos con esta selección</p>
              <p className="text-sm text-gray-500">
                Con los filtros y las personas elegidas, este informe sale vacío — no se generó ningún archivo. Prueba con otra selección.
              </p>
            </div>
          ) : !built ? (
            spinner
          ) : isPdf ? (
            <Suspense fallback={spinner}>
              <PdfPages blob={built.blob} zoom={zoom} onPages={setPages} />
            </Suspense>
          ) : (
            <ExcelSheets key={preview.filename} sheets={built.sheets} />
          )}
        </div>

        {/* En el celular los botones van abajo, a mano del pulgar */}
        {actions && <div className="sm:hidden bg-white border-t border-gray-200 p-3 flex gap-2">{actions}</div>}
      </div>
    </div>
  )
}

export default ExportPreview
