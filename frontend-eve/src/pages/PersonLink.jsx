import { usePersonDetail } from '../hooks/personDetailContext.js'

// Nombre de una persona que abre su ficha de consulta al tocarlo. Sin
// proveedor de fichas (ej. un rol que no tiene acceso), o sin cédula, se
// pinta como texto normal — nunca un enlace que no lleva a nada.
function PersonLink({ cedula, children, className = '' }) {
  const detail = usePersonDetail()
  if (!detail || !cedula) return <span className={className}>{children}</span>

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        detail.openPerson(cedula)
      }}
      className={`text-left text-purple-700 hover:text-purple-900 hover:underline ${className}`}
    >
      {children}
    </button>
  )
}

// Para listas donde tocar el nombre ya hace otra cosa (ej. marcar la casilla
// de un selector de informes): un enlace corto aparte, al final de la fila,
// que abre la ficha sin marcar ni desmarcar nada.
export function FichaLink({ cedula, className = '', children = 'ficha ›' }) {
  const detail = usePersonDetail()
  if (!detail || !cedula) return null

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        detail.openPerson(cedula)
      }}
      className={`ml-auto shrink-0 text-xs text-purple-600 hover:text-purple-800 hover:underline ${className}`}
      title="Ver ficha"
    >
      {children}
    </button>
  )
}

export default PersonLink
