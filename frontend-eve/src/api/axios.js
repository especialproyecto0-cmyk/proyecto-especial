import axios from 'axios'

// Instancia de axios pre-configurada con la URL base del backend,
// así en el resto del código solo escribimos api.get('/people') en vez de
// axios.get('http://localhost:3000/people') cada vez
const api = axios.create({
  baseURL: 'http://localhost:3000',
})

// Interceptor: antes de CADA petición, si hay un token guardado,
// lo agrega automáticamente al header Authorization
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Interceptor de RESPUESTA: si el backend responde 401 (token vencido, o el
// Admin le quitó el acceso a esta persona), la sacamos de la app de inmediato
// — borramos el token guardado y recargamos, lo que la manda de vuelta al login.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      // Hay que borrar los DOS. App.jsx decide si hay sesion leyendo 'user', no
      // el token: si solo borramos el token, al recargar vuelve a montar el
      // dashboard, el heartbeat sale sin Authorization, el backend responde 401
      // otra vez y se entra en un bucle de alerta + recarga del que no se sale.
      localStorage.removeItem('token')
      localStorage.removeItem('user')

      // Si varias peticiones fallan a la vez (ej. las de un refresco automático),
      // evitamos mostrar la alerta más de una vez
      if (!window.__eveSessionExpiredShown) {
        window.__eveSessionExpiredShown = true
        alert('Tu sesión terminó o tu acceso fue revocado. Vuelve a iniciar sesión.')
        window.location.reload()
      }
    }
    return Promise.reject(error)
  },
)

export default api