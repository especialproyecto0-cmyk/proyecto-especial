import { formatInt } from './theme.js'

// Contrato de "stat tile" de la skill: label en minúscula sin dos puntos,
// valor grande en cifras proporcionales (nunca tabular-nums a este tamaño),
// y un detalle secundario opcional (ej. "68% del total").
function StatTile({ label, value, detail, accent }) {
  return (
    <div className="bg-white rounded-lg shadow p-4 flex flex-col gap-1">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="text-2xl font-semibold text-gray-900" style={accent ? { color: accent } : undefined}>
        {typeof value === 'number' ? formatInt(value) : value}
      </span>
      {detail && <span className="text-xs text-gray-400">{detail}</span>}
    </div>
  )
}

export default StatTile
