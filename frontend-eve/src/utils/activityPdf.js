import autoTable from 'jspdf-autotable'
import { addPageNumbers, BRAND, newDoc } from './pdfTables.js'

// «Descargar» › PDF de la actividad de un coordinador o de un digitador: un resumen para imprimir o
// mandar (los totales, los plazos y la tabla día por día). La lista de cada persona va en el Excel.
// job: { title, subtitle, range, tiles: [[texto, valor]], plazos: [[plazo, estado]], head, body }

export function activityPdf(job) {
  const doc = newDoc({ orientation: 'portrait' })
  const width = doc.internal.pageSize.getWidth()
  let y = 46
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(29)
  doc.text(job.title, 40, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(80)
  y += 16
  if (job.subtitle) {
    doc.text(doc.splitTextToSize(job.subtitle, width - 80), 40, y)
    y += 14
  }
  doc.text(`${job.range} · Generado el ${new Date().toLocaleString('es-CO')}`, 40, y)
  y += 10
  doc.setDrawColor(29)
  doc.setLineWidth(1)
  doc.line(40, y, width - 40, y)
  y += 12

  autoTable(doc, {
    head: [job.tiles.map(([label]) => label)],
    body: [job.tiles.map(([, value]) => value)],
    startY: y,
    styles: { fontSize: 10, halign: 'center', cellPadding: 5 },
    headStyles: { fillColor: [245, 245, 247], textColor: 60, fontStyle: 'normal', fontSize: 8.5 },
    bodyStyles: { fontStyle: 'bold', fontSize: 12 },
    margin: { left: 40, right: 40 },
  })
  y = doc.lastAutoTable.finalY + 18

  const section = (text) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(29)
    doc.text(text, 40, y)
    doc.setFont('helvetica', 'normal')
    y += 6
  }

  if (job.plazos.length) {
    section('Plazos')
    autoTable(doc, {
      head: [['Plazo', 'Estado']],
      body: job.plazos,
      startY: y,
      styles: { fontSize: 9.5 },
      headStyles: { fillColor: BRAND, textColor: 255 },
      margin: { left: 40, right: 40, bottom: 34 },
    })
    y = doc.lastAutoTable.finalY + 18
  }

  section('Día por día')
  autoTable(doc, {
    head: [job.head],
    body: job.body.length ? job.body : [[{ content: 'No hay actividad en esas fechas', colSpan: job.head.length }]],
    startY: y,
    styles: { fontSize: 9.5 },
    headStyles: { fillColor: BRAND, textColor: 255 },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 40, right: 40, bottom: 34 },
    rowPageBreak: 'avoid',
  })
  addPageNumbers(doc)
  return doc
}
