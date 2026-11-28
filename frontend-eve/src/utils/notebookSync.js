import { useEffect } from 'react'
import api from '../api/axios.js'
import { dropGuest, dropSentMarks, notifyNotebookChanged, readPending, writePending } from './notebook.js'
import { forgetMeetingPhoto, keptMeetingPhotos } from './meetingPhotoQueue.js'
import { uploadPreparedMeetingPhoto } from './photoUpload.js'
import { isNoSignal } from './personPhotoQueue.js'
import { dropContact, readPendingContacts, writePendingContacts } from './contacts.js'
import { mustBeSignedIn, signedInAs } from './offlineQueue.js'

let photosRunning = false

// Las fotos de reunión guardadas sin señal (de una reunión, o todas): las sube y
// las borra del equipo. Si la señal se cae, para y quedan para después; si el
// servidor dice que no (la reunión ya no está, o ya tiene 30 fotos), se borra y
// se devuelve el porqué.
export async function flushMeetingPhotos(owner, meetingId = null) {
  if (photosRunning || !owner || navigator.onLine === false) return { sent: 0, refused: [] }
  photosRunning = true
  const out = { sent: 0, refused: [] }
  try {
    const kept = await keptMeetingPhotos(owner, meetingId).catch(() => [])
    for (const p of kept) {
      // Salió y entró otra persona mientras subía: lo que falta espera a quien la guardó (ver signedInAs)
      if (!signedInAs(owner)) break
      try {
        await uploadPreparedMeetingPhoto(p.meetingId, p, { before: () => mustBeSignedIn(owner) })
        out.sent++
      } catch (err) {
        if (isNoSignal(err)) break
        out.refused.push(err.serverMessage || err.message)
      }
      await forgetMeetingPhoto(p.id).catch(() => {})
    }
  } finally {
    photosRunning = false
  }
  return out
}

// Lo que el Visor marcó sin señal (Pasar lista, en «Mi libreta») se sube
// apenas abre EVE con señal o vuelve la conexión, esté en la pantalla que
// esté. Mandarlo dos veces no hace daño: queda la marca más nueva y los de
// fuera de EVE entran una sola vez. Antes de cada pedido revisa que siga adentro
// quien lo marcó (si entró otra persona en el equipo, espera; ver signedInAs).

let running = false

const isNetworkError = (err) => !err.response || err.response.status >= 500

export async function flushNotebook(owner) {
  if (running || !owner || navigator.onLine === false) return
  running = true
  try {
    const state = readPending(owner)
    const meetings = [...new Set([...state.marks.map((m) => m.meetingId), ...state.guests.map((g) => g.meetingId)])]
    for (const id of meetings) {
      const marks = state.marks.filter((m) => m.meetingId === id)
      if (marks.length) {
        if (!signedInAs(owner)) return
        try {
          await api.post(`/notebook/meetings/${id}/marks`, { marks: marks.map(({ cedula, here, at }) => ({ cedula, here, at })) })
        } catch (err) {
          if (isNetworkError(err)) return
        }
        writePending(owner, dropSentMarks(readPending(owner), id, marks))
      }
      for (const guest of state.guests.filter((g) => g.meetingId === id)) {
        if (!signedInAs(owner)) return
        try {
          await api.post(`/notebook/meetings/${id}/guests`, guest)
        } catch (err) {
          if (isNetworkError(err)) return
        }
        writePending(owner, dropGuest(readPending(owner), guest.clientId))
      }
    }
    // Los contactos nuevos guardados sin señal (si el servidor dice que no, se quitan: no tiene arreglo)
    const contacts = readPendingContacts(owner)
    for (const contact of contacts) {
      if (!signedInAs(owner)) return
      try {
        const body = { ...contact }
        delete body.at
        await api.post('/notebook/contacts', body)
      } catch (err) {
        if (isNetworkError(err)) return
      }
      writePendingContacts(owner, dropContact(readPendingContacts(owner), contact.clientId))
    }
    if (contacts.length) notifyNotebookChanged()
  } finally {
    running = false
  }
}

export function useNotebookSync(owner, enabled) {
  useEffect(() => {
    if (!enabled || !owner) return
    const sync = () => flushNotebook(owner).then(() => flushMeetingPhotos(owner))
    const first = setTimeout(sync, 0)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(first)
      window.removeEventListener('online', sync)
    }
  }, [owner, enabled])
}
