import { usePersonDetail } from '../hooks/personDetailContext.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Nombre de una persona que abre su ficha de consulta al tocarlo. Sin
// proveedor de fichas (ej. un rol que no tiene acceso), o sin cédula, se
// pinta como texto normal — nunca un enlace que no lleva a nada.
//
// Un nombre como se guarda (en mayúsculas) sale con mayúscula inicial, como en todas las pantallas
// (punto 92). asIs: tal cual, para los informes que se imprimen o se bajan (ahí va en mayúsculas).
function PersonLink({ cedula, children, className = '', asIs = false }) {
  const detail = usePersonDetail()
  const shown = !asIs && typeof children === 'string' && children === children.toLocaleUpperCase('es') ? titleCaseName(children) : children
  if (!detail || !cedula) return <span className={className}>{shown}</span>

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        detail.openPerson(cedula)
      }}
      className={`text-left text-purple-700 hover:text-purple-900 hover:underline ${className}`}
    >
      {shown}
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
