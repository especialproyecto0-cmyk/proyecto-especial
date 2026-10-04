import { platformSession, exitToPlatform, reloadAtHome } from '../utils/platformSession.js'

// Aviso arriba de todo mientras el Super Admin está dentro de una campaña como
// soporte: deja claro en qué campaña está y le da la salida a su panel.
function SupportBanner({ user }) {
  if (!platformSession() || user?.role === 'superadmin') return null

  function handleExit() {
    exitToPlatform()
    reloadAtHome()
  }

  return (
    <div className="sticky top-0 z-[60] bg-amber-400 text-amber-950 text-sm px-4 py-2 flex items-center justify-between gap-3 print:hidden">
      <p className="min-w-0 truncate">
        Soporte en <strong>{user?.campaign?.name ?? 'una campaña'}</strong>
      </p>
      <button onClick={handleExit} className="shrink-0 font-medium underline" title="Volver a mi panel de Super Admin">
        Volver a mi panel
      </button>
    </div>
  )
}

export default SupportBanner
