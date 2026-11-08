import { useEffect } from 'react'
import api from '../api/axios.js'
import { dropGuest, dropSentMarks, readPending, writePending } from './notebook.js'

// Lo que el Visor marcó sin señal (Pasar lista, en «Mi libreta») se sube
// apenas abre EVE con señal o vuelve la conexión, esté en la pantalla que
// esté. Mandarlo dos veces no hace daño: queda la marca más nueva y los de
// fuera de EVE entran una sola vez.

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
        try {
          await api.post(`/notebook/meetings/${id}/marks`, { marks: marks.map(({ cedula, here, at }) => ({ cedula, here, at })) })
        } catch (err) {
          if (isNetworkError(err)) return
        }
        writePending(owner, dropSentMarks(readPending(owner), id, marks))
      }
      for (const guest of state.guests.filter((g) => g.meetingId === id)) {
        try {
          await api.post(`/notebook/meetings/${id}/guests`, guest)
        } catch (err) {
          if (isNetworkError(err)) return
        }
        writePending(owner, dropGuest(readPending(owner), guest.clientId))
      }
    }
  } finally {
    running = false
  }
}

export function useNotebookSync(owner, enabled) {
  useEffect(() => {
    if (!enabled || !owner) return
    const sync = () => flushNotebook(owner)
    const first = setTimeout(sync, 0)
    window.addEventListener('online', sync)
    return () => {
      clearTimeout(first)
      window.removeEventListener('online', sync)
    }
  }, [owner, enabled])
}
