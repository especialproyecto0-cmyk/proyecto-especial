import { FichaLink } from './PersonLink.jsx'
import { toggleOne, toggleAllVisible, allVisibleSelected } from '../utils/selection.js'

// Lista con casillas para elegir a quién incluir en un informe (coordinadores
// o líderes) — antes cada informe tenía su propia copia de esto.
//
// people: los que se ven ahora (ya filtrados por buscador/grupo), con
//   { personCedula, person: { firstName, lastName } }.
// selected / onChange: Set de cédulas marcadas (incluye las que no se ven).
// detail(p): texto opcional al lado de la cédula (ej. "3 cruces").
function PersonPicker({ people, selected, onChange, detail, listClassName = 'max-h-48' }) {
  const visibleIds = people.map((p) => p.personCedula)

  return (
    <>
      <div className="flex justify-between items-center mb-2">
        <p className="text-xs text-gray-500">{selected.size} seleccionados</p>
        <button type="button" onClick={() => onChange(toggleAllVisible(selected, visibleIds))} className="text-xs text-purple-600 hover:underline">
          {allVisibleSelected(selected, visibleIds) ? 'Deseleccionar todos' : 'Seleccionar todos'}
        </button>
      </div>

      <div className={`${listClassName} overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2`}>
        {people.map((p) => (
          <label key={p.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
            <input
              type="checkbox"
              checked={selected.has(p.personCedula)}
              onChange={() => onChange(toggleOne(selected, p.personCedula))}
              className="accent-purple-600"
            />
            <span className="text-gray-700">
              {p.person.firstName} {p.person.lastName}
            </span>
            <span className="text-gray-400 text-xs">
              CC {p.personCedula}
              {detail ? ` · ${detail(p)}` : ''}
            </span>
            <FichaLink cedula={p.personCedula} />
          </label>
        ))}
        {people.length === 0 && <p className="text-xs text-gray-400 px-1 py-1">Nadie coincide con el filtro.</p>}
      </div>
    </>
  )
}

export default PersonPicker
