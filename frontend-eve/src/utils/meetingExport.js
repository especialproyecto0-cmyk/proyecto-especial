import { EXPORT_COLUMNS, exportName, exportRows, meetingWhen, rolesLine, attendanceView } from './notebook.js'

// El registro de una reunión de «Mi libreta» en Excel o PDF: quién estaba en
// la lista, si llegó y a qué hora, y los que no están en EVE. Se arma en el
// equipo con lo que ya se ve (sirve también sin señal).

export async function downloadMeetingExcel(detail) {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.json_to_sheet(exportRows(detail), { header: EXPORT_COLUMNS })
  sheet['!cols'] = [{ wch: 32 }, { wch: 13 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 28 }, { wch: 34 }, { wch: 8 }, { wch: 11 }]
  XLSX.utils.book_append_sheet(workbook, sheet, 'Asistencia')
  XLSX.writeFile(workbook, `${exportName(detail.meeting)}.xlsx`)
}

export async function downloadMeetingPdf(detail) {
  const [{ default: jsPDF }, { default: autoTable }, { BRAND, BRAND_SOFT, addPageNumbers }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('./pdfTables.js'),
  ])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true })
  const { meeting } = detail
  const view = attendanceView(detail.attendees)
  doc.setFontSize(15)
  doc.setTextColor(30)
  doc.text(meeting.name, 40, 48)
  doc.setFontSize(10)
  doc.setTextColor(90)
  const where = [meeting.place, meetingWhen(meeting.startsAt)].filter(Boolean).join(' · ')
  doc.text(where, 40, 64)
  const guests = detail.guests.length
  doc.text(
    `Llegaron ${view.here} de ${view.total}${guests ? ` · ${guests} ${guests === 1 ? 'no está' : 'no están'} en la campaña` : ''} · ${rolesLine(view.roles)}`,
    40,
    78,
  )
  const rows = exportRows(detail)
  autoTable(doc, {
    startY: 92,
    head: [['Nombre', 'Cédula', 'Celular', 'Rol', 'Coordinador', '¿Llegó?', 'Hora']],
    body: rows.map((r) => [r.Nombre, r.Cédula, r.Celular, r.Rol, r.Coordinador, r['¿Llegó?'], r.Hora]),
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: BRAND, textColor: 255 },
    alternateRowStyles: { fillColor: BRAND_SOFT },
    margin: { left: 40, right: 40, bottom: 36 },
  })
  addPageNumbers(doc)
  doc.save(`${exportName(meeting)}.pdf`)
}
