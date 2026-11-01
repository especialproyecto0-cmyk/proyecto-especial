import { addPageNumbers, newDoc } from './pdfTables.js'
import { previewPdf, todayStamp } from './reportUtils.js'
import { photoBox } from './personSheet.js'
import { titleCaseName } from './homeSummary.js'

// «Imprimir hoja de fotos» (ficha del coordinador): las fotos de sus líderes
// con su nombre, cédula y celular, en cuadrícula, para llevarla impresa a una
// reunión. Sale por la vista previa como los informes (vertical la primera vez).
// leaders: [{ cedula, name, phone, image: { dataUrl, width, height } | null }]

const CELL = { width: 112, photo: 128, text: 40, gap: 14 }

const initials = (name) =>
  String(name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()

// Cuántas columnas y filas caben en el papel escogido
export function gridFor(pageWidth, pageHeight, top = 92, margin = 36, bottom = 40) {
  const columns = Math.max(1, Math.floor((pageWidth - 2 * margin + CELL.gap) / (CELL.width + CELL.gap)))
  const rows = Math.max(1, Math.floor((pageHeight - top - bottom + CELL.gap) / (CELL.photo + CELL.text + CELL.gap)))
  return { columns, rows, perPage: columns * rows }
}

function render(coordinator, leaders, choice) {
  const doc = newDoc({ orientation: 'portrait', ...(choice?.page ?? {}) })
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const margin = 36
  const top = 92
  const { columns, perPage } = gridFor(width, height, top, margin)
  const used = columns * CELL.width + (columns - 1) * CELL.gap
  const left = (width - used) / 2
  const withPhoto = leaders.filter((l) => l.image).length

  leaders.forEach((leader, i) => {
    if (i % perPage === 0) {
      if (i > 0) doc.addPage()
      doc.setFontSize(15)
      doc.setTextColor(0)
      doc.text(`Líderes de ${titleCaseName(coordinator)}`, margin, 44)
      doc.setFontSize(9)
      doc.setTextColor(110)
      doc.text(
        `${leaders.length} ${leaders.length === 1 ? 'líder' : 'líderes'} · ${withPhoto} con foto · ${new Date().toLocaleDateString('es-CO')}`,
        margin,
        60,
      )
    }
    const slot = i % perPage
    const x = left + (slot % columns) * (CELL.width + CELL.gap)
    const y = top + Math.floor(slot / columns) * (CELL.photo + CELL.text + CELL.gap)
    doc.setDrawColor(215)
    doc.setFillColor(242, 243, 245)
    doc.rect(x, y, CELL.width, CELL.photo, 'FD')
    if (leader.image) {
      const box = photoBox(leader.image.width, leader.image.height, CELL.width, CELL.photo)
      doc.addImage(leader.image.dataUrl, 'JPEG', x + (CELL.width - box.width) / 2, y + (CELL.photo - box.height) / 2, box.width, box.height)
    } else {
      doc.setFontSize(22)
      doc.setTextColor(150)
      doc.text(initials(leader.name), x + CELL.width / 2, y + CELL.photo / 2, { align: 'center' })
      doc.setFontSize(7)
      doc.text('Sin foto', x + CELL.width / 2, y + CELL.photo / 2 + 14, { align: 'center' })
    }
    doc.setFontSize(8.5)
    doc.setTextColor(0)
    const name = doc.splitTextToSize(titleCaseName(leader.name), CELL.width).slice(0, 2)
    doc.text(name, x, y + CELL.photo + 11)
    doc.setFontSize(7.5)
    doc.setTextColor(100)
    doc.text(`CC ${leader.cedula}${leader.phone ? ` · ${leader.phone}` : ''}`, x, y + CELL.photo + 11 + name.length * 10, {
      maxWidth: CELL.width,
    })
  })
  addPageNumbers(doc)
  return doc
}

export function printLeaderPhotos(coordinator, leaders) {
  const filename = `Fotos de lideres - ${titleCaseName(coordinator)} - ${todayStamp()}.pdf`
  previewPdf(filename, [], (choice) => render(coordinator, leaders, choice), { defaultPage: { orientation: 'portrait' } })
}
