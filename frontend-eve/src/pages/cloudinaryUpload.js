import imageCompression from 'browser-image-compression'
import api from '../api/axios.js'

// Comprime la foto en el navegador (antes de subirla) y la manda DIRECTO a
// Cloudinary, sin pasar por nuestro backend — así el servidor de Railway no
// carga con miles de fotos pesadas el día de las elecciones.
//
// Pasos:
// 1. Comprimimos la imagen (baja de varios MB a unos cientos de KB)
// 2. Le pedimos al backend un "permiso firmado" — solo válido para ESTE afiliado
//    y por unos minutos, generado con la contraseña secreta de Cloudinary que
//    nunca sale del backend
// 3. Subimos la foto ya comprimida directo a Cloudinary usando ese permiso
// 4. Le avisamos al backend cuál quedó la URL final, para que la guarde
export async function uploadAffiliatePhoto(cedula, file) {
  // Paso 1: comprimir
  const compressedFile = await imageCompression(file, {
    maxSizeMB: 0.4, // apunta a ~400 KB por foto
    maxWidthOrHeight: 1280, // suficiente para ver bien la foto en el navegador
    useWebWorker: true, // comprime en segundo plano, sin trabar la pantalla
  })

  // Paso 2: pedir el permiso firmado
  const { data: sig } = await api.get(`/affiliates/${cedula}/upload-signature`)

  // Paso 3: subir directo a Cloudinary (nota: esto NO usa nuestro "api" de axios,
  // porque va a otro servidor, no al nuestro)
  const formData = new FormData()
  formData.append('file', compressedFile)
  formData.append('api_key', sig.apiKey)
  formData.append('timestamp', sig.timestamp)
  formData.append('signature', sig.signature)
  formData.append('folder', sig.folder)

  const cloudinaryResponse = await fetch(
    `https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`,
    { method: 'POST', body: formData },
  )

  if (!cloudinaryResponse.ok) {
    throw new Error('Error al subir la foto a Cloudinary')
  }

  const cloudinaryData = await cloudinaryResponse.json()
  const photoUrl = cloudinaryData.secure_url

  // Paso 4: avisarle al backend cuál es la URL final
  await api.patch(`/affiliates/${cedula}/upload-photo`, { photoUrl })

  return photoUrl
}