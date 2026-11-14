import * as XLSX from 'xlsx'
import { previewOrSave } from './exportPreview.js'
import { applyColumns, columnsOf } from './exportOptions.js'
import { addPageNumbers, newDoc } from './pdfTables.js'
import { countPdfRows, firstPdfRows, renderPdf } from './pdfRender.js'
import { ROSTER_CHOOSABLE } from './rosterPdf.js'
import { bogotaDateInput } from './accessDeadline.js'

export { addPageNumbers, newDoc }

// Nada se descarga de una vez: primero sale la vista previa (ver exportPreview.js).
// render(options) arma el PDF con el papel, la letra y las columnas que se
// elijan ahí (ver exportOptions.js) — se vuelve a llamar cada vez que se cambian.
// columns: todas las columnas que se pueden elegir.
export function previewPdf(filename, columns, render, extra = {}) {
    previewOrSave({
        kind: 'pdf',
        filename,
        columns,
        ...extra,
        build: (options) => {
            const doc = render(options)
            return { blob: doc.output('blob'), save: () => doc.save(filename) }
        },
    })
}

// Sin filas: la vista previa lo dice (antes el botón no hacía nada y parecía dañado)
function previewEmpty(filename) {
    previewOrSave({ kind: 'empty', filename })
}

// rows: array de objetos planos, ej. [{ Nombre: 'Juan', Cédula: '123' }, ...]
// extra: lo demás que entiende la vista previa (ej. defaultColumns, ver exportPreview.js)
export function exportToExcel(rows, sheetName, filename, extra = {}) {
    if (rows.length === 0) return previewEmpty(filename)
    previewOrSave({
        kind: 'excel',
        filename,
        columns: columnsOf(rows),
        ...extra,
        build: (options) => {
            const chosen = applyColumns(rows, options?.columns)
            const workbook = XLSX.utils.book_new()
            XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(chosen), sheetName)
            return { sheets: [{ name: sheetName, rows: chosen }], save: () => XLSX.writeFile(workbook, filename) }
        },
    })
}

// Informe grande: la vista previa sale al instante con las primeras filas, y el
// archivo completo (miles de filas, cientos de hojas) se arma aparte, en
// workers/pdfWorker.js, sin congelar la pantalla. Antes se armaba todo de una
// vez: el General de Afiliados con 40 mil afiliados tardaba más de 30 s en
// mostrar algo, y en el celular podía quedarse sin memoria.
export const PREVIEW_ROWS = 300

// title: título del reporte, mostrado arriba
// rows: mismo formato que exportToExcel (usamos las llaves del primer objeto como columnas)
// options.subtitle: renglón(es) bajo el título — ej. el modo o los filtros elegidos
export function exportToPdf(title, rows, filename, options = {}) {
    if (rows.length === 0) return previewEmpty(filename)
    previewTables(filename, columnsOf(rows), 'table', { title, rows, subtitle: options.subtitle })
}

// Detallado de Planillas (ver rosterPdf.js). Las columnas se pueden quitar en
// la vista previa, pero no mover: van en dos bloques (afiliado / lugar de votación).
export function exportRosterPdf(params) {
    previewTables(params.filename, ROSTER_CHOOSABLE, 'roster', params, { reorderable: false })
}

function previewTables(filename, columns, kind, job, extra = {}) {
    const total = countPdfRows(kind, job)
    // rowCount: cuántas filas lleva (para el historial de lo delicado, ver utils/sensitiveLog.js)
    if (total <= PREVIEW_ROWS) return previewPdf(filename, columns, (choice) => renderPdf(kind, job, choice), { ...extra, rowCount: total })
    previewOrSave({
        kind: 'pdf',
        filename,
        columns,
        rowCount: total,
        ...extra,
        build: (choice) => ({
            blob: renderPdf(kind, firstPdfRows(kind, job, PREVIEW_ROWS), choice).output('blob'),
            partial: { rows: PREVIEW_ROWS, total },
            full: (onProgress) => buildFullPdf(kind, job, choice, onProgress),
            // Sin la ventana de vista previa (pruebas): se arma completo aquí mismo
            save: () => renderPdf(kind, job, choice).save(filename),
        }),
    })
}

// El PDF completo, aparte de la página: { promise → { blob, pages }, cancel }.
// Donde no se pueda (navegador viejo, pruebas), se arma aquí mismo.
export function buildFullPdf(kind, job, choice, onProgress) {
    const here = () =>
        new Promise((resolve) =>
            setTimeout(() => {
                const doc = renderPdf(kind, job, choice)
                resolve({ blob: doc.output('blob'), pages: doc.getNumberOfPages() })
            }, 0),
        )
    let worker = null
    try {
        worker = typeof Worker === 'undefined' ? null : new Worker(new URL('../workers/pdfWorker.js', import.meta.url), { type: 'module' })
    } catch {
        worker = null
    }
    if (!worker) return { promise: here(), cancel: () => {} }

    const promise = new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
            if (data.progress != null) return onProgress?.(data.progress)
            worker.terminate()
            if (data.error) reject(new Error(data.error))
            else resolve({ blob: new Blob([data.buffer], { type: 'application/pdf' }), pages: data.pages })
        }
        // No se pudo arrancar aparte: se arma aquí mismo
        worker.onerror = (event) => {
            event.preventDefault?.()
            worker.terminate()
            here().then(resolve, reject)
        }
    })
    worker.postMessage({ kind, job, choice })
    return { promise, cancel: () => worker.terminate() }
}

// La fecha de hoy en Colombia para el nombre del archivo (antes salía en hora
// universal: después de las 7 de la noche, los archivos llevaban la de mañana)
export function todayStamp(now = new Date()) {
    return bogotaDateInput(now)
}

// ---- Exportación AGRUPADA: para reportes donde cada "grupo" (ej. un Coordinador)
// debe quedar separado de los demás — una hoja de Excel por grupo, o una página nueva en el PDF ----

// groups: [{ sheetName: 'Jorge Perez', rows: [...] }, ...]
export function exportGroupedToExcel(groups, filename, extra = {}) {
    previewOrSave({
        kind: 'excel',
        filename,
        columns: columnsOf(groups.flatMap((g) => g.rows)),
        ...extra,
        build: (options) => groupedWorkbook(groups, filename, options?.columns),
    })
}

function groupedWorkbook(groups, filename, columnChoice) {
    const workbook = XLSX.utils.book_new()
    const usedNames = new Set()
    const sheets = []

    groups.forEach(({ sheetName, rows: allRows }) => {
        const rows = applyColumns(allRows, columnChoice)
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

    return { sheets, save: () => XLSX.writeFile(workbook, filename) }
}

// groups: [{ sectionTitle: 'Coordinador: Jorge Perez (CC 123)', rows: [...] }, ...]
// options.subtitle: igual que en exportToPdf, se repite en cada página de grupo
export function exportGroupedToPdf(title, groups, filename, options = {}) {
    previewTables(filename, columnsOf(groups.flatMap((g) => g.rows)), 'grouped', { title, groups, subtitle: options.subtitle })
}
