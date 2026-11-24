import axios from 'axios'
import { shouldInvalidateCache } from './apiCache.js'

// Instancia de axios pre-configurada con la URL base del backend,
// así en el resto del código solo escribimos api.get('/people') en vez de
// axios.get('http://localhost:3000/people') cada vez.
//
// VITE_API_URL es opcional — sin ella, se comporta exactamente igual que
// antes (localhost:3000). Sirve para probar la app desde el celular por wifi:
// se crea un frontend-eve/.env.local (nunca se sube a git) con
// VITE_API_URL=http://<IP de tu PC en la red>:3000 y listo.
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:3000',
})

// Interceptor: antes de CADA petición, si hay un token guardado,
// lo agrega automáticamente al header Authorization (salvo que la petición
// traiga el suyo: al salir, App.jsx avisa con el pase de antes, ver closeOnServer)
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Por qué sacamos a alguien, para decírselo en la pantalla de entrada después
// de recargar. Los mensajes propios del servidor (en español) van tal cual;
// el de un pase vencido ("Unauthorized") se cambia por uno que se entienda.
export const LOGOUT_REASON_KEY = 'eve:logoutReason'
function saveLogoutReason(serverMessage) {
  const own = typeof serverMessage === 'string' && serverMessage !== '' && serverMessage !== 'Unauthorized'
  const reason = own ? serverMessage : 'Tu sesión terminó. Vuelve a iniciar sesión.'
  try {
    sessionStorage.setItem(LOGOUT_REASON_KEY, reason)
  } catch {
    // sin almacenamiento (modo privado): entra igual, solo que sin el aviso
  }
}

// Interceptor de RESPUESTA: si el backend responde 401 (token vencido, o el
// Admin le quitó el acceso a esta persona), la sacamos de la app de inmediato
// — borramos el token guardado y recargamos, lo que la manda de vuelta al login.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Un 401 al ENTRAR es "usuario o contraseña incorrectos" — lo muestra la
    // pantalla de entrada; no es una sesión que terminó.
    // También el código de la verificación en dos pasos del Super Admin (/auth/login/…),
    // y el aviso de salir (/auth/logout): ya está saliendo. Lo mismo al quitar los avisos
    // al celular al salir (/transport/push/unsubscribe, con el pase de antes).
    const isLogin = /\/auth\/(login(\/|$)|logout$)|\/transport\/push\/unsubscribe$/.test(error.config?.url ?? '')
    if (error.response && error.response.status === 401 && !isLogin) {
      // Hay que borrar los DOS. App.jsx decide si hay sesion leyendo 'user', no
      // el token: si solo borramos el token, al recargar vuelve a montar el
      // dashboard, el heartbeat sale sin Authorization, el backend responde 401
      // otra vez y se entra en un bucle de alerta + recarga del que no se sale.
      localStorage.removeItem('token')
      localStorage.removeItem('user')

      // Si varias peticiones fallan a la vez (ej. las de un refresco automático),
      // se hace una sola vez. El motivo (cuenta suspendida, contraseña cambiada,
      // acceso quitado...) lo muestra la pantalla de entrada (ver Login.jsx).
      if (!window.__eveSessionExpiredShown) {
        window.__eveSessionExpiredShown = true
        saveLogoutReason(error.response.data?.message)
        window.location.reload()
      }
    }
    return Promise.reject(error)
  },
)

// ---- Caché de las listas grandes (afiliados/líderes/coordinadores/grupos) ----
//
// Organización, Informes y varios reportes piden cada uno por su lado
// api.get('/affiliates') (hasta 40 mil filas) apenas se montan — saltar de
// "Organización" a "Informes" y de vuelta lo vuelve a pedir entero cada vez,
// aunque nada haya cambiado. Se envuelve api.get para servir esas 4 listas
// desde memoria mientras estén "frescas" (30s), sin tocar los ~20 archivos
// que ya las piden — todos siguen escribiendo api.get('/affiliates') igual.
//
// Cualquier cambio real (crear/editar/borrar/transferir/cargar/cruzar) limpia
// el caché entero: es más simple y seguro que llevar la cuenta de qué
// endpoint pudo afectar qué lista. Antes solo lo limpiaban 6 rutas, y otras
// que también cambian estas listas se quedaban por fuera — ej. "confirmar
// borrado" de Pedagogía de Afiliados (borra afiliados) o "aplicar
// correcciones" de Pedagogía (cambia direcciones y teléfonos): Organización
// seguía mostrando lo viejo hasta 30s. Ver shouldInvalidateCache en apiCache.js.
const CACHEABLE_PATHS = new Set([
  '/affiliates',
  '/affiliates/report-data?v=2',
  '/affiliates/report-data?v=2&set=resumen',
  // Punto 68: los otros grupos de columnas de Informes
  '/affiliates/report-data?v=2&set=conteos',
  '/affiliates/report-data?v=2&set=cumpleanos',
  '/leaders',
  '/coordinators',
  '/groups',
])
const CACHE_TTL_MS = 30_000
const getCache = new Map() // path -> { promise, timestamp }

const rawGet = api.get.bind(api)
api.get = (url, config) => {
  if (config || !CACHEABLE_PATHS.has(url)) return rawGet(url, config)

  const hit = getCache.get(url)
  if (hit && Date.now() - hit.timestamp < CACHE_TTL_MS) return hit.promise

  const promise = rawGet(url).catch((error) => {
    getCache.delete(url) // no dejar guardado un intento fallido
    throw error
  })
  getCache.set(url, { promise, timestamp: Date.now() })
  return promise
}

export function invalidateApiCache() {
  getCache.clear()
}

api.interceptors.response.use((response) => {
  const { method, url } = response.config
  if (shouldInvalidateCache(method, url)) getCache.clear()
  return response
})

export default api