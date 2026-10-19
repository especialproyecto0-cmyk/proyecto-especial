import * as XLSX from 'xlsx'
import { previewOrSave } from './exportPreview.js'
import { applyColumns } from './exportOptions.js'
import { ALL_COLUMNS, excelRows, startColumns } from './digitizerSheets.js'

// Los Excel del modo planilla (ver digitizerSheets.js). La fila 1 son los
// títulos (los de la carga masiva, tal cual) y no hay nada encima: así se
// pega en el Excel maestro o se sube directo.

const sheetOf = (rows, columns) => XLSX.utils.json_to_sheet(rows, { header: columns })

// "Hoja" de Excel: máximo 31 letras, sin / \ ? * [ ] :, y sin repetirse
function sheetName(text, used) {
  const base =
    String(text || 'Planilla')
      .replace(/[:\\/?*[\]]/g, ' ')
      .trim()
      .slice(0, 31) || 'Planilla'
  let name = base
  for (let i = 2; used.has(name); i++) name = `${base.slice(0, 27)} (${i})`
  used.add(name)
  return name
}

// El digitador: un toque y se descarga, con las columnas que guardó el Admin.
// parts: [{ title, rows }] — una hoja por planilla (una sola si es una).
export function saveSheetsExcel(parts, columns, filename) {
  const workbook = XLSX.utils.book_new()
  const used = new Set()
  for (const part of parts)
    XLSX.utils.book_append_sheet(workbook, sheetOf(excelRows(part.rows, columns), columns), sheetName(part.title, used))
  XLSX.writeFile(workbook, filename)
}

// El Admin: la vista previa de Informes, empezando por las columnas guardadas
// (puede cambiarlas para esta descarga). Todo en una sola hoja, como la
// quiere la carga masiva.
export function previewSheetsExcel(rows, columns, filename) {
  if (rows.length === 0) return previewOrSave({ kind: 'empty', filename })
  const all = excelRows(rows, ALL_COLUMNS)
  previewOrSave({
    kind: 'excel',
    filename,
    columns: ALL_COLUMNS,
    startColumns: startColumns(columns),
    build: (options) => {
      const chosen = applyColumns(all, options?.columns)
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(chosen), 'Planillas')
      return { sheets: [{ name: 'Planillas', rows: chosen }], save: () => XLSX.writeFile(workbook, filename) }
    },
  })
}
