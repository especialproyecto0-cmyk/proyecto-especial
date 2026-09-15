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

export default api