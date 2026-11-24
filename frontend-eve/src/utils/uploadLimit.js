// El tope de lo que se sube (Excel de cargas, cruce externo, registros del censo; el de «Digitar sin
// internet», 10 MB). El servidor lo revisa igual (backend-eve/src/shared/upload-file.ts, hallazgo n.º 19):
// aquí se avisa antes, sin esperar a que el archivo termine de subir.
export const UPLOAD_MAX_MB = 500
// El Excel lleno de «Digitar sin internet» (hasta 3.000 filas)
export const OFFLINE_EXCEL_MAX_MB = 10

// Mismo texto que el servidor
export function tooBigText(maxMb = UPLOAD_MAX_MB) {
  return `El archivo pesa más de ${maxMb} MB. Pártelo en varios y súbelos por separado.`
}

// El aviso si se pasa del tope; si no, ''
export function fileTooBig(file, maxMb = UPLOAD_MAX_MB) {
  return file && file.size > maxMb * 1024 * 1024 ? tooBigText(maxMb) : ''
}
