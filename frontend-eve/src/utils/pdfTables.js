import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { PAPERS, TABLE_FONT, applyColumns, columnsOf } from './exportOptions.js'

// El azul de la marca (el mismo --brand-600/50/800 de index.css). Los PDF no
// leen las variables de la pantalla, por eso va repetido aquí en RGB.
export const BRAND = [0, 102, 204]
export const BRAND_SOFT = [238, 245, 252]
export const BRAND_DARK = [0, 69, 144]

// Las tablas de los informes en PDF: una sola tabla (tablePdf) o una por grupo,
// cada grupo en hoja nueva (groupedPdf). Es el mismo código para la vista
// previa (en la página) y para el archivo completo de un informe grande, que
// se arma aparte en workers/pdfWorker.js sin congelar la pantalla — por eso
// aquí no hay nada de la ventana ni del navegador.
//
// job: { title, rows, subtitle } o { title, groups, subtitle }
// choice: papel, letra y columnas elegidas (ver exportOptions.js)
// progress(done, total): opcional, va avisando cuántas filas lleva

// Hoja nueva con el papel y la orientación elegidos (por defecto, carta horizontal).
// Comprimido: el General de Afiliados completo pasa de 169 MB a unos 15 MB.
export function newDoc(page = {}) {
  return new jsPDF({
    orientation: page.orientation ?? 'landscape',
    unit: 'pt',
    format: PAPERS[page.paper]?.format ?? 'letter',
    compress: true,
  })
}

// "Página X de Y" abajo, para que las hojas impresas no se revuelvan. En la
// vista previa de un informe grande (solo sus primeras filas) no se sabe Y.
export function addPageNumbers(doc, preview = false) {
  const total = doc.getNumberOfPages()
  const width = doc.internal.pageSize.getWidth()
  const y = doc.internal.pageSize.getHeight() - 16
  for (let page = 1; page <= total; page++) {
    doc.setPage(page)
    doc.setFontSize(7)
    doc.setTextColor(140)
    doc.text(preview ? `Página ${page} · vista previa` : `Página ${page} de ${total}`, width - 40, y, { align: 'right' })
  }
}

// Escribe un texto que puede ser largo sin que se salga de la hoja: lo parte
// en renglones. Devuelve dónde sigue (y).
function writeWrapped(doc, text, y, { size, color, lineHeight }) {
  doc.setFontSize(size)
  doc.setTextColor(color)
  const lines = doc.splitTextToSize(text, doc.internal.pageSize.getWidth() - 80)
  lines.forEach((line, i) => doc.text(line, 40, y + i * lineHeight))
  return y + lines.length * lineHeight
}

const generatedLine = (doc, y) =>
  writeWrapped(doc, `Generado: ${new Date().toLocaleString('es-CO')}`, y, { size: 9, color: 120, lineHeight: 12 })

// Título, renglones opcionales (filtros, modo…) y la fecha. Devuelve dónde empieza la tabla.
function writeHeader(doc, title, subtitle) {
  let y = writeWrapped(doc, title, 40, { size: 16, color: 0, lineHeight: 19 })
  const lines = [subtitle].flat().filter(Boolean)
  if (lines.length > 0) {
    y += 2
    lines.forEach((line) => {
      y = writeWrapped(doc, line, y, { size: 10, color: 60, lineHeight: 13 })
    })
  }
  return generatedLine(doc, y + 2) + 4
}

// Las filas de total ("TOTAL", "TOTAL GENERAL", "Subtotal" en alguna celda) van
// en negrita. Se revisa una vez por fila (antes, la fila entera por cada celda).
function boldTotals(data) {
  if (data.row.section !== 'body') return
  const row = data.row
  if (row.isTotal === undefined) row.isTotal = row.raw.some((cell) => /^(SUB)?TOTAL\b/i.test(String(cell)))
  if (row.isTotal) {
    data.cell.styles.fontStyle = 'bold'
    data.cell.styles.fillColor = [230, 230, 230]
  }
}

// Cuenta las filas dibujadas (una vez por fila, en su primera celda)
function rowCounter(progress, total) {
  if (!progress) return undefined
  let done = 0
  return (data) => {
    if (data.section === 'body' && data.column.index === 0) progress(++done, total)
  }
}

function drawTable(doc, rows, startY, choice, onRow) {
  const chosen = applyColumns(rows, choice?.columns)
  const columns = columnsOf(chosen)
  autoTable(doc, {
    head: [columns],
    body: chosen.map((row) => columns.map((col) => String(row[col] ?? ''))),
    startY,
    styles: TABLE_FONT[choice?.page?.size] ?? TABLE_FONT.normal,
    headStyles: { fillColor: BRAND, textColor: 255 },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 40, right: 40, bottom: 34 },
    rowPageBreak: 'avoid', // si una fila alta no cabe entera, pasa completa a la página siguiente en vez de partirse a la mitad
    didParseCell: boldTotals,
    didDrawCell: onRow,
  })
}

export function tablePdf(job, choice, progress) {
  const doc = newDoc(choice?.page)
  const startY = writeHeader(doc, job.title, job.subtitle)
  drawTable(doc, job.rows, startY, choice, rowCounter(progress, job.rows.length))
  addPageNumbers(doc, job.preview)
  return doc
}

export function groupedPdf(job, choice, progress) {
  const doc = newDoc(choice?.page)
  const onRow = rowCounter(progress, countRows(job))

  job.groups.forEach((group, index) => {
    if (index > 0) doc.addPage() // cada grupo empieza en una página nueva, nunca se mezclan

    let y = writeWrapped(doc, job.title, 40, { size: 16, color: 0, lineHeight: 19 })
    // El título del grupo se parte en renglones si es largo — antes se salía de la hoja
    y = writeWrapped(doc, group.sectionTitle, y + 2, { size: 12, color: 60, lineHeight: 15 })
    ;[job.subtitle]
      .flat()
      .filter(Boolean)
      .forEach((line) => {
        y = writeWrapped(doc, line, y, { size: 10, color: 60, lineHeight: 13 })
      })
    y = generatedLine(doc, y + 2)

    if (group.rows.length > 0) {
      drawTable(doc, group.rows, y + 4, choice, onRow)
    } else {
      doc.setFontSize(10)
      doc.setTextColor(150)
      doc.text(group.emptyText ?? 'Sin líderes asignados', 40, y + 14)
    }
  })

  addPageNumbers(doc, job.preview)
  return doc
}

export const renderJob = (kind, job, choice, progress) => (kind === 'grouped' ? groupedPdf : tablePdf)(job, choice, progress)

export function countRows(job) {
  return job.groups ? job.groups.reduce((sum, g) => sum + g.rows.length, 0) : job.rows.length
}

// Las primeras `limit` filas del informe (para la vista previa de uno grande):
// los grupos completos que quepan y el siguiente recortado.
export function firstRows(job, limit) {
  if (!job.groups) return { ...job, preview: true, rows: job.rows.slice(0, limit) }
  const groups = []
  let left = limit
  for (const group of job.groups) {
    if (left <= 0) break
    groups.push({ ...group, rows: group.rows.slice(0, left) })
    left -= Math.max(group.rows.length, 1)
  }
  return { ...job, preview: true, groups }
}
