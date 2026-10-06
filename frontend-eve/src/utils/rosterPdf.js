import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { previewPdf } from './reportUtils.js'

// PDF del Detallado de Planillas, hecho para imprimir y repartir en campo:
// hoja carta horizontal, letra pequeña pero legible (7 pt), filas de una o dos
// líneas — caben ~30 afiliados por hoja y 9 afiliados ocupan un tercio, no la
// hoja entera. Cada página dice de qué Líder es y "Página X de Y", para que
// una hoja suelta se sepa a quién devolverla.
//
// person: { cedula, name, phone, address, neighborhood, census }
//   census: { department, municipality, zone, locality, place, placeAddress, table }
//   o null si no está en el censo; censusNote dice por qué ('No encontrado en el censo'…).

const PURPLE = [124, 58, 237]
const PURPLE_SOFT = [237, 233, 254]
const PURPLE_DARK = [76, 29, 149]
const MARGIN = 28 // ≈ 1 cm

// Anchos fijos que suman el ancho útil de la hoja carta horizontal (792 − 2 × 28 = 736 pt):
// la tabla se ve igual con 5 o con 500 afiliados, y una columna vacía (ej. Barrio) no se aplasta.
const PERSON_COLUMNS = [
  { key: 'n', head: '#', width: 20, halign: 'right' },
  { key: 'cedula', head: 'Cédula', width: 50 },
  { key: 'name', head: 'Nombre', width: 104 },
  { key: 'phone', head: 'Teléfono', width: 50 },
  { key: 'address', head: 'Dirección', width: 84 },
  { key: 'neighborhood', head: 'Barrio', width: 52 },
]
const CENSUS_COLUMNS = [
  { key: 'department', head: 'Departamento', width: 54 },
  { key: 'municipality', head: 'Municipio', width: 64 },
  { key: 'zone', head: 'Zona', width: 24, halign: 'center' },
  { key: 'locality', head: 'Localidad', width: 52 },
  { key: 'place', head: 'Puesto', width: 92 },
  { key: 'placeAddress', head: 'Dirección del puesto', width: 66 },
  { key: 'table', head: 'Mesa', width: 24, halign: 'center' },
]
export const ROSTER_COLUMNS = [...PERSON_COLUMNS, ...CENSUS_COLUMNS]

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// nameHead: 'Apellidos y nombres' cuando la lista va ordenada por apellido
export function rosterHead(nameHead = 'Nombre') {
  return [
    [
      { content: 'AFILIADO', colSpan: PERSON_COLUMNS.length },
      { content: 'LUGAR DE VOTACIÓN (según el censo)', colSpan: CENSUS_COLUMNS.length },
    ],
    ROSTER_COLUMNS.map((c) => (c.key === 'name' ? nameHead : c.head)),
  ]
}

// Una fila por afiliado. Si no está en el censo, en vez de repetir "No
// encontrado" en las 7 columnas de votación (eso hacía filas altísimas), sale
// una sola celda que las ocupa todas.
export function personRow(person, n) {
  const row = [n, person.cedula, person.name, person.phone, person.address, person.neighborhood].map((v) => String(v ?? ''))
  if (person.census) return [...row, ...CENSUS_COLUMNS.map((c) => String(person.census[c.key] ?? ''))]
  return [
    ...row,
    {
      content: person.censusNote || 'No encontrado en el censo',
      colSpan: CENSUS_COLUMNS.length,
      styles: { fontStyle: 'italic', textColor: 120 },
    },
  ]
}

// Todo junto: una sola tabla; cada Líder arranca con una franja que dice de quién es.
export function combinedBody(groups) {
  const body = []
  let n = 0
  for (const g of groups) {
    body.push([
      {
        content: `LÍDER: ${g.leaderName} (CC ${g.leaderCedula})   ·   Coordinador: ${g.coordName}   ·   ${plural(g.people.length, 'afiliado', 'afiliados')}`,
        colSpan: ROSTER_COLUMNS.length,
        styles: { fillColor: PURPLE_SOFT, textColor: PURPLE_DARK, fontStyle: 'bold', fontSize: 7.5, halign: 'left' },
      },
    ])
    for (const p of g.people) body.push(personRow(p, ++n))
  }
  return body
}

function censusCounts(people) {
  const found = people.filter((p) => p.census).length
  return `${found} en censo · ${people.length - found} sin censo`
}

function tableOptions(doc, { nameHead, ...extra }) {
  const columnStyles = Object.fromEntries(
    ROSTER_COLUMNS.map((c, i) => [i, { ...(c.width ? { cellWidth: c.width } : {}), ...(c.halign ? { halign: c.halign } : {}) }]),
  )
  return {
    head: rosterHead(nameHead),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7,
      cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
      lineColor: 215,
      lineWidth: 0.4,
      textColor: 30,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: { fillColor: PURPLE, textColor: 255, fontStyle: 'bold', fontSize: 7, halign: 'left' },
    alternateRowStyles: { fillColor: [247, 247, 247] },
    columnStyles,
    margin: { left: MARGIN, right: MARGIN, top: 46, bottom: 30 },
    rowPageBreak: 'avoid',
    didParseCell: (data) => {
      // Primera fila del encabezado: los dos bloques, centrados y en un morado más claro
      if (data.section === 'head' && data.row.index === 0) {
        data.cell.styles.halign = 'center'
        data.cell.styles.fillColor = PURPLE_DARK
        data.cell.styles.fontSize = 6.5
      }
    },
    ...extra,
  }
}

// Encabezado de la primera hoja: título, de quién es, filtros y el total en un
// recuadro a la derecha (que nunca se corta, aunque los nombres sean largos).
function drawHeader(doc, { kicker, title, lines, count, countLabel, countDetail }) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const boxWidth = 132
  const textWidth = pageWidth - MARGIN * 2 - boxWidth - 16

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...PURPLE)
  doc.text(kicker.toUpperCase(), MARGIN, 32)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(130)
  doc.text(`Generado: ${new Date().toLocaleString('es-CO')}`, pageWidth - MARGIN, 32, { align: 'right' })

  let y = 50
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.setTextColor(20)
  for (const line of doc.splitTextToSize(title, textWidth)) {
    doc.text(line, MARGIN, y)
    y += 16
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(70)
  for (const text of lines.filter(Boolean)) {
    for (const line of doc.splitTextToSize(text, textWidth)) {
      doc.text(line, MARGIN, y)
      y += 12
    }
  }

  // Recuadro con el total
  const boxX = pageWidth - MARGIN - boxWidth
  doc.setDrawColor(...PURPLE)
  doc.setFillColor(...PURPLE_SOFT)
  doc.roundedRect(boxX, 40, boxWidth, 46, 4, 4, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(...PURPLE_DARK)
  doc.text(String(count), boxX + 10, 62)
  const countWidth = doc.getTextWidth(String(count))
  doc.setFontSize(9)
  doc.text(countLabel, boxX + 14 + countWidth, 62)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(90)
  doc.text(countDetail, boxX + 10, 77)

  return Math.max(y, 86) + 8
}

// Encabezado corto de las hojas que siguen, para que ninguna quede sin dueño.
function drawContinuationHeader(doc, text) {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(60)
  doc.text(doc.splitTextToSize(text, doc.internal.pageSize.getWidth() - MARGIN * 2)[0], MARGIN, 32)
}

function drawFooters(doc, labelByPage) {
  const total = doc.getNumberOfPages()
  const pageWidth = doc.internal.pageSize.getWidth()
  const y = doc.internal.pageSize.getHeight() - 16
  for (let page = 1; page <= total; page++) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(140)
    if (labelByPage[page]) doc.text(doc.splitTextToSize(labelByPage[page], pageWidth / 2)[0], MARGIN, y)
    doc.text(`Página ${page} de ${total}`, pageWidth - MARGIN, y, { align: 'right' })
  }
}

// groups: [{ leaderName, leaderCedula, coordName, coordCedula, people: [person] }]
// filterLine: los filtros elegidos, en palabras ('' si no hay ninguno).
// sortLine: cómo está ordenado ("Orden: líderes por … · afiliados por …").
// nameHead: título de la columna del nombre ('Apellidos y nombres' si se ordenó por apellido).
export function exportRosterPdf({ groups, combined, filterLine, sortLine, nameHead, filename }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' })
  const labelByPage = {}
  const people = groups.flatMap((g) => g.people)

  if (combined) {
    const coordCount = new Set(groups.map((g) => g.coordCedula).filter(Boolean)).size
    const startY = drawHeader(doc, {
      kicker: 'Detallado de planillas',
      title: 'Todos los afiliados del filtro',
      lines: [
        `${plural(groups.length, 'líder', 'líderes')} de ${plural(coordCount, 'coordinador', 'coordinadores')}`,
        filterLine && `Filtro: ${filterLine}`,
        sortLine,
      ],
      count: people.length,
      countLabel: people.length === 1 ? 'afiliado' : 'afiliados',
      countDetail: censusCounts(people),
    })
    autoTable(
      doc,
      tableOptions(doc, {
        nameHead,
        body: combinedBody(groups),
        startY,
        didDrawPage: () => {
          const page = doc.getCurrentPageInfo().pageNumber
          labelByPage[page] = 'Detallado de planillas · todo junto'
          if (page > 1)
            drawContinuationHeader(doc, `Detallado de planillas — continúa (${plural(people.length, 'afiliado', 'afiliados')} en total)`)
        },
      }),
    )
  } else {
    groups.forEach((g, index) => {
      if (index > 0) doc.addPage() // cada Líder empieza en hoja nueva, para repartirla
      const firstPage = doc.getNumberOfPages()
      const startY = drawHeader(doc, {
        kicker: 'Detallado de planillas',
        title: `Líder: ${g.leaderName}`,
        lines: [
          `CC ${g.leaderCedula}   ·   Coordinador: ${g.coordName}${g.coordCedula ? ` (CC ${g.coordCedula})` : ''}`,
          filterLine && `Filtro: ${filterLine}`,
          sortLine,
        ],
        count: g.people.length,
        countLabel: g.people.length === 1 ? 'afiliado' : 'afiliados',
        countDetail: censusCounts(g.people),
      })
      autoTable(
        doc,
        tableOptions(doc, {
          nameHead,
          body: g.people.map((p, i) => personRow(p, i + 1)),
          startY,
          didDrawPage: () => {
            const page = doc.getCurrentPageInfo().pageNumber
            labelByPage[page] = `Líder: ${g.leaderName} (CC ${g.leaderCedula})`
            if (page > firstPage)
              drawContinuationHeader(
                doc,
                `Líder: ${g.leaderName} (CC ${g.leaderCedula}) — continúa · ${plural(g.people.length, 'afiliado', 'afiliados')}`,
              )
          },
        }),
      )
    })
  }

  drawFooters(doc, labelByPage)
  previewPdf(doc, filename)
}
