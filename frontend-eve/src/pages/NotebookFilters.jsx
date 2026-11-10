import { useState } from 'react'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'

// Piezas de los filtros de «Mi libreta» (Notas y Reuniones): botones de un toque
// con su número, el coordinador escogido, desde–hasta, los filtros puestos (con
// ✕ y «Limpiar») y la ventana «Filtros» del celular.

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// Botones de un toque: options = [[valor, texto, número?]]
export function Chips({ label, options, value, onChange, scroll = false }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex gap-1.5 ${scroll ? 'overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0' : 'flex-wrap'}`}
    >
      {options.map(([v, text, count]) => (
        <button
          key={v || 'todo'}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`shrink-0 min-h-9 px-3 rounded-full border text-[13px] whitespace-nowrap ${value === v ? 'border-accent bg-accent text-white font-semibold' : 'border-hairline bg-surface text-ink'}`}
        >
          {text}
          {count !== undefined && count !== null ? ` · ${n(count)}` : ''}
        </button>
      ))}
    </div>
  )
}

// Un campo del filtro con su título
export function Field({ title, hint, children }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-[14px] font-semibold text-ink">{title}</span>
      {children}
      {hint && <span className="block text-[12px] text-ink-2">{hint}</span>}
    </div>
  )
}

// El coordinador del filtro: escogido (con ✕) o «Escoger coordinador».
// pickPath: dónde se busca (el Admin usa /notebook-admin/pick).
export function CoordinatorField({ cedula, name, onChange, pickPath }) {
  const [picking, setPicking] = useState(false)
  return (
    <>
      {cedula ? (
        <div className="flex items-center gap-2 min-h-11 rounded-card-sm border border-accent bg-accent/5 pl-3 pr-1">
          <span className="flex-1 min-w-0 text-[14px] font-semibold text-ink truncate">{name || cedula}</span>
          <button
            type="button"
            onClick={() => onChange('', '')}
            aria-label={`Quitar a ${name || cedula}`}
            className="w-10 h-10 rounded-full text-ink-2 text-xl hover:bg-field"
          >
            ×
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="w-full min-h-11 rounded-card-sm border border-dashed border-accent text-accent text-[14px] font-semibold"
        >
          Escoger coordinador
        </button>
      )}
      {picking && (
        <Sheet title="Escoger coordinador" onClose={() => setPicking(false)}>
          <NotebookPersonSearch
            pickPath={pickPath}
            kind="coordinator"
            label="Buscar coordinador"
            placeholder="Nombre o cédula"
            onPick={(c) => {
              onChange(c.cedula, c.name)
              setPicking(false)
            }}
            autoFocus
          />
        </Sheet>
      )}
    </>
  )
}

// Desde … hasta … (días)
export function RangeFields({ from, to, onChange }) {
  const input = 'mt-1 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal text-ink'
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block text-[12px] font-semibold text-ink-2">
        Desde
        <input type="date" value={from} onChange={(e) => onChange({ from: e.target.value, to })} className={input} />
      </label>
      <label className="block text-[12px] font-semibold text-ink-2">
        Hasta
        <input type="date" value={to} onChange={(e) => onChange({ from, to: e.target.value })} className={input} />
      </label>
    </div>
  )
}

// Los filtros puestos: cada uno con ✕, y «Limpiar»
export function ActiveFilters({ items, onClear }) {
  if (!items.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          onClick={it.onRemove}
          aria-label={`Quitar el filtro: ${it.label}`}
          className="min-h-8 inline-flex items-center gap-1.5 pl-3 pr-2 rounded-full bg-accent/10 text-accent text-[13px] font-medium"
        >
          {it.label}{' '}
          <span aria-hidden="true" className="text-[16px] leading-none">
            ×
          </span>
        </button>
      ))}
      <button type="button" onClick={onClear} className="min-h-8 px-2 text-[13px] font-semibold text-accent">
        Limpiar
      </button>
    </div>
  )
}

// «Filtros · 2» (en el celular abre la ventana; en el computador los filtros van a la vista)
export function FiltersButton({ count, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="lg:hidden min-h-10 inline-flex items-center gap-1.5 px-4 rounded-full border border-accent bg-surface text-accent text-[14px] font-semibold"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 6h16M7 12h10M10 18h4" />
      </svg>
      Filtros{count ? ` · ${count}` : ''}
    </button>
  )
}

// La ventana de filtros del celular: los campos y «Ver N». noun: [singular, plural]
export function FiltersSheet({ title, total, noun, onClear, onClose, children }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="space-y-4">{children}</div>
      <div className="mt-5 flex gap-2">
        <button
          type="button"
          onClick={onClear}
          className="min-h-12 px-5 rounded-full border border-hairline text-[15px] font-semibold text-ink"
        >
          Limpiar
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex-1 min-h-12 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
        >
          Ver {n(total)} {total === 1 ? noun[0] : noun[1]}
        </button>
      </div>
    </Sheet>
  )
}
