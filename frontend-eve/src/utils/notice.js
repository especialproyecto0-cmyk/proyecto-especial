// Avisos de la app (un error, "no hay nada", "Listo"), en vez de alert() del
// navegador — que arriba muestra la dirección de la página ("…vercel.app
// dice") y se ve feo. Cualquier pantalla los abre igual que antes abría el
// alert (showError(…)); los muestra NoticeHost, que va una sola vez en App.
// Si llegan varios seguidos, salen uno detrás de otro.

let queue = []
const listeners = new Set()

function push(notice) {
  queue = [...queue, notice]
  listeners.forEach((fn) => fn(queue[0]))
}

// El que se está mostrando (o null), y avisar cuando cambie
export function currentNotice() {
  return queue[0] ?? null
}

export function onNotice(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Se cerró el de adelante: sigue el próximo, si hay
export function dismissNotice() {
  queue = queue.slice(1)
  listeners.forEach((fn) => fn(queue[0] ?? null))
}

// Lo que dijo el servidor (a veces una lista, en las validaciones); si ni
// siquiera respondió, es la conexión
export function errorDetail(err) {
  const message = err?.response?.data?.message
  if (Array.isArray(message)) return message.join('\n')
  if (message) return String(message)
  if (err && !err.response) return 'Revisa tu conexión e inténtalo de nuevo.'
  return ''
}

// title: qué falló ("No se pudo exportar"); err (opcional): el error de la
// petición, para decir por qué; extra (opcional): qué hacer
export function showError(title, err, extra = '') {
  const detail = err === undefined ? '' : errorDetail(err)
  push({ tone: 'error', title, message: [detail, extra].filter(Boolean).join('\n') })
}

// "No hay nada para exportar todavía" y similares: no es un error
export function showInfo(title, message = '') {
  push({ tone: 'info', title, message })
}

export function showSuccess(message, title = 'Listo') {
  push({ tone: 'success', title, message })
}
