// ¿Tiene otro rol con la misma cuenta (Coordinador y Líder)? Entonces sale «Ver como» (ver Header.jsx).
// El Ayudante nunca: no trae otherRole.
export const SWITCH_ROLES = ['coordinator', 'leader']
export const canSwitchRole = (user, onSwitchRole) => Boolean(SWITCH_ROLES.includes(user?.otherRole) && onSwitchRole)
