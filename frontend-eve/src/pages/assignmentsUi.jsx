import { useState } from 'react'
import { keysState, toggleKeys } from '../utils/leaderSelection.js'
import { TriCheckbox } from './ListControls.jsx'
import useActiveTabInView from '../hooks/useActiveTabInView.js'

// Piezas comunes de Asignaciones (Pedagogía de Líderes y de Afiliados): el
// mismo buscador, las mismas cifras, los mismos grupos plegables y la misma
// barra para quitar en bloque, así las dos pantallas se manejan igual.

export const control =
  'h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40'

// Cuántas filas se pintan de entrada en un grupo abierto. Con 70 no pasa
// nada, pero un grupo de 2.000 (ej. "Sin coordinador" en una base grande)
// trabaría el celular: se muestran de a 100 con "Ver más".
export const ROWS_STEP = 100

export function SearchBox({ value, onChange, placeholder, autoFocus = false }) {
  return (
    <div className="relative">
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="9" cy="9" r="6" />
        <path d="m14 14 4 4" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        className={`${control} w-full pl-10 placeholder:text-ink-2/80`}
      />
    </div>
  )
}

export function Stat({ value, label }) {
  return (
    <div className="rounded-card-sm bg-field px-4 py-3">
      <p className="font-display text-[22px] font-semibold tracking-title text-ink leading-tight">{value.toLocaleString('es-CO')}</p>
      <p className="text-[13px] text-ink-2">{label}</p>
    </div>
  )
}

// En el celular, si no caben, se deslizan de lado (como SubTabs) y la escogida
// queda a la vista: así nunca empujan la página más ancha que la pantalla.
export function Segmented({ options, value, onChange, label }) {
  const rowRef = useActiveTabInView(value)
  return (
    <div ref={rowRef} role="tablist" aria-label={label} className="inline-flex self-start max-w-full overflow-x-auto rounded-full bg-field p-1">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`h-9 px-4 shrink-0 whitespace-nowrap rounded-full text-[13px] font-medium transition ${value === id ? 'bg-surface text-ink shadow-card-sm' : 'text-ink-2 hover:text-ink'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

const initials = (label) =>
  label
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')

// Un grupo de "Asignados" (un Pedagogo, o un Coordinador). Las filas solo se
// pintan con el grupo abierto. La casilla del grupo marca todas sus filas —
// así se quitan los 70 líderes de un Pedagogo de un solo golpe.
// group: { key, label, countText, suspended?, rows: [{ key, title, subtitle, badge, removeLabel }] }; onRemove(row) quita una.
// suspended: el pedagogo tiene la cuenta suspendida (Credenciales) — sus líderes siguen ahí.
// readOnly: solo mirar (ej. el Supervisor en Llamadas), sin casillas ni "Quitar".
// Un grupo sin filas (ej. un llamador sin nada) se muestra, pero no se abre.
export function AssignedGroup({ group, open, onToggleOpen, selected, setSelected, onRemove, readOnly = false }) {
  const [shown, setShown] = useState(ROWS_STEP)
  const keys = group.rows.map((r) => r.key)
  const marked = keys.filter((k) => selected.has(k)).length
  const empty = keys.length === 0
  return (
    <section className="rounded-card-sm border border-hairline overflow-hidden">
      <div className="flex items-center gap-3 pl-4 pr-2 min-h-12 bg-field">
        {!readOnly && !empty && (
          <TriCheckbox
            state={keysState(keys, selected)}
            onChange={() => setSelected((s) => toggleKeys(keys, s))}
            label={`Marcar todo lo de ${group.label}`}
          />
        )}
        {!readOnly && empty && <span aria-hidden="true" className="w-4 shrink-0" />}
        <button
          type="button"
          onClick={onToggleOpen}
          disabled={empty}
          aria-expanded={empty ? undefined : open}
          className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 shrink-0 rounded-full bg-purple-100 text-purple-700 text-[13px] font-semibold flex items-center justify-center"
          >
            {initials(group.label)}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold text-ink truncate">{group.label}</span>
            <span className="flex items-center gap-1.5 min-w-0 text-[13px] text-ink-2">
              {group.suspended && (
                <span className="shrink-0 text-[12px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 rounded-full px-2 leading-5">
                  ⏸ Suspendido
                </span>
              )}
              <span className="min-w-0">
                {marked > 0 ? `${marked.toLocaleString('es-CO')} marcados · ` : ''}
                {group.countText}
              </span>
            </span>
          </span>
          {!empty && (
            <span aria-hidden="true" className={`px-2 text-ink-2/70 transition-transform ${open ? 'rotate-90' : ''}`}>
              ›
            </span>
          )}
        </button>
      </div>
      {open && !empty && (
        <ul className="divide-y divide-hairline">
          {group.rows.slice(0, shown).map((r) => (
            <li key={r.key} className={`flex items-center gap-3 pl-4 pr-2 ${readOnly ? 'py-2' : 'py-1.5'}`}>
              {!readOnly && (
                <input
                  type="checkbox"
                  checked={selected.has(r.key)}
                  onChange={() => setSelected((s) => toggleKeys([r.key], s))}
                  aria-label={`Marcar ${r.removeLabel}`}
                  className="w-4 h-4 shrink-0 accent-purple-600"
                />
              )}
              <span className="flex-1 min-w-0 py-1">
                <span className="block text-[15px] text-ink truncate">{r.title}</span>
                {r.subtitle && <span className="block text-[13px] text-ink-2">{r.subtitle}</span>}
                {r.badge}
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => onRemove(r)}
                  className="h-11 px-3 shrink-0 text-[15px] text-bad hover:underline"
                  aria-label={`Quitar ${r.removeLabel}`}
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
          {group.rows.length > shown && (
            <li className="px-4 py-2">
              <button
                type="button"
                onClick={() => setShown((n) => n + ROWS_STEP)}
                className="h-11 text-[15px] text-accent hover:text-accent-hover"
              >
                Ver {Math.min(ROWS_STEP, group.rows.length - shown).toLocaleString('es-CO')} más de{' '}
                {group.rows.length.toLocaleString('es-CO')}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

// Barra que aparece al marcar filas en "Asignados": cuántas van, desmarcar y
// quitar todas de una vez. Va pegada abajo para que se vea aunque la lista
// sea larga. Deja libre la esquina del botón "Volver arriba".
// extra (opcional): otro botón antes de "Quitar" (ej. «Pasar a otro digitador…»);
// children (opcional): lo que se abre debajo (ej. a quién pasarlos).
export function SelectionBar({ text, buttonText, onClear, onRemove, removing, extra, children }) {
  return (
    <div className="sticky bottom-0 z-10 mt-3 -mx-4 sm:-mx-5 -mb-4 sm:-mb-5 pl-4 sm:pl-5 pr-20 py-3 bg-surface/95 backdrop-blur border-t border-hairline rounded-b-card flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <p className="text-[15px] text-ink sm:flex-1">{text}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onClear} className="h-11 px-4 text-[15px] text-accent hover:text-accent-hover">
            Desmarcar
          </button>
          {extra}
          <button
            type="button"
            onClick={onRemove}
            disabled={removing}
            className="h-11 px-5 flex-1 sm:flex-none rounded-full bg-bad text-white text-[15px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            {removing ? 'Quitando…' : buttonText}
          </button>
        </div>
      </div>
      {children}
    </div>
  )
}

// Aviso después de asignar o quitar. Si viene undo, ofrece deshacer (útil al
// quitar muchos de golpe por error).
export function Notice({ notice, onUndo, undoing }) {
  if (!notice) return null
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 mt-3 rounded-card-sm px-3 py-2 text-[15px] ${notice.error ? 'bg-red-50 text-bad' : 'bg-green-50 text-ok'}`}
    >
      <span className="flex-1 min-w-0">{notice.text}</span>
      {notice.undo && (
        <button
          type="button"
          onClick={onUndo}
          disabled={undoing}
          className="h-9 px-3 rounded-full bg-surface text-accent font-medium disabled:opacity-40"
        >
          {undoing ? 'Deshaciendo…' : 'Deshacer'}
        </button>
      )}
    </div>
  )
}

// Un Coordinador en "Asignar": la casilla marca a todos sus líderes que se
// pueden marcar; al tocar el nombre se abren uno a uno.
// rows: [{ key, label, sub, disabled, chip }]
// disabled: no hay nada que marcar en él (ej. ya está completo con otro llamador); igual se puede abrir.
export function PickerGroup({
  name,
  countText,
  chip,
  state,
  onToggleAll,
  open,
  onToggleOpen,
  rows,
  selected,
  onToggleRow,
  emptyText,
  disabled = false,
  checkLabel,
}) {
  const [shown, setShown] = useState(ROWS_STEP)
  return (
    <li>
      <div className="flex items-center gap-3 px-4 min-h-12 bg-surface">
        <TriCheckbox
          state={disabled ? 'none' : state}
          onChange={onToggleAll}
          disabled={disabled}
          label={checkLabel ?? `Todos los líderes de ${name}`}
        />
        <button type="button" onClick={onToggleOpen} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 py-3 text-left">
          <span className={`flex-1 min-w-0 ${disabled ? 'opacity-60' : ''}`}>
            <span className="block text-[15px] font-medium text-ink truncate">{name}</span>
            {chip && <span className="block text-[13px] text-ink-2">{chip}</span>}
          </span>
          <span className="text-[13px] text-ink-2 shrink-0">{countText}</span>
          <span aria-hidden="true" className={`text-ink-2/70 transition-transform ${open ? 'rotate-90' : ''}`}>
            ›
          </span>
        </button>
      </div>
      {open && (
        <ul className="bg-field/50">
          {rows.length === 0 && <li className="pl-11 pr-4 py-3 text-[13px] text-ink-2">{emptyText}</li>}
          {rows.slice(0, shown).map((r) => (
            <li key={r.key}>
              <label
                className={`flex items-center gap-3 pl-11 pr-4 min-h-11 ${r.disabled ? 'opacity-60' : 'cursor-pointer hover:bg-field'}`}
              >
                <input
                  type="checkbox"
                  checked={!r.disabled && selected.has(r.key)}
                  disabled={r.disabled}
                  onChange={() => onToggleRow(r.key)}
                  className="w-4 h-4 shrink-0 accent-purple-600"
                />
                <span className="flex-1 min-w-0 py-1.5">
                  <span className="block text-[15px] text-ink truncate">{r.label}</span>
                  {r.chip && <span className="block text-[13px] text-ink-2 truncate">{r.chip}</span>}
                </span>
                <span className="text-[13px] text-ink-2 shrink-0">{r.sub}</span>
              </label>
            </li>
          ))}
          {rows.length > shown && (
            <li className="pl-11 pr-4 py-1">
              <button
                type="button"
                onClick={() => setShown((n) => n + ROWS_STEP)}
                className="h-11 text-[15px] text-accent hover:text-accent-hover"
              >
                Ver {Math.min(ROWS_STEP, rows.length - shown).toLocaleString('es-CO')} más de {rows.length.toLocaleString('es-CO')}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  )
}
