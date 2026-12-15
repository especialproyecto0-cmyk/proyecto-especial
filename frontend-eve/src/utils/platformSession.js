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

// Si el soporte termina de golpe (la campaña o la cuenta del Admin ya no está), la app vuelve a la entrada. Antes el
// pase del Super Admin se quedaba guardado en el navegador y su sesión seguía abierta (hallazgo n.º 96): ahora se
// quita de aquí y se devuelve, para cerrarlo también en el servidor. null si no estaba dando soporte.
export function dropPlatformSession(storage = localStorage) {
  const saved = read(storage)
  storage.removeItem(KEY)
  return saved?.token ?? null
}

export const SUPPORT_ENDED =
  'La sesión de soporte terminó: esa campaña o esa cuenta ya no está. Por seguridad también se cerró tu sesión de Super Admin; vuelve a entrar.'

// Después de cambiar de sesión: recargar la app desde Inicio (sin la pantalla
// ni la ficha que se tenía abierta en la otra campaña).
export function reloadAtHome() {
  window.location.hash = ''
  window.location.reload()
}
