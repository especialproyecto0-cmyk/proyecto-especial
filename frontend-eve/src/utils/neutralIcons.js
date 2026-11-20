// El ícono que ve la gente con el modo discreto (docs/contexto.md, puntos 62 y 63; ADR 0015): una galería de
// dibujos neutros con su color, o una imagen propia. El navegador del Super Admin arma las imágenes PNG de cada
// tamaño (pestaña, iPhone, Android) y el servidor solo revisa que sean PNG del tamaño justo (ver
// backend-eve/src/tenancy/look.ts, ICON_SIZES y GALLERY_ICONS: los mismos ids).

export const ICONS = [
  { id: 'rayas', label: 'Rayas', d: 'M7 8.5h10M7 12h10M7 15.5h6.5', sw: 1.6 },
  { id: 'calendario', label: 'Calendario', d: 'M6.5 8h11v10h-11zM6.5 11h11M9.5 6v3M14.5 6v3', sw: 1.6 },
  { id: 'nota', label: 'Nota', d: 'M8 5.5h5.5l3 3v10H8zM13.5 5.5v3h3M10 12h4.5M10 15h4.5', sw: 1.6 },
  { id: 'carpeta', label: 'Carpeta', d: 'M5.5 8h5l1.5 1.5h6.5V18h-13z', sw: 1.6 },
  { id: 'chulito', label: 'Chulito', d: 'M7 12.5l3.2 3.2L17 9', sw: 2 },
  { id: 'estrella', label: 'Estrella', d: 'M12 6l1.8 3.7 4 .6-2.9 2.8.7 4L12 15.2l-3.6 1.9.7-4-2.9-2.8 4-.6z', sw: 1.5 },
  { id: 'hoja', label: 'Hoja', d: 'M7 17c0-6 4-10 10-10 0 6-4 10-10 10zM7 17l5.5-5.5', sw: 1.6 },
  {
    id: 'ubicacion',
    label: 'Ubicación',
    d: 'M12 18.5s4.5-4.2 4.5-7.8a4.5 4.5 0 0 0-9 0c0 3.6 4.5 7.8 4.5 7.8zM12 12.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z',
    sw: 1.5,
  },
  { id: 'mensaje', label: 'Mensaje', d: 'M6 7h12v8h-7l-3.5 2.8V15H6z', sw: 1.6 },
  { id: 'libro', label: 'Libro', d: 'M6 7h5v10.5H6zM13 7h5v10.5h-5z', sw: 1.6 },
  { id: 'reloj', label: 'Reloj', d: 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 9v3.2l2 1.3', sw: 1.6 },
  {
    id: 'puntos',
    label: 'Puntos',
    d: 'M8.5 8.5h.01M12 8.5h.01M15.5 8.5h.01M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01',
    sw: 2.6,
  },
]

export const COLORS = [
  { hex: '#4a5d73', label: 'Gris azulado' },
  { hex: '#2f6f4e', label: 'Verde' },
  { hex: '#1f5fa8', label: 'Azul' },
  { hex: '#5b4a9e', label: 'Morado' },
  { hex: '#8e2f45', label: 'Vino' },
  { hex: '#7a4a24', label: 'Café' },
  { hex: '#1f6b6b', label: 'Verde azulado' },
  { hex: '#3a3a3c', label: 'Grafito' },
]

// El de siempre (public/neutral): las rayas sobre gris azulado
export const DEFAULT_CHOICE = Object.freeze({ id: 'rayas', color: '#4a5d73' })
export const OWN_ICON = 'propio'

// Las imágenes que guarda el servidor: su lado en píxeles y cómo se recorta
//  - rounded: con las esquinas redondas (pestaña, Android y computador)
//  - full: el cuadrado completo (el iPhone redondea solo)
//  - maskable: a sangre, con el dibujo en la zona segura del centro (Android le pone su forma)
export const ICON_SIZES = [
  { key: '64', px: 64, shape: 'rounded' },
  { key: '180', px: 180, shape: 'full' },
  { key: '192', px: 192, shape: 'rounded' },
  { key: '512', px: 512, shape: 'rounded' },
  { key: 'maskable', px: 512, shape: 'maskable' },
]

export const iconById = (id) => ICONS.find((i) => i.id === id) ?? ICONS[0]

// El dibujo de la galería como SVG (para pintarlo en el canvas)
export function galleryIconSvg(id, color, shape = 'rounded', px = 512) {
  const icon = iconById(id)
  const rx = shape === 'rounded' ? 5.5 : 0
  const drawing = `<path d="${icon.d}" stroke="#ffffff" stroke-width="${icon.sw}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
  const body = shape === 'maskable' ? `<g transform="translate(12 12) scale(0.72) translate(-12 -12)">${drawing}</g>` : drawing
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${px}" height="${px}"><rect width="24" height="24" rx="${rx}" fill="${color}"/>${body}</svg>`
}

// El recorte cuadrado de una imagen de w × h: zoom 1 = el lado corto completo; dx, dy en fracciones del sobrante
// (-1 a 1, 0 = centrado). Devuelve el cuadrado en píxeles de la imagen.
export function squareCrop(w, h, zoom = 1, dx = 0, dy = 0) {
  const side = Math.min(w, h) / Math.max(1, zoom)
  const clamp = (v) => Math.max(-1, Math.min(1, v))
  const sx = ((w - side) / 2) * (1 + clamp(dx))
  const sy = ((h - side) / 2) * (1 + clamp(dy))
  return { sx: Math.round(sx), sy: Math.round(sy), side: Math.round(side) }
}

function roundedClip(ctx, px) {
  const r = (5.5 / 24) * px
  ctx.beginPath()
  ctx.moveTo(r, 0)
  ctx.arcTo(px, 0, px, px, r)
  ctx.arcTo(px, px, 0, px, r)
  ctx.arcTo(0, px, 0, 0, r)
  ctx.arcTo(0, 0, px, 0, r)
  ctx.closePath()
  ctx.clip()
}

const toBase64 = (canvas) => canvas.toDataURL('image/png').split(',')[1]

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo leer la imagen'))
    img.src = src
  })
}

// Las imágenes de un ícono de la galería: { '64': base64, … }
export async function galleryPngs(id, color, doc = document) {
  const out = {}
  for (const size of ICON_SIZES) {
    const svg = galleryIconSvg(id, color, size.shape, size.px)
    const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
    const canvas = doc.createElement('canvas')
    canvas.width = size.px
    canvas.height = size.px
    canvas.getContext('2d').drawImage(img, 0, 0, size.px, size.px)
    out[size.key] = toBase64(canvas)
  }
  return out
}

// Las imágenes de una imagen propia, con su recorte cuadrado: { '64': base64, … }
export function ownPngs(img, crop, doc = document) {
  const out = {}
  for (const size of ICON_SIZES) {
    const canvas = doc.createElement('canvas')
    canvas.width = size.px
    canvas.height = size.px
    const ctx = canvas.getContext('2d')
    if (size.shape === 'rounded') roundedClip(ctx, size.px)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, crop.sx, crop.sy, crop.side, crop.side, 0, 0, size.px, size.px)
    out[size.key] = toBase64(canvas)
  }
  return out
}

// Una vista previa redonda (data URL) de una imagen propia, para mostrarla antes de guardar
export function ownPreview(img, crop, px = 192, doc = document) {
  const canvas = doc.createElement('canvas')
  canvas.width = px
  canvas.height = px
  const ctx = canvas.getContext('2d')
  roundedClip(ctx, px)
  ctx.drawImage(img, crop.sx, crop.sy, crop.side, crop.side, 0, 0, px, px)
  return canvas.toDataURL('image/png')
}

export { loadImage }
