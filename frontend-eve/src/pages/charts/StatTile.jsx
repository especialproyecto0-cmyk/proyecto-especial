import { formatInt } from './theme.js'

// Contrato de "stat tile" de la skill: label en minúscula sin dos puntos,
// valor grande en cifras proporcionales (nunca tabular-nums a este tamaño),
// y un detalle secundario opcional (ej. "68% del total").
function StatTile({ label, value, detail, accent }) {
  return (
    <div className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5 flex flex-col gap-0.5">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <span
        className="font-display text-[28px] sm:text-[34px] leading-tight font-semibold tracking-title-tight text-ink"
        style={accent ? { color: accent } : undefined}
      >
        {typeof value === 'number' ? formatInt(value) : value}
      </span>
      {detail && <span className="text-[13px] text-ink-2">{detail}</span>}
    </div>
  )
}

export default StatTile
