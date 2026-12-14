import { FichaLink } from './PersonLink.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useShowMore from '../hooks/useShowMore.js'
import { toggleOne, toggleAllVisible, allVisibleSelected } from '../utils/selection.js'
import { titleCaseName } from '../utils/homeSummary.js'

// De a 50 con «Ver más» (punto 68): con 3.000 líderes eran 15 mil elementos y la pantalla pegada.
// «Seleccionar todos» sigue marcando a todos los que deja el filtro, se vean o no.
const SHOW_STEP = 50

// Lista con casillas para elegir a quién incluir en un informe (coordinadores
// o líderes) — antes cada informe tenía su propia copia de esto.
//
// people: los que se ven ahora (ya filtrados por buscador/grupo), con
//   { personCedula, person: { firstName, lastName } }.
// selected / onChange: Set de cédulas marcadas (incluye las que no se ven).
// detail(p): texto opcional al lado de la cédula (ej. "3 cruces").
function PersonPicker({ people, selected, onChange, detail, listClassName = 'max-h-48' }) {
  const visibleIds = people.map((p) => p.personCedula)
  // Otra búsqueda u otro filtro: vuelve a empezar desde arriba
  const shown = useShowMore(people, `${people.length}|${visibleIds[0] ?? ''}|${visibleIds[visibleIds.length - 1] ?? ''}`, SHOW_STEP)

  return (
    <>
      <div className="flex justify-between items-center mb-2">
        <p className="text-xs text-gray-500">{selected.size} seleccionados</p>
        <button type="button" onClick={() => onChange(toggleAllVisible(selected, visibleIds))} className="text-xs text-purple-600 hover:underline">
          {allVisibleSelected(selected, visibleIds) ? 'Deseleccionar todos' : 'Seleccionar todos'}
          {/* Con «Ver más», que se sepa que son todos y no solo los que se ven */}
          {shown.remaining > 0 && ` (${people.length.toLocaleString('es-CO')})`}
        </button>
      </div>

      <div className={`${listClassName} overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2`}>
        {shown.visible.map((p) => (
          <label key={p.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
            <input
              type="checkbox"
              checked={selected.has(p.personCedula)}
              onChange={() => onChange(toggleOne(selected, p.personCedula))}
              className="accent-purple-600"
            />
            <span className="text-gray-700">
              {titleCaseName(`${p.person?.firstName ?? ''} ${p.person?.lastName ?? ''}`)}
            </span>
            <span className="text-gray-400 text-xs">
              CC {p.personCedula}
              {detail ? ` · ${detail(p)}` : ''}
            </span>
            <FichaLink cedula={p.personCedula} />
          </label>
        ))}
        {people.length === 0 && <p className="text-xs text-gray-400 px-1 py-1">Nadie coincide con el filtro.</p>}
        <ShowMoreButton remaining={shown.remaining} onClick={shown.showMore} />
      </div>
    </>
  )
}

export default PersonPicker
