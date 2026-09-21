import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

// rows: array de objetos planos, ej. [{ Nombre: 'Juan', Cédula: '123' }, ...]
export function exportToExcel(rows, sheetName, filename) {
    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
    XLSX.writeFile(workbook, filename)
}

// title: título del reporte, mostrado arriba
// rows: mismo formato que exportToExcel (usamos las llaves del primer objeto como columnas)
export function exportToPdf(title, rows, filename) {
    if (rows.length === 0) return

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt' })

    doc.setFontSize(16)
    doc.text(title, 40, 40)
    doc.setFontSize(9)
    doc.setTextColor(120)
    doc.text(`Generado: ${new Date().toLocaleString('es-CO')}`, 40, 56)

    const columns = Object.keys(rows[0])
    const body = rows.map((row) => columns.map((col) => String(row[col] ?? '')))

    autoTable(doc, {
        head: [columns],
        body,
        startY: 70,
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [124, 58, 237], textColor: 255 }, // morado, a juego con el resto de la app
        alternateRowStyles: { fillColor: [248, 248, 248] },
        margin: { left: 40, right: 40 },
        rowPageBreak: 'avoid', // si una fila alta no cabe entera, pasa completa a la página siguiente en vez de partirse a la mitad
    })

    doc.save(filename)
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

        const worksheet = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ ' ': 'Sin datos' }])
        XLSX.utils.book_append_sheet(workbook, worksheet, finalName)
    })

    XLSX.writeFile(workbook, filename)
}

// groups: [{ sectionTitle: 'Coordinador: Jorge Perez (CC 123)', rows: [...] }, ...]
export function exportGroupedToPdf(title, groups, filename) {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt' })

    groups.forEach((group, index) => {
        if (index > 0) doc.addPage() // cada grupo empieza en una página nueva, nunca se mezclan

        doc.setFontSize(16)
        doc.setTextColor(0)
        doc.text(title, 40, 40)

        doc.setFontSize(12)
        doc.setTextColor(60)
        doc.text(group.sectionTitle, 40, 60)

        doc.setFontSize(9)
        doc.setTextColor(120)
        doc.text(`Generado: ${new Date().toLocaleString('es-CO')}`, 40, 76)

        if (group.rows.length > 0) {
            const columns = Object.keys(group.rows[0])
            const body = group.rows.map((row) => columns.map((col) => String(row[col] ?? '')))

            autoTable(doc, {
                head: [columns],
                body,
                startY: 90,
                styles: { fontSize: 8, cellPadding: 4 },
                headStyles: { fillColor: [124, 58, 237], textColor: 255 },
                alternateRowStyles: { fillColor: [248, 248, 248] },
                margin: { left: 40, right: 40 },
                rowPageBreak: 'avoid', // si una fila alta no cabe entera, pasa completa a la página siguiente en vez de partirse a la mitad
                didParseCell: (data) => {
                    // Si la fila contiene la palabra "TOTAL" en alguna celda, la resaltamos en negrita
                    if (data.row.section === 'body' && data.row.raw.includes('TOTAL')) {
                        data.cell.styles.fontStyle = 'bold'
                        data.cell.styles.fillColor = [230, 230, 230]
                    }
                },
            })
        } else {
            doc.setFontSize(10)
            doc.setTextColor(150)
            doc.text('Sin líderes asignados', 40, 100)
        }
    })

    doc.save(filename)
}