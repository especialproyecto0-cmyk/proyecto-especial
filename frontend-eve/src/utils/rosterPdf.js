import autoTable from 'jspdf-autotable'
import { newDoc } from './pdfTables.js'
import { canonical } from './exportOptions.js'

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
// Las que se pueden quitar en la vista previa (el # siempre va)
export const ROSTER_CHOOSABLE = ROSTER_COLUMNS.filter((c) => c.key !== 'n').map((c) => c.head)

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

const SIZES = {
  compacta: { font: 6.3, pad: 2 },
  normal: { font: 7, pad: 2.5 },
  grande: { font: 8.5, pad: 3 },
}

// Las columnas que van (según lo elegido en la vista previa) con su ancho
// repartido en el ancho útil de la hoja: quitar una columna le da su espacio a
// las demás, y en oficio u horizontal/vertical la tabla siempre llena la hoja.
export function makeLayout(columnChoice, width = 736, size = 'normal') {
  const hidden = new Set(columnChoice?.hidden ?? [])
  const keep = (c) => c.key === 'n' || !hidden.has(canonical(c.head))
  const total = [...PERSON_COLUMNS, ...CENSUS_COLUMNS].filter(keep).reduce((sum, c) => sum + c.width, 0)
  const scaled = (cols) => cols.filter(keep).map((c) => ({ ...c, width: (c.width * width) / total }))
  const person = scaled(PERSON_COLUMNS)
  const census = scaled(CENSUS_COLUMNS)
  return { person, census, all: [...person, ...census], ...(SIZES[size] ?? SIZES.normal) }
}
const FULL = makeLayout(null)

// nameHead: 'Apellidos y nombres' cuando la lista va ordenada por apellido
export function rosterHead(nameHead = 'Nombre', layout = FULL) {
  return [
    [
      ...(layout.person.length > 0 ? [{ content: 'AFILIADO', colSpan: layout.person.length }] : []),
      ...(layout.census.length > 0 ? [{ content: 'LUGAR DE VOTACIÓN (según el censo)', colSpan: layout.census.length }] : []),
    ],
    layout.all.map((c) => (c.key === 'name' ? nameHead : c.head)),
  ]
}

// Una fila por afiliado. Si no está en el censo, en vez de repetir "No
// encontrado" en las 7 columnas de votación (eso hacía filas altísimas), sale
// una sola celda que las ocupa todas.
export function personRow(person, n, layout = FULL) {
  const values = { n, ...person }
  const row = layout.person.map((c) => String(values[c.key] ?? ''))
  if (layout.census.length === 0) return row
  if (person.census) return [...row, ...layout.census.map((c) => String(person.census[c.key] ?? ''))]
  return [
    ...row,
    {
      content: person.censusNote || 'No encontrado en el censo',
      colSpan: layout.census.length,
      styles: { fontStyle: 'italic', textColor: 120 },
    },
  ]
}

// Todo junto: una sola tabla; cada Líder arranca con una franja que dice de quién es.
export function combinedBody(groups, layout = FULL) {
  const body = []
  let n = 0
  for (const g of groups) {
    body.push([
      {
        content: `LÍDER: ${g.leaderName} (CC ${g.leaderCedula})   ·   Coordinador: ${g.coordName}   ·   ${plural(g.fullCount ?? g.people.length, 'afiliado', 'afiliados')}`,
        colSpan: layout.all.length,
        styles: { fillColor: PURPLE_SOFT, textColor: PURPLE_DARK, fontStyle: 'bold', fontSize: layout.font + 0.5, halign: 'left' },
      },
    ])
    for (const p of g.people) body.push(personRow(p, ++n, layout))
  }
  return body
}

function censusCounts(people) {
  const found = people.filter((p) => p.census).length
  return `${found} en censo · ${people.length - found} sin censo`
}

function tableOptions(doc, { nameHead, layout, ...extra }) {
  const columnStyles = Object.fromEntries(
    layout.all.map((c, i) => [i, { ...(c.width ? { cellWidth: c.width } : {}), ...(c.halign ? { halign: c.halign } : {}) }]),
  )
  return {
    head: rosterHead(nameHead, layout),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: layout.font,
      cellPadding: { top: layout.pad, bottom: layout.pad, left: 3, right: 3 },
      lineColor: 215,
      lineWidth: 0.4,
      textColor: 30,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: { fillColor: PURPLE, textColor: 255, fontStyle: 'bold', fontSize: layout.font, halign: 'left' },
    alternateRowStyles: { fillColor: [247, 247, 247] },
    columnStyles,
    margin: { left: MARGIN, right: MARGIN, top: 46, bottom: 30 },
    rowPageBreak: 'avoid',
    didParseCell: (data) => {
      // Primera fila del encabezado: los dos bloques, centrados y en un morado más claro
      if (data.section === 'head' && data.row.index === 0) {
        data.cell.styles.halign = 'center'
        data.cell.styles.fillColor = PURPLE_DARK
        data.cell.styles.fontSize = layout.font - 0.5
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

function drawFooters(doc, labelByPage, preview = false) {
  const total = doc.getNumberOfPages()
  const pageWidth = doc.internal.pageSize.getWidth()
  const y = doc.internal.pageSize.getHeight() - 16
  for (let page = 1; page <= total; page++) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(140)
    if (labelByPage[page]) doc.text(doc.splitTextToSize(labelByPage[page], pageWidth / 2)[0], MARGIN, y)
    doc.text(preview ? `Página ${page} · vista previa` : `Página ${page} de ${total}`, pageWidth - MARGIN, y, { align: 'right' })
  }
}

// El PDF (lo abre exportRosterPdf, en reportUtils.js; uno grande se arma
// aparte en workers/pdfWorker.js). params:
// groups: [{ leaderName, leaderCedula, coordName, coordCedula, people: [person] }]
// filterLine: los filtros elegidos, en palabras ('' si no hay ninguno).
// sortLine: cómo está ordenado ("Orden: líderes por … · afiliados por …").
// nameHead: título de la columna del nombre ('Apellidos y nombres' si se ordenó por apellido).
// preview: solo las primeras filas (vista previa de uno grande).
// progress(done, total): opcional, va avisando cuántas filas lleva.
export function renderRoster({ groups, combined, filterLine, sortLine, nameHead, preview, totalPeople }, choice, progress) {
  const doc = newDoc(choice?.page)
  let done = 0
  const total = countRosterRows({ groups }) + (combined ? groups.length : 0)
  const didDrawCell = progress
    ? (data) => {
        if (data.section === 'body' && data.column.index === 0) progress(++done, total)
      }
    : undefined
  const layout = makeLayout(choice?.columns, doc.internal.pageSize.getWidth() - MARGIN * 2, choice?.page?.size)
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
      count: totalPeople ?? people.length,
      countLabel: (totalPeople ?? people.length) === 1 ? 'afiliado' : 'afiliados',
      countDetail: preview ? 'vista previa' : censusCounts(people),
    })
    autoTable(
      doc,
      tableOptions(doc, {
        nameHead,
        layout,
        body: combinedBody(groups, layout),
        startY,
        didDrawCell,
        didDrawPage: () => {
          const page = doc.getCurrentPageInfo().pageNumber
          labelByPage[page] = 'Detallado de planillas · todo junto'
          if (page > 1)
            drawContinuationHeader(
              doc,
              `Detallado de planillas — continúa (${plural(totalPeople ?? people.length, 'afiliado', 'afiliados')} en total)`,
            )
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
        count: g.fullCount ?? g.people.length,
        countLabel: (g.fullCount ?? g.people.length) === 1 ? 'afiliado' : 'afiliados',
        countDetail: g.fullCount ? 'vista previa' : censusCounts(g.people),
      })
      autoTable(
        doc,
        tableOptions(doc, {
          nameHead,
          layout,
          body: g.people.map((p, i) => personRow(p, i + 1, layout)),
          startY,
          didDrawCell,
          didDrawPage: () => {
            const page = doc.getCurrentPageInfo().pageNumber
            labelByPage[page] = `Líder: ${g.leaderName} (CC ${g.leaderCedula})`
            if (page > firstPage)
              drawContinuationHeader(
                doc,
                `Líder: ${g.leaderName} (CC ${g.leaderCedula}) — continúa · ${plural(g.fullCount ?? g.people.length, 'afiliado', 'afiliados')}`,
              )
          },
        }),
      )
    })
  }

  drawFooters(doc, labelByPage, preview)
  return doc
}

export const countRosterRows = ({ groups }) => groups.reduce((sum, g) => sum + g.people.length, 0)

// Las primeras `limit` personas: los líderes completos que quepan y el siguiente recortado
export function firstRosterRows(params, limit) {
  const groups = []
  let left = limit
  for (const g of params.groups) {
    if (left <= 0) break
    // fullCount: cuántos tiene de verdad, para que el total no salga recortado
    groups.push({ ...g, people: g.people.slice(0, left), ...(g.people.length > left ? { fullCount: g.people.length } : {}) })
    left -= Math.max(g.people.length, 1)
  }
  return { ...params, preview: true, totalPeople: countRosterRows(params), groups }
}
