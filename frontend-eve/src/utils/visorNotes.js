import api from '../api/axios.js'

// Las notas del Visor para el Admin (ver AdminNotebookPanel y la ficha): se
// leen con el código de seguridad de la campaña y quedan abiertas en esa sesión
// (ese equipo) hasta «Cerrar las notas» o cerrar sesión.

export const OPEN_TEXT = 'Abiertas en este equipo hasta que cierres sesión. Solo para leer.'

// Lo que dice la ventana del código cuando el servidor no las abre
export function codeErrorMessage(err) {
  const status = err?.response?.status
  const data = err?.response?.data ?? {}
  if (status === 429) {
    const minutes = Math.max(1, Math.ceil((Number(data.retryAfterSeconds) || 900) / 60))
    return `Pusiste mal el código 5 veces. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} y vuelve a intentarlo.`
  }
  if (status === 400 && Number.isInteger(data.attemptsLeft)) {
    const left = data.attemptsLeft === 1 ? 'Te queda 1 intento' : `Te quedan ${data.attemptsLeft} intentos`
    return `Ese no es el código de seguridad. ${left}; después hay que esperar 15 minutos.`
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Sin señal: para abrir las notas hace falta conexión.'
  return data.message || 'No se pudieron abrir las notas. Intenta de nuevo.'
}

const notesWord = (n) => (n === 1 ? '1 nota privada' : `${n.toLocaleString('es-CO')} notas privadas`)

// La ventana de la app que pide el código; devuelve true si quedaron abiertas
export async function askToOpenNotes(confirm, { visorId, visorName, total, person = null, overFicha = false }) {
  const what = person ? `${notesWord(total)} de ${visorName} sobre ${person}` : `${notesWord(total)} de ${visorName}`
  const result = await confirm({
    title: 'Ver las notas del Visor',
    message: `Son ${what}. Se abren solo para leer: desde aquí no se cambian ni se borran. Quedan abiertas en este equipo hasta que toques «Cerrar las notas» o cierres sesión.\n\nQueda anotado que las abriste.`,
    confirmLabel: 'Abrir las notas',
    busyLabel: 'Abriendo…',
    code: 'Código de seguridad de la campaña (el mismo de los borrados)',
    overFicha,
    action: (specialCode) =>
      api
        .post(`/notebook-admin/${visorId}/notes/open`, { specialCode })
        .then((res) => res.data)
        .catch((err) => {
          const message = codeErrorMessage(err)
          throw Object.assign(new Error(message), { response: { data: { message } } })
        }),
  })
  return Boolean(result && result.open)
}

export const closeNotes = (visorId) => api.post(`/notebook-admin/${visorId}/notes/close`).catch(() => {})
