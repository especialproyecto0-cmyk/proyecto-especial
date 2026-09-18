import { useState } from 'react'
import { formatInt } from './theme.js'

const W = 600
const H = 160
const PAD = { left: 34, right: 8, top: 10, bottom: 20 }

// Redondea el techo del eje Y a un número "limpio" (10, 20, 50, 100, 200...)
// para que las líneas guía no queden en valores como 137 o 283.
function niceCeiling(value) {
  if (value <= 0) return 10
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const steps = [1, 2, 5, 10]
  for (const step of steps) {
    const candidate = step * magnitude
    if (candidate >= value) return candidate
  }
  return 10 * magnitude
}

// Serie de tiempo de una sola línea (afiliados registrados por semana) — con
// wash de área al 10%, cuadrícula recesiva y crosshair+tooltip al pasar el
// mouse, como pide la skill de dataviz para cualquier gráfica de líneas.
function TimeSeriesChart({ title, subtitle, points, color }) {
  const [hovered, setHovered] = useState(null)

  if (points.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
        <p className="text-xs text-gray-400 py-6 text-center">Sin datos para mostrar</p>
      </div>
    )
  }

  const n = points.length
  const maxValue = niceCeiling(Math.max(...points.map((p) => p.value)))
  const xStep = n > 1 ? (W - PAD.left - PAD.right) / (n - 1) : 0
  const xAt = (i) => PAD.left + i * xStep
  const yAt = (v) => H - PAD.bottom - (v / maxValue) * (H - PAD.top - PAD.bottom)

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.value).toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${xAt(n - 1).toFixed(1)} ${(H - PAD.bottom).toFixed(1)} L ${xAt(0).toFixed(1)} ${(H - PAD.bottom).toFixed(1)} Z`

  const yTicks = [0, maxValue / 2, maxValue]
  // Solo primero, medio y último label en X — con muchas semanas, mostrarlas todas se amontona.
  const xLabelIdx = new Set([0, Math.floor((n - 1) / 2), n - 1])

  const active = hovered !== null ? points[hovered] : null

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="mb-2">
        <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
        {subtitle && <p className="text-xs text-gray-400">{subtitle}</p>}
      </div>

      <div className="relative" style={{ height: H }} onMouseLeave={() => setHovered(null)}>
        <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="overflow-visible">
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={yAt(t)} y2={yAt(t)} stroke="#e1e0d9" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              <text x={PAD.left - 6} y={yAt(t)} textAnchor="end" dominantBaseline="middle" fontSize={9} fill="#898781">
                {formatInt(Math.round(t))}
              </text>
            </g>
          ))}

          <path d={areaPath} fill={color} opacity={0.1} stroke="none" />
          <path d={linePath} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />

          {points.map((p, i) =>
            xLabelIdx.has(i) ? (
              <text key={p.label} x={xAt(i)} y={H - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize={9} fill="#898781">
                {p.label}
              </text>
            ) : null,
          )}

          {hovered !== null && (
            <>
              <line x1={xAt(hovered)} x2={xAt(hovered)} y1={PAD.top} y2={H - PAD.bottom} stroke="#c3c2b7" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              <circle cx={xAt(hovered)} cy={yAt(active.value)} r={6} fill="#fcfcfb" />
              <circle cx={xAt(hovered)} cy={yAt(active.value)} r={4} fill={color} />
            </>
          )}
        </svg>

        {/* Overlay de columnas invisibles: cada una es el "hit target" de un punto, más grande que la marca real */}
        <div className="absolute flex" style={{ left: `${(PAD.left / W) * 100}%`, right: `${(PAD.right / W) * 100}%`, top: 0, bottom: `${(PAD.bottom / H) * 100}%` }}>
          {points.map((p, i) => (
            <div key={p.label} className="flex-1 h-full" onMouseEnter={() => setHovered(i)} />
          ))}
        </div>

        {active && (
          <div
            className="absolute top-0 -translate-x-1/2 bg-white border border-gray-200 rounded shadow-sm px-2 py-1 text-xs pointer-events-none whitespace-nowrap"
            style={{ left: `${(xAt(hovered) / W) * 100}%` }}
          >
            <span className="font-semibold text-gray-900">{formatInt(active.value)}</span>{' '}
            <span className="text-gray-500">{active.label}</span>
          </div>
        )}
      </div>
    </div>
  )
}

export default TimeSeriesChart
