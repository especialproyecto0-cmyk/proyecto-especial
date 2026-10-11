const ROLE_LABELS = { coordinator: 'Coordinador', leader: 'Líder' }

// Encabezado reutilizable: título de la pantalla a la izquierda, nombre + cerrar sesión a la derecha.
// Si la persona tiene doble rol (ej. Adriana es Coordinadora Y Líder con la misma
// cuenta), user.otherRole trae el otro y aquí aparece "Cambiar a Líder" — sin eso,
// el botón simplemente no se muestra.
function Header({ title, user, onLogout, onSwitchRole }) {
  const displayName = user.firstName ? `${user.firstName} ${user.lastName}` : user.username
  const otherRoleLabel = ROLE_LABELS[user.otherRole]

  return (
    <div className="flex justify-between items-start gap-3 mb-5">
      <h1 className="font-display text-[28px] leading-tight font-bold tracking-title text-ink">{title}</h1>
      <div className="text-right min-w-0">
        <p className="text-sm font-medium text-ink truncate">{displayName}</p>
        {/* Botones de 44px de alto (lo mínimo cómodo para el dedo), sin verse más grandes */}
        <div className="flex items-center gap-3 justify-end -my-2.5">
          {otherRoleLabel && onSwitchRole && (
            <button onClick={() => onSwitchRole(user.otherRole)} className="min-h-11 text-sm text-accent hover:text-accent-hover">
              Cambiar a {otherRoleLabel}
            </button>
          )}
          <button onClick={onLogout} className="min-h-11 text-sm text-ink-2 hover:text-ink">
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
}

export default Header