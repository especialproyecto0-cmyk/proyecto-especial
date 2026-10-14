// Nombre e iniciales de quien está adentro (encabezado y menú lateral, ver
// pages/AccountControls.jsx).

export function personName(user) {
  return user.firstName ? `${user.firstName} ${user.lastName ?? ''}`.trim() : user.username
}

// "COORDINADOR APELLIDO2" → "CA"; sin nombre, las dos primeras letras del usuario
export function initials(user) {
  if (user.firstName) return `${user.firstName[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase()
  return (user.username ?? '').slice(0, 2).toUpperCase()
}
