import { useState } from 'react'

// Layout con menú lateral, pensado para crecer: agregar una sección nueva
// en el futuro es solo sumar un item más a este array.
//
// En pantallas grandes el menú queda fijo, como siempre. En celular se
// esconde por defecto (no hay espacio para un menú de 224px de ancho fijo)
// y se abre como un cajón con el botón ☰ — se cierra solo al elegir una
// opción o al tocar afuera, como en cualquier app.
function AdminLayout({ items, activeItem, onSelectItem, user, onLogout, children, subtitle = 'Panel de Admin' }) {
  const displayName = user.firstName ? `${user.firstName} ${user.lastName}` : user.username
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  function handleSelectItem(id) {
    onSelectItem(id)
    setMobileMenuOpen(false)
  }

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Fondo oscuro detrás del cajón en celular — tocarlo lo cierra */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 md:hidden" onClick={() => setMobileMenuOpen(false)} />
      )}

      {/* Sidebar — fijo en pantallas grandes (md+), cajón deslizante en celular */}
      <aside
        className={`w-56 bg-white border-r border-gray-200 flex flex-col fixed md:static inset-y-0 left-0 z-50 transition-transform duration-200 md:transition-none ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="p-4 border-b border-gray-100">
          <h1 className="text-lg font-bold text-gray-800">EVE</h1>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>

        <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => handleSelectItem(item.id)}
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

      <div className="flex-1 flex flex-col min-w-0">
        {/* Barra superior — solo en celular, trae el botón para abrir el menú */}
        <div className="md:hidden flex items-center gap-3 bg-white border-b border-gray-200 px-4 py-3">
          <button onClick={() => setMobileMenuOpen(true)} className="text-gray-600" aria-label="Abrir menú">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <h1 className="text-base font-bold text-gray-800">EVE</h1>
        </div>

        <main className="flex-1 p-6 overflow-y-auto">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  )
}

export default AdminLayout
