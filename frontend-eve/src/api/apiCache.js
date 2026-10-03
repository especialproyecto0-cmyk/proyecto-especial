// Peticiones que escriben pero NO cambian afiliados/líderes/coordinadores/
// grupos — no limpian el caché de esas listas (ver axios.js). El heartbeat
// sale cada 30s: si limpiara, el caché no serviría de nada.
const NEVER_INVALIDATES = ['/users/heartbeat', '/auth/']

export function shouldInvalidateCache(method, url) {
  if (!method || method.toLowerCase() === 'get') return false
  return !NEVER_INVALIDATES.some((prefix) => (url ?? '').startsWith(prefix))
}
