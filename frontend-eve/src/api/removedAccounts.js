import api from './axios.js'

// ¿Ya existió alguien con ese nombre y rol (una cuenta eliminada, punto 49)? Antes de crear
// una cuenta nueva. base: 'users' (Credenciales) o 'digitizers' (Cargas › Digitadores).
export async function findExisted(base, params) {
  try {
    const res = await api.get(`/${base}/removed/similar`, { params })
    return Array.isArray(res.data) ? res.data : []
  } catch {
    return [] // si no se puede revisar, se crea como siempre
  }
}
