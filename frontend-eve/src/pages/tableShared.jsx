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
