// Vista previa antes de descargar o imprimir: los exportadores de informes
// (reportUtils.js, rosterPdf.js) no descargan de una vez — le pasan el archivo
// ya armado a la ventana de vista previa (pages/ExportPreview.jsx, montada una
// sola vez en App.jsx), y desde ahí se imprime, se descarga o se comparte.
//
// preview:
//   { kind: 'pdf', filename, columns, build(options) → { blob, save } }
//   { kind: 'excel', filename, columns, build(options) → { sheets: [{ name, rows }], save } }
//   { kind: 'empty', filename }  — no hay filas: se avisa en vez de no hacer nada
// options: papel, letra y columnas elegidas (ver exportOptions.js); build() se
// vuelve a llamar cada vez que se cambian. reorderable: false si las columnas no se pueden mover.
// defaultPage: el papel con el que sale la primera vez, si no es el de siempre (carta horizontal).
// defaultColumns: { hidden, order } — con esas columnas sale la primera vez (y a eso vuelve
// «Restablecer»); lo que se cambie sí se recuerda.
// startColumns: { hidden, order } — empieza con esas columnas y no se recuerda lo que se cambie
// (ej. las planillas de digitación: sus columnas se guardan para la campaña, no en este navegador).
// Si la ventana no está montada (ej. en una prueba), se descarga como se dejó la última vez.

import { DEFAULT_OPTIONS, loadOptions } from './exportOptions.js'

export function startingOptions(preview) {
  if (preview.startColumns) return { ...DEFAULT_OPTIONS, columns: preview.startColumns }
  return preview.columns ? loadOptions(preview.columns, preview.defaultPage, preview.defaultColumns) : DEFAULT_OPTIONS
}

let listener = null

export function setPreviewListener(fn) {
  listener = fn
  return () => {
    if (listener === fn) listener = null
  }
}

export function previewOrSave(preview) {
  if (listener) listener(preview)
  else if (preview.build)
    preview.build(preview.startColumns ? startingOptions(preview) : loadOptions(preview.columns ?? [], preview.defaultPage, preview.defaultColumns)).save()
}

// Columnas de una hoja de Excel en el mismo orden que las pone XLSX.utils.json_to_sheet:
// las del primer renglón y, después, las que vayan apareciendo.
export function sheetColumns(rows) {
  const seen = new Set()
  for (const row of rows) for (const key of Object.keys(row)) seen.add(key)
  return [...seen]
}
