import { useState, useEffect } from 'react'
import { Avatar, LogoutButton } from './AccountControls.jsx'
import { SessionsButton } from './OpenSessions.jsx'
import { AdminSecurityButton } from './AdminSecurity.jsx'
import { personName } from '../utils/accountName.js'
import { roleLabel } from '../utils/roles.js'
import useLook from '../hooks/useLook.js'

const SIDEBAR_COLLAPSED_KEY = 'eve_sidebar_collapsed'

// Layout con menú lateral, pensado para crecer: agregar una sección nueva
// en el futuro es solo sumar un item más a este array.
//
// En pantallas grandes el menú queda fijo por defecto, pero se puede ocultar
// con el botón de la flecha (queda guardado para la próxima vez que entres).
// En celular se esconde por defecto (no hay espacio para un menú de 224px de
// ancho fijo) y se abre como un cajón con el botón ☰ — se cierra solo al
// elegir una opción o al tocar afuera, como en cualquier app.
// items: [{ id, label, section?, badge? }] (ver utils/navigation.js) — el
// título de cada sección se pinta una vez, arriba de su primera opción.
// topBar: opcional, va fijo arriba del contenido (hoy, el buscador de personas).
function AdminLayout({ items, activeItem, onSelectItem, user, onLogout, children, topBar = null, subtitle = 'Panel de Admin' }) {
  // EVE, o el nombre neutro del modo discreto de toda la app (ver utils/look.js); mientras la
  // app pregunta cómo está, nada
  const look = useLook()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [desktopCollapsed, setDesktopCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, desktopCollapsed ? '1' : '0')
    } catch {
      // modo privado u otro bloqueo del navegador — no pasa nada, solo no se recuerda la próxima vez
    }
  }, [desktopCollapsed])

  function handleSelectItem(id) {
    onSelectItem(id)
    setMobileMenuOpen(false)
  }

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Fondo oscuro detrás del cajón en celular — tocarlo lo cierra */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 md:hidden" onClick={() => setMobileMenuOpen(false)} />
      )}

      {/* Botón para volver a mostrar el menú en pantallas grandes, cuando está oculto */}
      {desktopCollapsed && (
        <button
          onClick={() => setDesktopCollapsed(false)}
          className="hidden md:flex fixed top-4 left-4 z-50 items-center justify-center w-8 h-8 bg-surface border border-hairline rounded-full shadow hover:bg-field text-ink-2"
          aria-label="Mostrar menú"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      )}

      {/* Sidebar — fijo en pantallas grandes (md+, salvo que esté oculto), cajón deslizante en celular.
          En pantallas grandes queda pegado al alto de la pantalla (sticky + h-screen): antes se
          estiraba con la página, y en pantallas largas (Credenciales, Configuración, Llamadas)
          "Cerrar sesión" quedaba abajo de todo, fuera de la vista — aparecía mientras cargaban y
          se iba cuando llegaban los datos. Ahora las opciones se desplazan por dentro y el pie
          con el nombre y "Cerrar sesión" se ve siempre. */}
      <aside
        className={`w-56 bg-elevated border-r border-hairline flex flex-col fixed md:sticky md:top-0 md:h-screen inset-y-0 left-0 z-50 transition-transform duration-200 md:transition-none ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${desktopCollapsed ? 'md:hidden' : ''}`}
      >
        <div className="p-4 border-b border-hairline flex items-start justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold tracking-title text-ink">{look.eve ? 'EVE' : look.bare ? '' : (look.name ?? '')}</h1>
            <p className="text-xs text-ink-2">{subtitle}</p>
          </div>
          <button
            onClick={() => setDesktopCollapsed(true)}
            className="hidden md:block text-ink-2 hover:text-ink shrink-0"
            aria-label="Ocultar menú"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
          {items.map((item, i) => (
            <div key={item.id}>
              {item.section && item.section !== items[i - 1]?.section && (
                <p className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2/80">{item.section}</p>
              )}
              <button
                onClick={() => handleSelectItem(item.id)}
                aria-current={activeItem === item.id ? 'page' : undefined}
                className={`w-full text-left text-sm px-3 py-1.5 rounded-md transition-colors flex items-center justify-between ${
                  activeItem === item.id ? 'bg-purple-50 text-purple-700 font-medium' : 'text-ink hover:bg-field'
                }`}
              >
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-5 text-center">{item.badge}</span>
                )}
              </button>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-hairline">
          <div className="flex items-center gap-2.5 mb-2.5 px-1">
            <Avatar user={user} className="w-9 h-9 text-xs" />
            <div className="min-w-0 leading-tight">
              <p className="text-sm font-medium text-ink truncate">{personName(user)}</p>
              <p className="text-xs text-ink-2 truncate">{roleLabel(user.role)}</p>
            </div>
          </div>
          {/* Admin, supervisor y visor: dónde tienen abierta la sesión (ver OpenSessions.jsx) */}
          <SessionsButton user={user} />
          {/* El Admin con la verificación en dos pasos activa (punto 48, ver AdminSecurity.jsx) */}
          <AdminSecurityButton user={user} />
          <LogoutButton onLogout={onLogout} label="Cerrar sesión" className="w-full" />
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Barra superior — solo en celular, trae el botón para abrir el menú */}
        <div className="md:hidden flex items-center gap-3 bg-elevated border-b border-hairline pl-4 pr-3 py-2">
          {/* Con algo pendiente en el menú (ej. los recordatorios de «Mi libreta»), un punto rojo: en el
              celular el menú está escondido y el número no se ve */}
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="relative text-ink"
            aria-label={items.some((i) => i.badge > 0) ? 'Abrir menú (hay cosas pendientes)' : 'Abrir menú'}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            {items.some((i) => i.badge > 0) && (
              <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-bad ring-2 ring-elevated" />
            )}
          </button>
          <h1 className="font-display text-lg font-bold tracking-title text-ink">{look.eve ? 'EVE' : look.bare ? '' : (look.name ?? '')}</h1>
          {/* Salir también aquí: en celular el menú está escondido y así queda en el
              mismo lugar que para el Líder y el Coordinador (arriba a la derecha) */}
          <LogoutButton onLogout={onLogout} className="ml-auto" />
        </div>

        {topBar && (
          <div className={`bg-elevated border-b border-hairline px-4 md:px-6 py-2 flex items-center ${desktopCollapsed ? 'md:pl-16' : ''}`}>
            {topBar}
          </div>
        )}

        {/* Sin overflow aquí: el que se desplaza es la página. Con overflow-y-auto
            (que nunca llegaba a desplazarse) las barras "sticky" de abajo — Quitar
            marcados, Asignar del Sugerido — quedaban al final de la lista en vez
            de pegadas a la pantalla. min-w-0 deja que el contenido se encoja. */}
        <main className="flex-1 min-w-0 p-4 md:p-6">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  )
}

export default AdminLayout
