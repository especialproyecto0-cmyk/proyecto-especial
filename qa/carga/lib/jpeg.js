// Fotos «livianas» de prueba: una silueta JPEG de verdad (qa/datos/fotos-prueba.mjs) con comentarios JPEG (COM, 0xFFFE)
// de relleno hasta el tamaño pedido. Sigue siendo una imagen válida (los visores ignoran los comentarios) y cada una
// lleva su marca en el primer comentario, así no hay dos iguales. Sin datos de personas.

// ~130 KB por persona (foto + miniatura): unos 35 GB para la campaña de carga (decisión del usuario, 6 dic 2026)
export const FOTO_BYTES = 118 * 1024
export const MINIATURA_BYTES = 12 * 1024

// Datos por comentario: el largo (2 bytes) se cuenta a sí mismo y cabe en 16 bits
const MAX_DATOS = 65533
const CABEZA = 4 // FF FE y el largo

export function fotoLiviana(base, bytes, marca = '') {
  const jpeg = Buffer.from(base)
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('la base no es un JPEG')
  const partes = [jpeg.subarray(0, 2)]
  let resto = bytes - jpeg.length
  let primera = true
  while (resto >= CABEZA) {
    const datos = Math.min(MAX_DATOS, resto - CABEZA)
    const comentario = Buffer.alloc(CABEZA + datos, 0x2e)
    comentario[0] = 0xff
    comentario[1] = 0xfe
    comentario.writeUInt16BE(datos + 2, 2)
    if (primera) comentario.write(String(marca).slice(0, datos), CABEZA, 'latin1')
    primera = false
    partes.push(comentario)
    resto -= CABEZA + datos
  }
  partes.push(jpeg.subarray(2))
  return Buffer.concat(partes)
}

// Recorre los segmentos de un JPEG hasta la imagen (SOS): para las pruebas, que siga siendo válido
export function segmentos(jpeg) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('no empieza como JPEG')
  const lista = []
  let i = 2
  while (i < jpeg.length) {
    if (jpeg[i] !== 0xff) throw new Error(`segmento roto en el byte ${i}`)
    const tipo = jpeg[i + 1]
    const largo = jpeg.readUInt16BE(i + 2)
    lista.push({ tipo, largo })
    if (tipo === 0xda) break
    i += 2 + largo
  }
  if (jpeg[jpeg.length - 2] !== 0xff || jpeg[jpeg.length - 1] !== 0xd9) throw new Error('no termina como JPEG')
  return lista
}
