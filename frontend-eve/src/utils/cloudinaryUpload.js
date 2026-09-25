import imageCompression from 'browser-image-compression'
import api from '../api/axios.js'

// Por defecto, esta librería carga su propio Web Worker desde jsdelivr.net
// (un CDN externo) en cada compresión — justo lo que NO se quiere en el
// escenario para el que existe esta función: el Pedagogo subiendo fotos en
// campo con señal débil, donde ese viaje a internet casi siempre falla antes
// de caer al respaldo local. libURL apunta a una copia local en public/vendor
// (copiada de node_modules/browser-image-compression/dist — si se actualiza
// la versión del paquete, hay que volver a copiar el archivo).
const COMPRESSION_LIB_URL = `${window.location.origin}/vendor/browser-image-compression.js`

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
    libURL: COMPRESSION_LIB_URL,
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

// Un solo intento de subir la foto de una nota de Pedagogía — separado de
// uploadPedagogyPhoto (que sí reintenta) para poder loguear en qué paso
// exacto falló: comprimir, pedir el permiso firmado, subir a Cloudinary, o
// avisarle al backend que ya quedó lista. En campo, con señal débil,
// cualquiera de esos pasos puede fallar solo — nunca es "la app", es la red.
async function uploadPedagogyPhotoOnce(noteId, photoType, file) {
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.4,
    maxWidthOrHeight: 1280,
    useWebWorker: true,
    libURL: COMPRESSION_LIB_URL,
  }).catch((err) => {
    throw new Error(`No se pudo comprimir la imagen: ${err.message}`)
  })

  const sig = await api
    .get(`/pedagogy/notes/${noteId}/upload-signature`, { params: { type: photoType } })
    .then((res) => res.data)
    .catch((err) => {
      throw new Error(`No se pudo pedir permiso de subida al servidor: ${err.message}`)
    })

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
  ).catch((err) => {
    throw new Error(`No se pudo conectar con Cloudinary: ${err.message}`)
  })

  if (!cloudinaryResponse.ok) {
    const body = await cloudinaryResponse.text().catch(() => '')
    throw new Error(`Cloudinary rechazó la foto (${cloudinaryResponse.status}): ${body}`)
  }

  const photoPath = `${sig.folder}/${sig.publicId}`

  await api.patch(`/pedagogy/notes/${noteId}/photo`, { type: photoType, photoPath }).catch((err) => {
    throw new Error(`La foto subió, pero no se pudo confirmar en el servidor: ${err.message}`)
  })

  return photoPath
}

// Mismo mecanismo que uploadAffiliatePhoto, pero para las fotos de una nota
// de Pedagogía (foto del líder y foto de su casa) — cada nota puede tener las
// dos, por eso recibe photoType ('leader' | 'house') además del id de la nota.
//
// Reintenta hasta 3 veces con una pequeña pausa entre cada una — en el campo,
// con señal débil, la causa casi siempre es una caída momentánea de la
// conexión (no una foto ni un archivo "malo"), y con eso solo suele bastar.
// Cada intento fallido queda en la consola del navegador con el motivo exacto.
export async function uploadPedagogyPhoto(noteId, photoType, file) {
  const maxAttempts = 3
  let lastError

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await uploadPedagogyPhotoOnce(noteId, photoType, file)
    } catch (err) {
      lastError = err
      console.error(`[Pedagogía] Foto de ${photoType} — intento ${attempt}/${maxAttempts} falló:`, err.message)
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
      }
    }
  }

  throw lastError
}

// Un solo intento de subir la foto de una visita de Pedagogía de Afiliados —
// mismo motivo que uploadPedagogyPhotoOnce (loguear en qué paso exacto falló).
async function uploadAffiliatePedagogyPhotoOnce(cedula, roundId, file) {
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.4,
    maxWidthOrHeight: 1280,
    useWebWorker: true,
    libURL: COMPRESSION_LIB_URL,
  }).catch((err) => {
    throw new Error(`No se pudo comprimir la imagen: ${err.message}`)
  })

  const sig = await api
    .get(`/affiliate-pedagogy/affiliates/${cedula}/upload-signature`, { params: { roundId } })
    .then((res) => res.data)
    .catch((err) => {
      throw new Error(`No se pudo pedir permiso de subida al servidor: ${err.message}`)
    })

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
  ).catch((err) => {
    throw new Error(`No se pudo conectar con Cloudinary: ${err.message}`)
  })

  if (!cloudinaryResponse.ok) {
    const body = await cloudinaryResponse.text().catch(() => '')
    throw new Error(`Cloudinary rechazó la foto (${cloudinaryResponse.status}): ${body}`)
  }

  const photoPath = `${sig.folder}/${sig.publicId}`

  await api.patch(`/affiliate-pedagogy/affiliates/${cedula}/photo`, { roundId, photoPath }).catch((err) => {
    throw new Error(`La foto subió, pero no se pudo confirmar en el servidor: ${err.message}`)
  })

  return photoPath
}

// Mismo mecanismo que uploadPedagogyPhoto, pero para Pedagogía de Afiliados:
// una sola foto por afiliado, por ronda.
export async function uploadAffiliatePedagogyPhoto(cedula, roundId, file) {
  const maxAttempts = 3
  let lastError

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await uploadAffiliatePedagogyPhotoOnce(cedula, roundId, file)
    } catch (err) {
      lastError = err
      console.error(`[Pedagogía de Afiliados] Foto — intento ${attempt}/${maxAttempts} falló:`, err.message)
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
      }
    }
  }

  throw lastError
}