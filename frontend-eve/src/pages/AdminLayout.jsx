// Layout con menú lateral, pensado para crecer: agregar una sección nueva
// en el futuro es solo sumar un item más a este array.
function AdminLayout({ items, activeItem, onSelectItem, user, onLogout, children, subtitle = 'Panel de Admin' }) {
  const displayName = user.firstName ? `${user.firstName} ${user.lastName}` : user.username

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <aside className="w-56 bg-white border-r border-gray-200 flex flex-col">
        <div className="p-4 border-b border-gray-100">
          <h1 className="text-lg font-bold text-gray-800">EVE</h1>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>

        <nav className="flex-1 p-2 space-y-1">
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectItem(item.id)}
              className={`w-full text-left text-sm px-3 py-2 rounded-md transition-colors flex items-center justify-between ${
                activeItem === item.id
                  ? 'bg-purple-50 text-purple-700 font-medium'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-5 text-center">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-gray-100">
          <p className="text-sm font-medium text-gray-700 truncate">{displayName}</p>
          <button onClick={onLogout} className="text-xs text-gray-500 hover:text-gray-700">
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Contenido */}
      <main className="flex-1 p-6 overflow-y-auto">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  )
}

export default AdminLayout