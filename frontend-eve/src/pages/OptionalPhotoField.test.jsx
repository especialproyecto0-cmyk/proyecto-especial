import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import OptionalPhotoField, { PhotoResult } from './OptionalPhotoField.jsx'

const render = (props = {}) => renderToStaticMarkup(<OptionalPhotoField file={null} onChange={() => {}} who="este afiliado" {...props} />)

describe('foto opcional en los formularios (Manual y digitador)', () => {
  it('dice que es opcional y, en el computador, un solo botón para escoger la foto', () => {
    const html = render()
    expect(html).toContain('Foto (opcional)')
    expect(html).toContain('📷 Escoger una foto')
    expect(html).toContain('aria-label="Escoger la foto de este afiliado"')
    expect(html).toContain('accept="image/*"')
  })

  it('cómo le fue a la foto después de guardar', () => {
    expect(renderToStaticMarkup(<PhotoResult status="uploading" />)).toContain('Subiendo la foto')
    expect(renderToStaticMarkup(<PhotoResult status="ok" />)).toContain('Con foto')
    expect(renderToStaticMarkup(<PhotoResult status="had" />)).toContain('Ya tenía foto: se dejó la que tenía')
    expect(renderToStaticMarkup(<PhotoResult status="failed" />)).toContain('La foto no subió')
    expect(renderToStaticMarkup(<PhotoResult status="failed" failedText="Otra cosa" />)).toContain('Otra cosa')
    expect(renderToStaticMarkup(<PhotoResult status="lost" />)).toContain('sin señal')
    expect(renderToStaticMarkup(<PhotoResult status={null} />)).toBe('')
  })
})
