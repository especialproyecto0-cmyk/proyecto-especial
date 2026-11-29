import imageCompression from 'browser-image-compression'
import api from '../api/axios.js'
import { browserUploadError } from './s3Check.js'

// Por defecto, esta librería carga su propio Web Worker desde jsdelivr.net
// (un CDN externo) en cada compresión — justo lo que NO se quiere en el
// escenario para el que existe esta función: el Pedagogo subiendo fotos en
// campo con señal débil, donde ese viaje a internet casi siempre falla antes
// de caer al respaldo local. libURL apunta a una copia local en public/vendor
// (copiada de node_modules/browser-image-compression/dist — si se actualiza
// la versión del paquete, hay que volver a copiar el archivo).
const COMPRESSION_LIB_URL = `${window.location.origin}/vendor/browser-image-compression.js`

// La foto (hasta 1280 px, ~400 KB) y su miniatura para listas y grillas
// (320 px, ~40 KB). Siempre en JPEG: Amazon solo acepta ese tipo.
const PHOTO = { maxSizeMB: 0.4, maxWidthOrHeight: 1280 }
const THUMB = { maxSizeMB: 0.04, maxWidthOrHeight: 320, initialQuality: 0.8 }

const MAX_ATTEMPTS = 3

function compress(file, size) {
  return imageCompression(file, { ...size, fileType: 'image/jpeg', useWebWorker: true, libURL: COMPRESSION_LIB_URL })
}

// Lo que dijo nuestro servidor (ej. "Esta foto la subió GABY…"), o el error de red
const serverMessage = (err) => err.response?.data?.message || err.message

// Un "no" del servidor (4xx: sin permiso, foto de otro, marcado para eliminar)
// no cambia por reintentar; una caída de red o un 5xx sí puede.
const isFinal = (err) => err.response?.status >= 400 && err.response?.status < 500

// Sube un archivo directo a Amazon con el permiso firmado por el servidor.
// El archivo va de último en el formulario (Amazon lo exige).
async function sendToAmazon(target, blob, signal) {
  const form = new FormData()
  for (const [name, value] of Object.entries(target.fields)) form.append(name, value)
  form.append('file', blob)
  const res = await fetch(target.url, { method: 'POST', body: form, signal }).catch((err) => {
    throw new Error(`No se pudo conectar con Amazon: ${err.message}`)
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(browserUploadError({ status: res.status, body }))
  }
}

// Un intento: pedir el permiso, subir foto y miniatura, y avisarle al servidor.
// Cada paso dice en qué falló — en campo, con señal débil, cualquiera puede
// fallar solo (nunca es "la app", es la red). before: lo que se revisa antes de
// cada pedido al servidor (las colas sin señal: que siga adentro quien la guardó).
async function uploadOnce({ ticket, save, before }, photo, thumb) {
  before?.()
  const t = await ticket().catch((err) => {
    const wrapped = new Error(`No se pudo pedir permiso de subida al servidor: ${serverMessage(err)}`)
    wrapped.final = isFinal(err)
    wrapped.status = err.response?.status
    wrapped.serverMessage = err.response?.data?.message
    throw wrapped
  })
  // La miniatura también: si quedara la de una foto anterior, la lista mostraría la vieja
  await Promise.all([sendToAmazon(t.photo, photo), sendToAmazon(t.thumb, thumb)])
  before?.()
  await save(t.key).catch((err) => {
    const wrapped = new Error(`La foto subió, pero no se pudo confirmar en el servidor: ${serverMessage(err)}`)
    wrapped.final = isFinal(err)
    wrapped.status = err.response?.status
    wrapped.serverMessage = err.response?.data?.message
    throw wrapped
  })
  return t.key
}

// La foto y su miniatura, listas para Amazon
export async function preparePhoto(file) {
  const photo = await compress(file, PHOTO).catch((err) => {
    throw new Error(`No se pudo comprimir la imagen: ${err.message}`)
  })
  const thumb = await compress(photo, THUMB).catch((err) => {
    throw new Error(`No se pudo comprimir la imagen: ${err.message}`)
  })
  return { photo, thumb }
}

// Sube una foto ya preparada con un permiso que ya se pidió (la carga en bloque pide de a varios)
// signal: para cortar la subida (la fila sin señal del punto la corta si quedó colgada)
export const sendPrepared = (ticket, { photo, thumb }, { signal } = {}) =>
  Promise.all([sendToAmazon(ticket.photo, photo, signal), sendToAmazon(ticket.thumb, thumb, signal)])

// Comprime la foto en el navegador y la manda DIRECTO a Amazon (no pasa por
// nuestro servidor), privada: para verla hace falta una dirección firmada que
// da el servidor. Reintenta hasta 3 veces con una pequeña pausa — con señal
// débil, casi siempre es una caída momentánea de la conexión.
async function uploadPhoto(label, file, steps) {
  const { photo, thumb } = await preparePhoto(file)

  let lastError
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await uploadOnce(steps, photo, thumb)
    } catch (err) {
      lastError = err
      console.error(`[${label}] intento ${attempt}/${MAX_ATTEMPTS} falló:`, err.message)
      if (err.final || err.otherPerson) break
      if (attempt < MAX_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }
  throw lastError
}

// Foto del afiliado (la sube su Líder)
export function uploadAffiliatePhoto(cedula, file) {
  return uploadPhoto(`Foto de ${cedula}`, file, {
    ticket: () => api.get(`/affiliates/${cedula}/upload-signature`).then((res) => res.data),
    save: (key) => api.patch(`/affiliates/${cedula}/upload-photo`, { photoUrl: key }),
  })
}

// Fotos de una visita de Pedagogía de Líderes: la del líder y la de su casa
export function uploadPedagogyPhoto(noteId, photoType, file) {
  return uploadPhoto(`Pedagogía — foto de ${photoType}`, file, {
    ticket: () => api.get(`/pedagogy/notes/${noteId}/upload-signature`, { params: { type: photoType } }).then((res) => res.data),
    save: (key) => api.patch(`/pedagogy/notes/${noteId}/photo`, { type: photoType, photoPath: key }),
  })
}

// Pedagogía de Afiliados: una sola foto por afiliado, por ronda
export function uploadAffiliatePedagogyPhoto(cedula, roundId, file) {
  return uploadPhoto(`Pedagogía de Afiliados — ${cedula}`, file, {
    ticket: () => api.get(`/affiliate-pedagogy/affiliates/${cedula}/upload-signature`, { params: { roundId } }).then((res) => res.data),
    save: (key) => api.patch(`/affiliate-pedagogy/affiliates/${cedula}/photo`, { roundId, photoPath: key }),
  })
}

const meetingPhotoSteps = (meetingId, before) => ({
  ticket: () => api.get(`/notebook/meetings/${meetingId}/photo-ticket`).then((res) => res.data),
  save: (key) => api.post(`/notebook/meetings/${meetingId}/photos`, { photoPath: key }),
  before,
})

// Una foto de una reunión de «Mi libreta» del Visor
export function uploadMeetingPhoto(meetingId, file) {
  return uploadPhoto(`Reunión ${meetingId}`, file, meetingPhotoSteps(meetingId))
}

// Una foto de reunión ya achicada (la que quedó guardada sin señal): un intento;
// si falla por la señal, sigue guardada y se reintenta después
export function uploadPreparedMeetingPhoto(meetingId, { photo, thumb }, { before } = {}) {
  return uploadOnce(meetingPhotoSteps(meetingId, before), photo, thumb)
}

// La foto de un contacto de «Mi libreta» del Visor (una por contacto: la nueva reemplaza la anterior)
export function uploadContactPhoto(contactId, file) {
  return uploadPhoto(`Contacto ${contactId}`, file, {
    ticket: () => api.get(`/notebook/contacts/${contactId}/photo-ticket`).then((res) => res.data),
    save: (key) => api.post(`/notebook/contacts/${contactId}/photo`, { photoPath: key }).then((res) => res.data),
  })
}

// La foto de un registro que digitó un coordinador (opcional, mientras no se haya verificado)
export function uploadCoordinatorDraftPhoto(draftId, file) {
  return uploadPhoto(`Registro ${draftId}`, file, {
    ticket: () => api.get(`/coordinator-digit/drafts/${draftId}/photo-ticket`).then((res) => res.data),
    save: (key) => api.post(`/coordinator-digit/drafts/${draftId}/photo`, { photoPath: key }),
  })
}

// La foto de la persona que pone el coordinador: la suya o la de uno de sus
// líderes, solo si no tiene (el servidor responde 409 si ya tiene). before: ver uploadOnce
export function uploadCoordinatorPersonPhoto(cedula, file, { before } = {}) {
  const path = `/coordinator-digit/person-photo/${encodeURIComponent(cedula)}`
  return uploadPhoto(`Foto de la persona ${cedula}`, file, {
    ticket: () => api.get(`${path}/ticket`).then((res) => res.data),
    save: (key) => api.post(path, { photoPath: key }),
    before,
  })
}

// La foto de la persona desde la ficha (Admin o Supervisor): la pone o la cambia
export function uploadPersonPhoto(cedula, file) {
  const path = `/person-photos/${encodeURIComponent(cedula)}`
  return uploadPhoto(`Foto de la persona ${cedula}`, file, {
    ticket: () => api.get(`${path}/ticket`).then((res) => res.data),
    save: (key) => api.post(path, { photoPath: key }),
  })
}

// Cargas › Manual: la foto (opcional) de quien se acaba de agregar. Si ya
// tenía foto (p. ej. ya era líder y ahora también afiliado), se deja la que
// tenía: para cambiarla está su ficha. Resuelve a 'ok' o 'had'.
export async function addPersonPhotoIfEmpty(cedula, file) {
  const res = await api.get(`/person-photos/${encodeURIComponent(cedula)}`)
  if (res.data?.photo) return 'had'
  await uploadPersonPhoto(cedula, file)
  return 'ok'
}

// El digitador: la foto (opcional) de quien acaba de digitar. En modo
// planilla va con el registro (queda como foto de la persona cuando el admin
// integra la planilla, si no tenía); si no, a la persona, solo si no tiene.
// Resuelve a 'ok' o 'had' (ya tenía foto: se deja la suya).
export async function uploadDigitizerPhoto({ draftId, cedula }, file) {
  if (draftId) {
    await uploadPhoto(`Registro ${draftId}`, file, {
      ticket: () => api.get(`/digitizer/drafts/${draftId}/photo-ticket`).then((res) => res.data),
      save: (key) => api.post(`/digitizer/drafts/${draftId}/photo`, { photoPath: key }),
    })
    return 'ok'
  }
  const path = `/digitizer/person-photo/${encodeURIComponent(cedula)}`
  try {
    await uploadPhoto(`Foto de la persona ${cedula}`, file, {
      ticket: () => api.get(`${path}/ticket`).then((res) => res.data),
      save: (key) => api.post(path, { photoPath: key }),
    })
    return 'ok'
  } catch (err) {
    if (err?.status === 409) return 'had'
    throw err
  }
}
