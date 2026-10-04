// "Entrar a una campaña" del Super Admin: guarda su propia sesión aparte y
// usa la del Admin de esa campaña; "Volver a mi panel" la restaura. Mientras
// está guardada, la app muestra el aviso de soporte (ver SupportBanner.jsx).
const KEY = 'platformSession'

function read(storage) {
  try {
    const raw = storage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function platformSession(storage = localStorage) {
  return read(storage)
}

export function enterCampaignSession({ access_token, user }, storage = localStorage) {
  storage.setItem(KEY, JSON.stringify({ token: storage.getItem('token'), user: storage.getItem('user') }))
  storage.setItem('token', access_token)
  storage.setItem('user', JSON.stringify(user))
}

// Devuelve true si había una sesión de Super Admin para restaurar.
export function exitToPlatform(storage = localStorage) {
  const saved = read(storage)
  storage.removeItem(KEY)
  if (!saved?.token || !saved?.user) return false
  storage.setItem('token', saved.token)
  storage.setItem('user', saved.user)
  return true
}

export function clearPlatformSession(storage = localStorage) {
  storage.removeItem(KEY)
}

// Después de cambiar de sesión: recargar la app desde Inicio (sin la pantalla
// ni la ficha que se tenía abierta en la otra campaña).
export function reloadAtHome() {
  window.location.hash = ''
  window.location.reload()
}
