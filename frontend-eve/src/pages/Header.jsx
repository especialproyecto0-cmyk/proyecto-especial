const ROLE_LABELS = { coordinator: 'Coordinador', leader: 'Líder' }

// Encabezado reutilizable: título de la pantalla a la izquierda, nombre + cerrar sesión a la derecha.
// Si la persona tiene doble rol (ej. Adriana es Coordinadora Y Líder con la misma
// cuenta), user.otherRole trae el otro y aquí aparece "Cambiar a Líder" — sin eso,
// el botón simplemente no se muestra.
function Header({ title, user, onLogout, onSwitchRole }) {
  const displayName = user.firstName ? `${user.firstName} ${user.lastName}` : user.username
  const otherRoleLabel = ROLE_LABELS[user.otherRole]

  return (
    <div className="flex justify-between items-center mb-6">
      <h1 className="text-xl font-bold text-gray-800">{title}</h1>
      <div className="text-right">
        <p className="text-sm font-medium text-gray-700">{displayName}</p>
        <div className="flex items-center gap-2 justify-end">
          {otherRoleLabel && onSwitchRole && (
            <button
              onClick={() => onSwitchRole(user.otherRole)}
              className="text-xs text-purple-600 hover:text-purple-800"
            >
              Cambiar a {otherRoleLabel}
            </button>
          )}
          <button
            onClick={onLogout}
            className="text-xs text-gray-500 hover:text-gray-700"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
}

export default Header