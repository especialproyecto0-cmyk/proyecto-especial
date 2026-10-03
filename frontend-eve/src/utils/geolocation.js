// Lógica pura de ubicación (sin navegador) — para poder probarla.

// Códigos de GeolocationPositionError: 1 = el usuario negó el permiso,
// 2 = el aparato no pudo obtener la posición, 3 = se acabó el tiempo.
// Solo el 1 es un problema de PERMISO. En iPhone el primer GPS suele tardar
// más de lo esperado (sobre todo bajo techo) y antes eso se trataba igual que
// "bloqueaste el permiso", aunque Safari sí tuviera permiso.
export function classifyGeoError(error) {
  return error?.code === 1 ? 'denied' : 'unavailable'
}

// Por qué no se pudo dejar guardada la ubicación al entrar (ver LocationGate):
// el error puede venir del GPS (code 1-3) o de la petición que la guarda en el
// backend (error de axios: trae `response` o `isAxiosError`).
export function locationFailureState(error) {
  if (error?.isAxiosError || error?.response) return 'save_failed'
  return classifyGeoError(error)
}

// La última posición conocida solo se manda si es reciente — una de hace una
// hora pintaría al Pedagogo donde ya no está.
export const MAX_POSITION_AGE_MS = 5 * 60_000

export function freshCoords(lastPosition, now = Date.now(), maxAgeMs = MAX_POSITION_AGE_MS) {
  if (!lastPosition) return null
  if (now - lastPosition.timestamp > maxAgeMs) return null
  return { lat: lastPosition.coords.latitude, lng: lastPosition.coords.longitude }
}
