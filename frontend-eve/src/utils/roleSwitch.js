// ¿Tiene otro rol con la misma cuenta (Coordinador y Líder)? Entonces sale «Ver como» (ver Header.jsx).
// El Ayudante nunca: no trae otherRole.
export const SWITCH_ROLES = ['coordinator', 'leader']
export const canSwitchRole = (user, onSwitchRole) => Boolean(SWITCH_ROLES.includes(user?.otherRole) && onSwitchRole)

// El coordinador que también es líder pasa a su panel de líder (el de los volantes) solo cuando el
// admin le prendió «Mis Líderes»: con solo «Digitar» (o sin nada) ve solo eso. El Ayudante, nunca.
// me: lo de GET /coordinator-digit/me.
export const canSwitchToLeader = (me) => Boolean(me && !me.helperOf && me.showLeaders)
