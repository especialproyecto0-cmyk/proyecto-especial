import imageCompression from 'browser-image-compression'
import api from '../api/axios.js'

// Comprime la foto en el navegador y la manda DIRECTO a Cloudinary, como foto
// "autenticada" (NO pública) — nadie puede verla con la URL a secas, hace falta
// pedirle a nuestro backend una URL firmada cada vez (ver /affiliates/:cedula/photo-url).
//
// Pasos:
// 1. Comprimimos la imagen
// 2. Pedimos el permiso firmado — incluye el identificador fijo (la cédula),
//    así la foto de esta persona siempre queda con el mismo nombre en Cloudinary
// 3. Subimos la foto ya comprimida directo a Cloudinary usando ese permiso
// 4. Le avisamos al backend que ya quedó lista, guardando el identificador
export async function uploadAffiliatePhoto(cedula, file) {
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.4,
    maxWidthOrHeight: 1280,
    useWebWorker: true,
  })

  const { data: sig } = await api.get(`/affiliates/${cedula}/upload-signature`)

  const formData = new FormData()
  formData.append('file', compressedFile)
  formData.append('api_key', sig.apiKey)
  formData.append('timestamp', sig.timestamp)
  formData.append('signature', sig.signature)
  formData.append('folder', sig.folder)
  formData.append('public_id', sig.publicId)
  formData.append('type', sig.type)
  formData.append('overwrite', 'true')

  const cloudinaryResponse = await fetch(
    `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
    { method: 'POST', body: formData },
  )

  if (!cloudinaryResponse.ok) {
    throw new Error('Error al subir la foto a Cloudinary')
  }

  // El identificador completo con el que se guardó en Cloudinary — esto es lo
  // que guardamos en nuestra base, NO una URL pública (porque ya no la hay)
  const photoPath = `${sig.folder}/${sig.publicId}`

  await api.patch(`/affiliates/${cedula}/upload-photo`, { photoUrl: photoPath })

  return photoPath
}

// Mismo mecanismo que uploadAffiliatePhoto, pero para las fotos de una nota
// de Pedagogía (foto del líder y foto de su casa) — cada nota puede tener las
// dos, por eso recibe photoType ('leader' | 'house') además del id de la nota.
export async function uploadPedagogyPhoto(noteId, photoType, file) {
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.4,
    maxWidthOrHeight: 1280,
    useWebWorker: true,
  })

  const { data: sig } = await api.get(`/pedagogy/notes/${noteId}/upload-signature`, { params: { type: photoType } })

  const formData = new FormData()
  formData.append('file', compressedFile)
  formData.append('api_key', sig.apiKey)
  formData.append('timestamp', sig.timestamp)
  formData.append('signature', sig.signature)
  formData.append('folder', sig.folder)
  formData.append('public_id', sig.publicId)
  formData.append('type', sig.type)
  formData.append('overwrite', 'true')

  const cloudinaryResponse = await fetch(
    `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
    { method: 'POST', body: formData },
  )

  if (!cloudinaryResponse.ok) {
    throw new Error('Error al subir la foto a Cloudinary')
  }

  const photoPath = `${sig.folder}/${sig.publicId}`

  await api.patch(`/pedagogy/notes/${noteId}/photo`, { type: photoType, photoPath })

  return photoPath
}