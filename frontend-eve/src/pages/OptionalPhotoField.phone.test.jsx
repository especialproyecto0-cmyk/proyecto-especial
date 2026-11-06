import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import OptionalPhotoField from './OptionalPhotoField.jsx'

// En el celular: con un solo botón sin «capture», Android abre solo la galería y no deja tomar la foto
vi.mock('../hooks/useIsPhone.js', () => ({ default: () => true }))

describe('foto opcional en el celular', () => {
  it('trae «Cámara» (abre la cámara) y «Galería»', () => {
    const html = renderToStaticMarkup(<OptionalPhotoField file={null} onChange={() => {}} who="este afiliado" />)
    expect(html).toContain('Cámara')
    expect(html).toContain('Galería')
    expect(html).toContain('capture="environment"')
    expect(html).toContain('aria-label="Tomar la foto de este afiliado con la cámara"')
    expect(html).toContain('aria-label="Escoger la foto de este afiliado de la galería"')
  })
})
