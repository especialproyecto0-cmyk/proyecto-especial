import { plateLabel, POINT_STATES, pct } from '../utils/transport.js'

// Piezas de las pantallas de Transporte (admin, coordinador y encargado del punto)

// La placa como se ve en el carro: amarilla con borde negro
export function Plate({ plate, big = false, muted = false }) {
  if (!plate) {
    return (
      <span
        aria-label="Sin placa todavía"
        className={`inline-block whitespace-nowrap rounded border-2 border-dashed border-hairline bg-field font-bold tracking-wider text-ink-2 ${big ? 'px-2 py-1 text-[15px]' : 'px-1.5 py-0.5 text-[13px]'}`}
      >
        — — —
      </span>
    )
  }
  return (
    <span
      className={`inline-block whitespace-nowrap rounded border-2 border-[#121212] font-bold tracking-wider text-[#121212] ${muted ? 'bg-[#F5C518]/60' : 'bg-[#F5C518]'} ${big ? 'px-2 py-1 text-[15px]' : 'px-1.5 py-0.5 text-[13px]'}`}
    >
      {plateLabel(plate)}
    </span>
  )
}

// Un número grande con lo que significa
export function Kpi({ value, label, tone }) {
  const tones = { bad: 'bg-bad/10', warn: 'bg-warn/10', ok: 'bg-ok/10' }
  const ink = { bad: 'text-bad', warn: 'text-[#8A4B00]', ok: 'text-[#1B6E33]' }
  return (
    <div className={`rounded-card shadow-card-sm p-3.5 flex flex-col gap-0.5 ${tones[tone] ?? 'bg-surface'}`}>
      <span className={`font-display text-[26px] leading-tight font-semibold ${ink[tone] ?? 'text-ink'}`}>
        {typeof value === 'number' ? value.toLocaleString('es-CO') : value}
      </span>
      <span className="text-[13px] text-ink-2">{label}</span>
    </div>
  )
}

const TONE_BADGE = {
  bad: 'bg-bad/10 text-bad',
  warn: 'bg-warn/15 text-[#8A4B00]',
  ok: 'bg-ok/10 text-[#1B6E33]',
  blue: 'bg-accent/10 text-accent',
  gray: 'bg-field text-ink-2',
}

export function Badge({ tone = 'gray', children }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TONE_BADGE[tone] ?? TONE_BADGE.gray}`}
    >
      {children}
    </span>
  )
}

export function StateBadge({ state, children }) {
  const s = POINT_STATES[state] ?? POINT_STATES.ok
  return <Badge tone={s.tone}>{children ?? s.label}</Badge>
}

// Barra de avance (verde al completar)
export function Progress({ value, total, thin = false }) {
  const p = pct(value, total)
  const color = p >= 100 ? 'bg-ok' : p >= 50 ? 'bg-accent' : 'bg-warn'
  return (
    <span aria-hidden="true" className={`block w-full overflow-hidden rounded-full bg-field ${thin ? 'h-1.5' : 'h-2'}`}>
      <span className={`block h-full rounded-full ${color}`} style={{ width: `${p}%` }} />
    </span>
  )
}

// Una línea de «Para revisar» con su punto de color
export function AlertRow({ level, text, action, onAction }) {
  const dot = { red: 'bg-bad', orange: 'bg-warn', blue: 'bg-accent' }[level] ?? 'bg-ink-2'
  return (
    <div className="flex items-center gap-3 border-t border-hairline py-2 text-[14px] first:border-t-0">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="flex-1 min-w-0 text-ink">{text}</span>
      {action && (
        <button type="button" onClick={onAction} className="shrink-0 text-[13px] font-semibold text-accent hover:underline">
          {action}
        </button>
      )}
    </div>
  )
}

// Un cuadro blanco con título
export function Card({ title, aside, children, className = '' }) {
  return (
    <section className={`rounded-card bg-surface shadow-card-sm p-4 ${className}`}>
      {(title || aside) && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {title && <h2 className="min-w-[11rem] flex-1 text-[15px] font-semibold text-ink">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export const inputClass =
  'h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink focus:border-accent focus:outline-none'
export const primaryButton =
  'inline-flex min-h-[44px] items-center justify-center rounded-full bg-accent px-5 text-[15px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50'
export const secondaryButton =
  'inline-flex min-h-[44px] items-center justify-center rounded-full border border-hairline bg-surface px-4 text-[14px] font-semibold text-ink hover:bg-field disabled:opacity-50'
