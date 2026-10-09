import { renderPdf } from '../utils/pdfRender.js'

// Arma el PDF completo de un informe grande aparte de la página (ver
// buildFullPdf en utils/reportUtils.js): la pantalla no se congela y se va
// avisando el avance. Recibe { kind, job, choice } y devuelve el archivo.
self.onmessage = (event) => {
  const { kind, job, choice } = event.data
  try {
    let last = -1
    const progress = (done, total) => {
      const pct = Math.min(100, Math.floor((done * 100) / total))
      if (pct !== last) {
        last = pct
        self.postMessage({ progress: pct })
      }
    }
    const doc = renderPdf(kind, job, choice, progress)
    const pages = doc.getNumberOfPages()
    const buffer = doc.output('arraybuffer')
    self.postMessage({ buffer, pages }, [buffer])
  } catch (err) {
    self.postMessage({ error: err?.message || String(err) })
  }
}
