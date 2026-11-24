import { describe, expect, it } from 'vitest'
import { fileTooBig, OFFLINE_EXCEL_MAX_MB, tooBigText, UPLOAD_MAX_MB } from './uploadLimit.js'

// El aviso antes de subir (hallazgo n.º 19): el mismo tope y el mismo texto que el servidor
describe('uploadLimit', () => {
  const MB = 1024 * 1024
  it('avisa solo si se pasa del tope', () => {
    expect(fileTooBig({ size: UPLOAD_MAX_MB * MB })).toBe('')
    expect(fileTooBig({ size: UPLOAD_MAX_MB * MB + 1 })).toBe(tooBigText())
    expect(fileTooBig(null)).toBe('')
    expect(fileTooBig({ size: 11 * MB }, OFFLINE_EXCEL_MAX_MB)).toBe(tooBigText(10))
  })

  it('el texto', () => {
    expect(tooBigText()).toBe('El archivo pesa más de 500 MB. Pártelo en varios y súbelos por separado.')
  })
})
