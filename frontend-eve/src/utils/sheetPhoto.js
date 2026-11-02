import api from '../api/axios.js'

// La foto de una persona para su ficha en PDF, con su tamaño (si no se puede, la ficha sale sin
// foto). La entrega el servidor: la miniatura. La usan «Imprimir ficha» y Fichas para imprimir.
export async function sheetPhoto(cedula) {
  try {
    const res = await api.get(`/person-photos/${encodeURIComponent(cedula)}/image`)
    if (!res.data.image) return null
    const img = new Image()
    img.src = res.data.image
    await img.decode()
    return {
      dataUrl: res.data.image,
      width: img.naturalWidth,
      height: img.naturalHeight,
      label: res.data.kind === 'registro' ? 'Foto de registro' : 'Foto de la persona',
    }
  } catch {
    return null
  }
}
