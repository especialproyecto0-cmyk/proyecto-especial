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
      className="text-sm md:text-xs text-gray-600 border border-gray-200 rounded px-3 py-1.5 md:px-2 md:py-0.5 hover:bg-gray-100 hover:text-gray-800"
    >
      Editar
    </button>
  )
}

// En el celular las tablas de Organización se ven como tarjetas (la tabla se
// cortaba a los lados). Como ahí no hay encabezados para tocar, el orden se
// elige con este selector. fields: [{ field, label }] — los mismos de la tabla.
export function MobileSortBar({ fields, sortField, sortDirection, onSort }) {
  return (
    <div className="md:hidden flex items-center gap-2 mb-2">
      <label className="text-sm text-gray-500 shrink-0">Ordenar por</label>
      <select
        value={sortField}
        onChange={(e) => onSort(e.target.value)}
        className="flex-1 min-w-0 border border-gray-300 rounded px-2 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
      >
        {fields.map((f) => (
          <option key={f.field} value={f.field}>
            {f.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => onSort(sortField)}
        aria-label={sortDirection === 'asc' ? 'Orden ascendente (tocar para invertir)' : 'Orden descendente (tocar para invertir)'}
        className="shrink-0 border border-gray-300 rounded px-3 py-2 text-sm text-purple-700 bg-white"
      >
        {sortDirection === 'asc' ? '▲' : '▼'}
      </button>
    </div>
  )
}

// Tarjeta de una fila en el celular: nombre arriba (con la acción a la
// derecha), datos debajo.
export function MobileRowCard({ title, action, children }) {
  return (
    <div className="bg-white rounded-lg shadow px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 font-medium text-gray-800">{title}</div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="mt-1 text-sm text-gray-600 space-y-1">{children}</div>
    </div>
  )
}
