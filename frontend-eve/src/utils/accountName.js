// Nombre e iniciales de quien está adentro (encabezado y menú lateral, ver
// pages/AccountControls.jsx). El nombre, con mayúscula inicial (punto 92).
import { titleCaseName } from './homeSummary.js'

export function personName(user) {
  return user.firstName ? titleCaseName(`${user.firstName} ${user.lastName ?? ''}`) : user.username
}

// "COORDINADOR APELLIDO2" → "CA"; sin nombre, las dos primeras letras del usuario
export function initials(user) {
  if (user.firstName) return `${user.firstName[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase()
  return (user.username ?? '').slice(0, 2).toUpperCase()
}
