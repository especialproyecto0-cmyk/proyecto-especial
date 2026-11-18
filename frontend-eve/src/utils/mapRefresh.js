// Mapa de planeación: los puestos se ponen al día solos mientras el mapa está a la vista
// (docs/contexto.md, punto 51). «Actividad reciente» mira los últimos 30 minutos, así que va más
// seguido; los líderes son muchos, a ellos cada minuto siempre. Medido: el mapa completo de un Admin
// con 287 mil afiliados tarda ~85 ms en el servidor; el de un líder o un coordinador, 20 a 40 ms.
export const REFRESH_MS = 60_000
export const REFRESH_ACTIVITY_MS = 30_000

export const refreshEvery = (colorBy, isLeader) => (colorBy === 'activity' && !isLeader ? REFRESH_ACTIVITY_MS : REFRESH_MS)

// «Actualizado ahora», «Actualizado hace 20 s», «Actualizado hace 3 min»
export function updatedText(at, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 10) return 'Actualizado ahora'
  if (seconds < 60) return `Actualizado hace ${seconds} s`
  return `Actualizado hace ${Math.round(seconds / 60)} min`
}
