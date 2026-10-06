import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { previewOrSave } from './exportPreview.js'

// Nada se descarga de una vez: primero sale la vista previa (ver exportPreview.js)
export function previewPdf(doc, filename) {
    previewOrSave({ kind: 'pdf', filename, blob: doc.output('blob'), save: () => doc.save(filename) })
}

// Sin filas: la vista previa lo dice (antes el botón no hacía nada y parecía dañado)
function previewEmpty(filename) {
    previewOrSave({ kind: 'empty', filename, save: () => {} })
}

// rows: array de objetos planos, ej. [{ Nombre: 'Juan', Cédula: '123' }, ...]
export function exportToExcel(rows, sheetName, filename) {
    if (rows.length === 0) return previewEmpty(filename)
    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
    previewOrSave({ kind: 'excel', filename, sheets: [{ name: sheetName, rows }], save: () => XLSX.writeFile(workbook, filename) })
}

// Hoja carta horizontal (la que se usa aquí), con "Página X de Y" abajo para
// que las hojas impresas no se revuelvan.
function newDoc() {
    return new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' })
}

function addPageNumbers(doc) {
    const total = doc.getNumberOfPages()
    const width = doc.internal.pageSize.getWidth()
    const y = doc.internal.pageSize.getHeight() - 16
    for (let page = 1; page <= total; page++) {
        doc.setPage(page)
        doc.setFontSize(7)
        doc.setTextColor(140)
        doc.text(`Página ${page} de ${total}`, width - 40, y, { align: 'right' })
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
    y = writeWrapped(doc, `Generado: ${new Date().toLocaleString('es-CO')}`, y + 2, { size: 9, color: 120, lineHeight: 12 })
    return y + 4
}

// title: título del reporte, mostrado arriba
// rows: mismo formato que exportToExcel (usamos las llaves del primer objeto como columnas)
// options.subtitle: renglón(es) bajo el título — ej. el modo o los filtros elegidos
export function exportToPdf(title, rows, filename, options = {}) {
    if (rows.length === 0) return previewEmpty(filename)

    const doc = newDoc()
    const startY = writeHeader(doc, title, options.subtitle)

    const columns = Object.keys(rows[0])
    const body = rows.map((row) => columns.map((col) => String(row[col] ?? '')))

    autoTable(doc, {
        head: [columns],
        body,
        startY,
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [124, 58, 237], textColor: 255 }, // morado, a juego con el resto de la app
        alternateRowStyles: { fillColor: [248, 248, 248] },
        margin: { left: 40, right: 40, bottom: 34 },
        rowPageBreak: 'avoid', // si una fila alta no cabe entera, pasa completa a la página siguiente en vez de partirse a la mitad
        didParseCell: boldTotals,
    })

    addPageNumbers(doc)
    previewPdf(doc, filename)
}

// Las filas de total ("TOTAL", "TOTAL GENERAL", "Subtotal" en alguna celda) van en negrita
function boldTotals(data) {
    if (data.row.section === 'body' && data.row.raw.some((cell) => /^(SUB)?TOTAL\b/i.test(String(cell)))) {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = [230, 230, 230]
    }
}

export function todayStamp() {
    return new Date().toISOString().slice(0, 10)
}

// ---- Exportación AGRUPADA: para reportes donde cada "grupo" (ej. un Coordinador)
// debe quedar separado de los demás — una hoja de Excel por grupo, o una página nueva en el PDF ----

// groups: [{ sheetName: 'Jorge Perez', rows: [...] }, ...]
export function exportGroupedToExcel(groups, filename) {
    const workbook = XLSX.utils.book_new()
    const usedNames = new Set()
    const sheets = []

    groups.forEach(({ sheetName, rows }) => {
        // Los nombres de hoja en Excel no pueden pasar de 31 caracteres ni tener ciertos símbolos
        let safeName = sheetName.replace(/[:\\/?*[\]]/g, '').slice(0, 31) || 'Hoja'

        // Si dos coordinadores tuvieran el mismo nombre truncado, evitamos que se pisen las hojas
        let finalName = safeName
        let suffix = 1
        while (usedNames.has(finalName)) {
            suffix++
            finalName = `${safeName.slice(0, 28)}(${suffix})`
        }
        usedNames.add(finalName)

        const sheetRows = rows.length > 0 ? rows : [{ ' ': 'Sin datos' }]
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows), finalName)
        sheets.push({ name: finalName, rows: sheetRows })
    })

    previewOrSave({ kind: 'excel', filename, sheets, save: () => XLSX.writeFile(workbook, filename) })
}

// groups: [{ sectionTitle: 'Coordinador: Jorge Perez (CC 123)', rows: [...] }, ...]
// options.subtitle: igual que en exportToPdf, se repite en cada página de grupo
export function exportGroupedToPdf(title, groups, filename, options = {}) {
    const doc = newDoc()

    groups.forEach((group, index) => {
        if (index > 0) doc.addPage() // cada grupo empieza en una página nueva, nunca se mezclan

        let y = writeWrapped(doc, title, 40, { size: 16, color: 0, lineHeight: 19 })
        // El título del grupo se parte en renglones si es largo — antes se salía de la hoja
        y = writeWrapped(doc, group.sectionTitle, y + 2, { size: 12, color: 60, lineHeight: 15 })
        ;[options.subtitle].flat().filter(Boolean).forEach((line) => {
            y = writeWrapped(doc, line, y, { size: 10, color: 60, lineHeight: 13 })
        })
        y = writeWrapped(doc, `Generado: ${new Date().toLocaleString('es-CO')}`, y + 2, { size: 9, color: 120, lineHeight: 12 })

        if (group.rows.length > 0) {
            const columns = Object.keys(group.rows[0])
            const body = group.rows.map((row) => columns.map((col) => String(row[col] ?? '')))

            autoTable(doc, {
                head: [columns],
                body,
                startY: y + 4,
                styles: { fontSize: 8, cellPadding: 4 },
                headStyles: { fillColor: [124, 58, 237], textColor: 255 },
                alternateRowStyles: { fillColor: [248, 248, 248] },
                margin: { left: 40, right: 40, bottom: 34 },
                rowPageBreak: 'avoid', // si una fila alta no cabe entera, pasa completa a la página siguiente en vez de partirse a la mitad
                didParseCell: boldTotals,
            })
        } else {
            doc.setFontSize(10)
            doc.setTextColor(150)
            doc.text(group.emptyText ?? 'Sin líderes asignados', 40, y + 14)
        }
    })

    addPageNumbers(doc)
    previewPdf(doc, filename)
}