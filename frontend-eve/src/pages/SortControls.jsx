import { NONE, dirLabel, fieldOf, formatSpec, initialSpec, parseSpec } from '../utils/reportSort.js'

// Barra "Orden" de los informes — la misma en todos (ver utils/reportSort.js y
// hooks/useReportSort.js). Cada renglón es un nivel:
//   rows: [{ level: 'grupos', label: 'Líderes por', fields },
//          { level: 'orden', label: 'Ordenar por', fields },
//          { level: 'orden2', label: 'luego por', fields, optional: true }]
// sort: lo que devuelve useReportSort.
function SortLevel({ label, fields, value, optional, onChange }) {
  const field = fieldOf(value, fields)
  const dir = parseSpec(value)?.dir ?? 'asc'
  const select =
    'border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400 min-w-0 flex-1 sm:flex-none'

  return (
    <div className="flex items-center gap-x-2 gap-y-1 flex-wrap sm:flex-nowrap">
      {/* En el celular la etiqueta va arriba y la lista con el sentido abajo, en un renglón */}
      <span className="text-xs text-gray-500 w-full sm:w-28 shrink-0">{label}</span>
      <select
        value={field ? field.id : NONE}
        onChange={(e) => {
          const next = fields.find((f) => f.id === e.target.value)
          onChange(next ? initialSpec(next) : NONE)
        }}
        className={select}
        aria-label={label}
      >
        {optional && <option value={NONE}>—</option>}
        {fields.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </select>
      {field && (
        <div className="flex rounded border border-gray-300 overflow-hidden shrink-0" role="group" aria-label={`Sentido de ${label}`}>
          {['asc', 'desc'].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dir === d}
              title={dirLabel(field, d, { words: true })}
              onClick={() => onChange(formatSpec(field.id, d))}
              className={`text-xs px-2.5 py-1.5 whitespace-nowrap ${dir === d ? 'bg-purple-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {dirLabel(field, d)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Encabezado de columna que también ordena: un clic ordena por esa columna,
// otro clic invierte el sentido. Cambia el mismo "Ordenar por" de la barra.
export function SortHeader({ fieldId, fields, sort, level = 'orden', className = '', children }) {
  const field = fields.find((f) => f.id === fieldId)
  const current = parseSpec(sort.values[level])
  const active = current?.id === fieldId
  function toggle() {
    if (!active) sort.setLevel(level, initialSpec(field))
    else sort.setLevel(level, formatSpec(fieldId, current.dir === 'desc' ? 'asc' : 'desc'))
  }
  return (
    <th
      className={`px-4 py-2 font-medium text-gray-600 ${className}`}
      aria-sort={active ? (current.dir === 'desc' ? 'descending' : 'ascending') : 'none'}
    >
      <button
        type="button"
        onClick={toggle}
        className="inline-flex items-center gap-1 hover:text-purple-700"
        style={{ textAlign: 'inherit' }}
        title={`Ordenar por ${field.label}`}
      >
        {children}
        <span className={active ? 'text-purple-600' : 'text-gray-300'}>{active ? (current.dir === 'desc' ? '↓' : '↑') : '↕'}</span>
      </button>
    </th>
  )
}

function SortControls({ rows, sort, className = '' }) {
  return (
    <div className={`border border-gray-200 rounded-lg p-3 bg-gray-50/60 ${className}`}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Orden</p>
        {!sort.isDefault && (
          <button type="button" onClick={sort.reset} className="text-xs text-purple-600 hover:underline">
            Restablecer
          </button>
        )}
      </div>
      <div className="space-y-2">
        {rows.map((row) => (
          <SortLevel
            key={row.level}
            label={row.label}
            fields={row.fields}
            optional={row.optional}
            value={sort.values[row.level]}
            onChange={(spec) => sort.setLevel(row.level, spec)}
          />
        ))}
      </div>
    </div>
  )
}

export default SortControls
