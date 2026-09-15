// Encabezado reutilizable: título de la pantalla a la izquierda, nombre + cerrar sesión a la derecha
function Header({ title, user, onLogout }) {
  const displayName = user.firstName ? `${user.firstName} ${user.lastName}` : user.username

  return (
    <div className="flex justify-between items-center mb-6">
      <h1 className="text-xl font-bold text-gray-800">{title}</h1>
      <div className="text-right">
        <p className="text-sm font-medium text-gray-700">{displayName}</p>
        <button
          onClick={onLogout}
          className="text-xs text-gray-500 hover:text-gray-700"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}

export default Header