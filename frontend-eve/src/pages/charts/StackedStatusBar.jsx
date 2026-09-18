import { formatInt, pct } from './theme.js'

// Reparto de un estado (censo, fotos) como una sola barra apilada al 100% —
// la skill de dataviz prioriza esto sobre un donut para "parte del todo".
// La leyenda de abajo ya trae cada valor y porcentaje a la vista, así que
// no hace falta un toggle de tabla aparte: nada queda solo detrás de un hover.
function StackedStatusBar({ title, subtitle, segments }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0)
  const visible = segments.filter((s) => s.value > 0)

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
        {subtitle && <p className="text-xs text-gray-400">{subtitle}</p>}
      </div>

      {total === 0 ? (
        <p className="text-xs text-gray-400 py-6 text-center">Sin datos para mostrar</p>
      ) : (
        <>
          <div className="flex h-6 rounded-lg overflow-hidden gap-0.5 bg-white border border-gray-100">
            {visible.map((s) => (
              <div
                key={s.label}
                title={`${s.label}: ${formatInt(s.value)} (${pct(s.value, total)}%)`}
                className="transition-opacity hover:opacity-80"
                style={{ width: `${(s.value / total) * 100}%`, backgroundColor: s.color }}
              />
            ))}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3">
            {segments.map((s) => (
              <div key={s.label} className="flex items-center gap-1.5 text-xs">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                <span className="text-gray-600">{s.label}</span>
                <span className="text-gray-800 font-medium">{formatInt(s.value)}</span>
                <span className="text-gray-400">({pct(s.value, total)}%)</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default StackedStatusBar
