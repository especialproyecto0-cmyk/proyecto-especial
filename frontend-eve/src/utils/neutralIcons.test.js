import { describe, expect, it } from 'vitest'
import { COLORS, DEFAULT_CHOICE, ICONS, ICON_SIZES, galleryIconSvg, iconById, squareCrop } from './neutralIcons.js'

// El ícono del modo discreto (docs/contexto.md, punto 63): la galería y el recorte de una imagen propia
describe('la galería de íconos', () => {
  it('12 dibujos y 8 colores, los mismos ids que acepta el servidor', () => {
    expect(ICONS.map((i) => i.id)).toEqual([
      'rayas',
      'calendario',
      'nota',
      'carpeta',
      'chulito',
      'estrella',
      'hoja',
      'ubicacion',
      'mensaje',
      'libro',
      'reloj',
      'puntos',
    ])
    expect(COLORS).toHaveLength(8)
    expect(COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c.hex))).toBe(true)
    expect(DEFAULT_CHOICE).toEqual({ id: 'rayas', color: '#4a5d73' })
    expect(iconById('no-existe').id).toBe('rayas')
    expect(ICON_SIZES.map((s) => s.key)).toEqual(['64', '180', '192', '512', 'maskable'])
  })

  it('el dibujo como SVG: redondo, a sangre (iPhone) o con el dibujo en la zona segura (Android)', () => {
    expect(galleryIconSvg('hoja', '#2f6f4e', 'rounded', 64)).toMatch(/rx="5.5" fill="#2f6f4e"/)
    expect(galleryIconSvg('hoja', '#2f6f4e', 'full', 180)).toMatch(/rx="0"/)
    expect(galleryIconSvg('hoja', '#2f6f4e', 'maskable', 512)).toMatch(/scale\(0.72\)/)
    expect(galleryIconSvg('hoja', '#2f6f4e')).not.toMatch(/EVE/)
  })
})

describe('el recorte cuadrado de una imagen propia', () => {
  it('centrado, el lado corto completo', () => {
    expect(squareCrop(400, 200)).toEqual({ sx: 100, sy: 0, side: 200 })
    expect(squareCrop(300, 300)).toEqual({ sx: 0, sy: 0, side: 300 })
  })

  it('acercar achica el cuadro; moverlo no se sale de la imagen', () => {
    expect(squareCrop(400, 200, 2)).toEqual({ sx: 150, sy: 50, side: 100 })
    expect(squareCrop(400, 200, 1, -1, 0)).toEqual({ sx: 0, sy: 0, side: 200 })
    expect(squareCrop(400, 200, 1, 5, 5)).toEqual({ sx: 200, sy: 0, side: 200 })
  })
})
