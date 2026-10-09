import { countRows, firstRows, renderJob } from './pdfTables.js'
import { countRosterRows, firstRosterRows, renderRoster } from './rosterPdf.js'

// Los PDF de informes que pueden ser grandes, por tipo: 'table' (una tabla),
// 'grouped' (una por grupo) y 'roster' (Detallado de Planillas). Lo usan la
// vista previa (reportUtils.js) y el worker que arma el archivo completo
// (workers/pdfWorker.js) — sin nada de la ventana, para que corra en los dos.

export function renderPdf(kind, job, choice, progress) {
  return kind === 'roster' ? renderRoster(job, choice, progress) : renderJob(kind, job, choice, progress)
}

export const countPdfRows = (kind, job) => (kind === 'roster' ? countRosterRows(job) : countRows(job))

export const firstPdfRows = (kind, job, limit) => (kind === 'roster' ? firstRosterRows(job, limit) : firstRows(job, limit))
