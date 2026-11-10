import { useState } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'
import { ENTITY_EDIT, editableRolesOf, initialValues, parentProps, notifyDataChanged } from '../utils/entityEdit.js'

// "Editar" dentro de la ficha (solo Admin y Supervisor — ver
// PersonDetailProvider canEdit). Abre el MISMO formulario que el botón Editar
// de Organización, por encima de la ficha. Si la persona tiene más de un rol
// (ej. Líder que también es Afiliado de sí mismo), se elige cuál editar:
// los datos personales son los mismos, lo que cambia es a quién se transfiere.
function PersonEditButton({ detail, onSaved, onDeleted }) {
  const roles = editableRolesOf(detail)
  const [editing, setEditing] = useState(null) // { kind, parentValue, options }
  const [loadingKind, setLoadingKind] = useState(null)
  const [error, setError] = useState('')

  if (roles.length === 0) return null

  async function startEdit(role) {
    setLoadingKind(role.kind)
    setError('')
    try {
      const res = await api.get(ENTITY_EDIT[role.kind].parent.optionsEndpoint)
      setEditing({ ...role, options: res.data })
    } catch {
      setError('No se pudo abrir el formulario. Intenta de nuevo.')
    } finally {
      setLoadingKind(null)
    }
  }

  const config = editing && ENTITY_EDIT[editing.kind]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {roles.map((role) => (
          <button
            key={role.kind}
            type="button"
            onClick={() => startEdit(role)}
            disabled={loadingKind !== null}
            className="text-xs text-gray-700 border border-gray-300 rounded px-2.5 py-1 hover:bg-gray-100 disabled:opacity-50"
          >
            {loadingKind === role.kind ? 'Abriendo…' : roles.length === 1 ? 'Editar' : `Editar como ${ENTITY_EDIT[role.kind].title}`}
          </button>
        ))}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>

      {editing && (
        <EntityDetailModal
          zIndexClass="z-[1200]"
          title={config.title}
          cedula={detail.person.cedula}
          endpoint={config.endpoint}
          initial={initialValues(editing.kind, detail.person)}
          fields={config.fields}
          parent={parentProps(editing.kind, editing.parentValue, editing.options)}
          askDeleteReason={config.askDeleteReason}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            notifyDataChanged()
            onSaved()
          }}
          onDeleted={() => {
            setEditing(null)
            notifyDataChanged()
            onDeleted()
          }}
        />
      )}
    </>
  )
}

export default PersonEditButton
