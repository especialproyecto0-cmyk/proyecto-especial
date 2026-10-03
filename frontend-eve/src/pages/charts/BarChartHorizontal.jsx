import { useState } from 'react'
import { formatInt, pct } from './theme.js'

// Barra horizontal de una sola serie: no necesita leyenda (el título ya dice
// qué mide), el valor va siempre visible al final de la barra (nunca solo en
// un tooltip), y cada tarjeta tiene su "Ver tabla" — el equivalente accesible
// del mismo dato, exigido por la skill de dataviz para cualquier gráfica.
// onSelect (opcional): las filas que traen `id` se vuelven clicables (ej.
// abrir la ficha de esa persona); "Otros" no trae id y queda como texto.
function BarChartHorizontal({ title, subtitle, data, color, onSelect, emptyText = 'Sin datos para mostrar' }) {
  const [asTable, setAsTable] = useState(false)
  const total = data.reduce((sum, d) => sum + d.value, 0)
  const max = Math.max(...data.map((d) => d.value), 1)

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
          {subtitle && <p className="text-xs text-gray-400">{subtitle}</p>}
        </div>
        {data.length > 0 && (
          <button onClick={() => setAsTable((v) => !v)} className="text-xs text-purple-600 hover:text-purple-800 shrink-0">
            {asTable ? 'Ver gráfica' : 'Ver tabla'}
          </button>
        )}
      </div>

      {data.length === 0 && <p className="text-xs text-gray-400 py-6 text-center">{emptyText}</p>}

      {data.length > 0 && !asTable && (
        <div className="space-y-2">
          {data.map((d) => {
            const clickable = onSelect && d.id
            const Row = clickable ? 'button' : 'div'
            return (
              <Row
                key={d.id ?? d.label}
                type={clickable ? 'button' : undefined}
                onClick={clickable ? () => onSelect(d) : undefined}
                title={clickable ? `Ver ficha de ${d.label}` : undefined}
                className={`w-full text-left flex items-center gap-2 rounded hover:bg-gray-50 py-0.5 -mx-1 px-1 ${clickable ? 'cursor-pointer group' : ''}`}
              >
                <div
                  className={`w-28 sm:w-36 shrink-0 text-xs truncate ${clickable ? 'text-purple-700 group-hover:underline' : 'text-gray-600'}`}
                  title={d.label}
                >
                  {d.label}
                </div>
                <div className="flex-1 flex items-center h-4">
                  <div
                    className="h-4 rounded-r transition-all"
                    style={{
                      width: `${Math.max((d.value / max) * 100, d.value > 0 ? 2 : 0)}%`,
                      backgroundColor: color,
                    }}
                  />
                  <span className="ml-2 text-xs text-gray-700 whitespace-nowrap">{formatInt(d.value)}</span>
                </div>
              </Row>
            )
          })}
        </div>
      )}

      {data.length > 0 && asTable && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-gray-400 border-b border-gray-100">
              <th className="font-medium py-1">Categoría</th>
              <th className="font-medium py-1 text-right">Cantidad</th>
              <th className="font-medium py-1 text-right">% del total</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.id ?? d.label} className="border-b border-gray-50 text-gray-700">
                <td className="py-1">
                  {onSelect && d.id ? (
                    <button type="button" onClick={() => onSelect(d)} className="text-purple-700 hover:underline text-left">
                      {d.label}
                    </button>
                  ) : (
                    d.label
                  )}
                </td>
                <td className="py-1 text-right tabular-nums">{formatInt(d.value)}</td>
                <td className="py-1 text-right tabular-nums">{pct(d.value, total)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export default BarChartHorizontal
