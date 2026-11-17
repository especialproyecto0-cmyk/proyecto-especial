// «No pedirlo en este equipo por 30 días» (verificación en dos pasos del Admin de campaña,
// docs/contexto.md punto 48): el servidor da una ficha al azar y aquí se guarda, una por
// usuario. El servidor solo guarda su huella; si la ficha se pierde o vence, vuelve a pedir el código.

const PREFIX = 'eve.trusted.'
const keyFor = (username) =>
  `${PREFIX}${String(username ?? '')
    .trim()
    .toLowerCase()}`

export function trustedFor(username) {
  if (!String(username ?? '').trim()) return undefined
  try {
    return localStorage.getItem(keyFor(username)) || undefined
  } catch {
    return undefined
  }
}

export function saveTrusted(username, token) {
  if (!token || !String(username ?? '').trim()) return
  try {
    localStorage.setItem(keyFor(username), token)
  } catch {
    // Sin dónde guardarla (navegación privada): la próxima vez pide el código
  }
}

export function forgetTrusted(username) {
  try {
    localStorage.removeItem(keyFor(username))
  } catch {
    // Nada que borrar
  }
}
