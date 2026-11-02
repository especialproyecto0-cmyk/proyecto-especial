import autoTable from 'jspdf-autotable'
import { TABLE_FONT } from './exportOptions.js'
import { addPageNumbers, newDoc, previewPdf, todayStamp } from './reportUtils.js'
import { DATA_ONLY_PARTS, hiddenExcept, partsOfSheets, personSheet, personSheetFilename, photoBox, sheetParts, withoutParts } from './personSheet.js'
import { BRAND } from './pdfTables.js'

// La ficha de una persona en PDF (el contenido lo arma personSheet.js). Sale
// por la vista previa como los informes, en carta vertical la primera vez.
// photo: la foto de la persona arriba a la derecha, junto al nombre
// ({ dataUrl, width, height, label }; ver PrintSheetButton en PersonDetailPanel).
// «Qué sale» (choice.hiddenParts, ver ExportPreview): las partes que se quitan; el
// nombre y la cédula salen siempre. Muchas fichas juntas: una detrás de otra, cada una
// desde una hoja nueva (Informes › Fichas para imprimir).

const PHOTO_BOX = { width: 72, height: 90 }

function render(items, choice) {
  const doc = newDoc(choice?.page)
  const hidden = choice?.hiddenParts ?? []
  items.forEach(({ sheet, photo }, i) => {
    if (i > 0) doc.addPage()
    drawSheet(doc, withoutParts(sheet, hidden), choice, hidden.includes('photo') ? null : photo)
  })
  addPageNumbers(doc)
  return doc
}

function drawSheet(doc, sheet, choice, photo) {
  const font = TABLE_FONT[choice?.page?.size] ?? TABLE_FONT.normal
  const margin = { left: 40, right: 40, bottom: 34 }
  const width = doc.internal.pageSize.getWidth()
  // Con foto, el nombre y lo de arriba dejan su espacio a la derecha
  const box = photo ? photoBox(photo.width, photo.height, PHOTO_BOX.width, PHOTO_BOX.height) : null
  const textWidth = width - 80 - (box ? PHOTO_BOX.width + 14 : 0)
  if (box) {
    const x = width - 40 - box.width
    doc.addImage(photo.dataUrl, 'JPEG', x, 28, box.width, box.height)
    doc.setFontSize(7)
    doc.setTextColor(130)
    doc.text(photo.label, x + box.width / 2, 28 + box.height + 9, { align: 'center' })
  }

  doc.setFontSize(18)
  doc.setTextColor(0)
  doc.text(doc.splitTextToSize(sheet.name, textWidth), 40, 44)
  let y = 44 + doc.splitTextToSize(sheet.name, textWidth).length * 20
  doc.setFontSize(10)
  doc.setTextColor(70)
  doc.text(doc.splitTextToSize(sheet.subtitle, textWidth), 40, y)
  y += 14
  doc.setFontSize(8)
  doc.setTextColor(130)
  doc.text(`Ficha generada: ${new Date().toLocaleString('es-CO')}`, 40, y)
  y += 10
  // Lo de abajo empieza después de la foto
  if (box) y = Math.max(y, 28 + box.height + 16)

  for (const block of sheet.blocks) {
    // El título no queda solo al pie de una hoja
    if (y > doc.internal.pageSize.getHeight() - 90) {
      doc.addPage()
      y = 30
    }
    doc.setFontSize(11)
    doc.setTextColor(...BRAND)
    doc.text(block.title.toUpperCase(), 40, y + 16)
    doc.setDrawColor(...BRAND)
    doc.setLineWidth(0.6)
    doc.line(40, y + 20, width - 40, y + 20)
    y += 26

    if (block.fields) {
      // De a dos datos por renglón: etiqueta | valor | etiqueta | valor
      const body = []
      for (let i = 0; i < block.fields.length; i += 2) {
        const [l1, v1] = block.fields[i]
        const [l2, v2] = block.fields[i + 1] ?? ['', '']
        body.push([l1, String(v1), l2, String(v2)])
      }
      autoTable(doc, {
        body,
        startY: y,
        theme: 'plain',
        styles: { ...font, fontSize: font.fontSize + 1, cellPadding: { top: 3, bottom: 3, left: 0, right: 8 } },
        columnStyles: {
          0: { textColor: 120, cellWidth: 92 },
          1: { textColor: 20 },
          2: { textColor: 120, cellWidth: 92 },
          3: { textColor: 20 },
        },
        margin,
      })
      y = doc.lastAutoTable.finalY + 6
    } else if (block.table) {
      if (block.table.length === 0) {
        doc.setFontSize(9)
        doc.setTextColor(150)
        doc.text(block.empty ?? 'Sin datos', 40, y + 10)
        y += 22
        continue
      }
      const columns = Object.keys(block.table[0])
      autoTable(doc, {
        head: [columns],
        body: block.table.map((row) => columns.map((c) => String(row[c] ?? ''))),
        startY: y,
        styles: font,
        headStyles: { fillColor: BRAND, textColor: 255 },
        alternateRowStyles: { fillColor: [248, 248, 248] },
        margin,
        rowPageBreak: 'avoid',
        didParseCell: (data) => {
          if (data.row.section === 'body' && data.row.raw.some((cell) => /^TOTAL\b/.test(String(cell)))) {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.fillColor = [230, 230, 230]
          }
        },
      })
      y = doc.lastAutoTable.finalY + 8
    }
  }
}

export function printPersonSheet(detail, features, photo = null) {
  const sheet = personSheet(detail, features)
  // columns vacío: la ficha no tiene columnas que elegir, solo papel, letra y qué sale
  previewPdf(personSheetFilename(detail, todayStamp()), [], (choice) => render([{ sheet, photo }], choice), {
    defaultPage: { orientation: 'portrait' },
    parts: sheetParts(sheet, !!photo),
    dataOnlyParts: DATA_ONLY_PARTS,
  })
}

// Muchas fichas en un PDF (Informes › Fichas para imprimir). people: [{ detail, photo }];
// keepParts: lo que se marcó antes (null: todo). Sale solo eso, aunque alguien tenga otro rol
// con partes que no estaban entre las casillas; en la vista previa se puede cambiar
export function printPersonSheets(people, features, { filename, keepParts = null } = {}) {
  const items = people.map(({ detail, photo }) => ({ sheet: personSheet(detail, features), photo }))
  const withPhoto = items.some((it) => it.photo)
  const parts = partsOfSheets(
    items.map((it) => it.sheet),
    withPhoto,
  )
  previewPdf(filename, [], (choice) => render(items, choice), {
    defaultPage: { orientation: 'portrait' },
    parts,
    dataOnlyParts: DATA_ONLY_PARTS,
    startHiddenParts: hiddenExcept(parts, keepParts),
  })
}
