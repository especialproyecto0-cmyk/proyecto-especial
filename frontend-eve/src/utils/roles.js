// Un solo lugar con el nombre visible de cada rol (mismos códigos que UserRole
// en backend-eve/src/users/user.entity.ts). Si se agrega un rol, va aquí.
export const ROLE_LABELS = {
  admin: 'Admin',
  coordinator: 'Coordinador',
  leader: 'Líder',
  reviewer: 'Revisor',
  pedagogo: 'Pedagogo de Líderes',
  pedagogo_afiliados: 'Pedagogo de Afiliados',
  supervisor: 'Supervisor',
  viewer: 'Visor',
  llamador: 'Llamador',
  digitador: 'Digitador',
  ayudante: 'Ayudante de coordinador',
  visor_aux: 'Auxiliar del Visor',
  encargado_punto: 'Encargado de punto',
}

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? '—'
}

// Una cuenta con varios roles (ej. Coordinador y Líder, la misma persona)
export function rolesLabel(roles, role) {
  return roles?.length > 1 ? roles.map(roleLabel).join(' y ') : roleLabel(role)
}

// Coordinadores y Líderes son la estructura de la campaña; todo lo demás es
// equipo de apoyo (cuentas sintéticas, sin grupo).
export function isStructureRole(role) {
  return role === 'coordinator' || role === 'leader'
}
