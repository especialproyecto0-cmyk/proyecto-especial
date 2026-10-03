// Piezas repetidas en las tablas de Organización (Grupos, Coordinadores,
// Líderes, Afiliados): encabezado de columna ordenable y tarjeta de resumen.

export function SortableHeader({ label, field, sortField, sortDirection, onSort }) {
  const isActive = sortField === field

  return (
    <th
      onClick={() => onSort(field)}
      className="text-left px-4 py-3 font-medium text-gray-600 cursor-pointer select-none hover:bg-gray-100"
    >
      <span className="flex items-center gap-1">
        {label}
        {isActive && <span className="text-purple-600">{sortDirection === 'asc' ? '▲' : '▼'}</span>}
      </span>
    </th>
  )
}

export function StatCard({ label, value }) {
  return (
    <div className="bg-white rounded-lg shadow p-4 text-center">
      <p className="text-2xl font-bold text-gray-800">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  )
}

// Acción "Editar" de una fila de Organización. El nombre de la persona abre su
// ficha de consulta (PersonLink); editar/transferir/eliminar es aparte, para que
// mirar no sea lo mismo que abrir un formulario.
export function EditButton({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-gray-600 border border-gray-200 rounded px-2 py-0.5 hover:bg-gray-100 hover:text-gray-800"
    >
      Editar
    </button>
  )
}
