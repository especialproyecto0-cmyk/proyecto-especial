import { useState } from 'react'
import Sheet from './Sheet.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { SearchBox, Segmented, control } from './assignmentsUi.jsx'
import { activeFilters, colombiaDay, rangeLabel, sheetsText } from '../utils/digitizerSheets.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Los filtros de Planillas (ver DigitizerSheetsPanel.jsx): fechas, estado (en
// «Revisadas»), digitador, búsqueda y orden. Los aplica el servidor. En el
// computador van a la vista; en el celular, la búsqueda y un botón
// «Filtros · n» que abre el resto en una ventana.
// filters: { preset, custom: { from, to }, who, closed, order }; ver EMPTY_FILTERS.

function Chips({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([id, text, count]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`h-9 px-3.5 rounded-full border text-[14px] whitespace-nowrap transition-colors ${
            value === id ? 'bg-accent border-accent text-white font-medium' : 'bg-surface border-hairline text-ink hover:bg-field'
          }`}
        >
          {text}
          {count !== undefined && <span className={value === id ? 'text-white/75' : 'text-ink-2'}> {count.toLocaleString('es-CO')}</span>}
        </button>
      ))}
    </div>
  )
}

function DateChips({ status, filters, onChange }) {
  const { preset, custom } = filters
  const options = [
    ['all', 'Todos los días'],
    ['today', 'Hoy'],
    ['yesterday', 'Ayer'],
    ['week', 'Últimos 7 días'],
    ...(status === 'closed' ? [['last30', 'Últimos 30 días'], ['month', 'Este mes']] : []),
    ['custom', preset === 'custom' && (custom.from || custom.to) ? `📅 ${rangeLabel(custom.from, custom.to)}` : '📅 Escoger fechas…'],
  ]
  const today = colombiaDay()
  return (
    <div className="space-y-2">
      <Chips label="Fechas" options={options} value={preset} onChange={(id) => onChange({ preset: id })} />
      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink-2">
          <label className="flex items-center gap-2">
            Desde
            <input
              type="date"
              value={custom.from}
              max={today}
              onChange={(e) => onChange({ custom: { ...custom, from: e.target.value } })}
              className={`${control} h-10`}
            />
          </label>
          <label className="flex items-center gap-2">
            hasta
            <input
              type="date"
              value={custom.to}
              max={today}
              onChange={(e) => onChange({ custom: { ...custom, to: e.target.value } })}
              className={`${control} h-10`}
            />
          </label>
        </div>
      )}
    </div>
  )
}

function StatusChips({ filters, statusCounts, onChange }) {
  const c = statusCounts ?? { integrated: 0, uploaded: 0, discarded: 0 }
  return (
    <Chips
      label="Estado"
      value={filters.closed}
      onChange={(id) => onChange({ closed: id })}
      options={[
        ['all', 'Todas', c.integrated + c.uploaded + c.discarded],
        ['integrated', '✓ Integradas', c.integrated],
        ['uploaded', '📄 Subidas por Excel', c.uploaded],
        ['discarded', 'Descartadas', c.discarded],
      ]}
    />
  )
}

// who: de quién son las planillas (los coordinadores que digitan, o los digitadores)
const WHO = {
  digitizers: { one: 'Digitador', all: 'Todos los digitadores', search: 'digitador' },
  coordinators: { one: 'Coordinador', all: 'Todos los coordinadores', search: 'coordinador que digitó' },
}

function WhoSelect({ filters, people, onChange, className = '', who = WHO.digitizers }) {
  return (
    <select
      value={filters.who}
      onChange={(e) => onChange({ who: e.target.value })}
      aria-label={who.one}
      className={`${control} ${className}`}
    >
      <option value="todos">{who.all}</option>
      {people.map((p) => (
        <option key={p.username} value={p.username}>
          {titleCaseName(p.name)}
        </option>
      ))}
    </select>
  )
}

const ORDER = [
  ['new', 'Más nuevas'],
  ['old', 'Más viejas'],
]

function DigitizerSheetFilters({ status, filters, onChange, onClear, query, onQuery, people, statusCounts, matched, source = 'digitizers' }) {
  const phone = useIsPhone()
  const [open, setOpen] = useState(false)
  const who = WHO[source] ?? WHO.digitizers
  const placeholder = source === 'coordinators'
    ? status === 'open' ? 'Líder, coordinador o cédula de un afiliado' : 'Líder, coordinador o cédula'
    : status === 'open' ? 'Líder, coordinador, digitador o cédula de un afiliado' : 'Líder, coordinador, digitador o cédula'

  if (!phone) {
    return (
      <div className="space-y-3 mt-4">
        {status === 'closed' && <StatusChips filters={filters} statusCounts={statusCounts} onChange={onChange} />}
        <DateChips status={status} filters={filters} onChange={onChange} />
        <div className="grid gap-2 grid-cols-[14rem_minmax(0,1fr)_auto] items-center">
          <WhoSelect filters={filters} people={people} onChange={onChange} who={who} />
          <SearchBox value={query} onChange={onQuery} placeholder={placeholder} />
          <Segmented label="Orden" value={filters.order} onChange={(order) => onChange({ order })} options={ORDER} />
        </div>
      </div>
    )
  }

  const count = activeFilters(filters, status)
  return (
    <>
      <div className="flex gap-2 mt-4">
        <div className="flex-1 min-w-0">
          <SearchBox value={query} onChange={onQuery} placeholder="Líder o cédula" />
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`h-11 px-4 shrink-0 rounded-full border text-[15px] font-medium ${count ? 'border-accent text-accent bg-accent/5' : 'border-hairline text-ink'}`}
        >
          Filtros{count ? ` · ${count}` : ''}
        </button>
      </div>
      {open && (
        <Sheet title="Filtros" onClose={() => setOpen(false)}>
          <div className="space-y-4 mt-2">
            <div>
              <p className="text-[13px] text-ink-2 mb-1.5">Fechas</p>
              <DateChips status={status} filters={filters} onChange={onChange} />
            </div>
            {status === 'closed' && (
              <div>
                <p className="text-[13px] text-ink-2 mb-1.5">Estado</p>
                <StatusChips filters={filters} statusCounts={statusCounts} onChange={onChange} />
              </div>
            )}
            <div>
              <p className="text-[13px] text-ink-2 mb-1.5">{who.one}</p>
              <WhoSelect filters={filters} people={people} onChange={onChange} className="w-full" who={who} />
            </div>
            <div>
              <p className="text-[13px] text-ink-2 mb-1.5">Orden</p>
              <Segmented label="Orden" value={filters.order} onChange={(order) => onChange({ order })} options={ORDER} />
            </div>
          </div>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={onClear}
              disabled={!count}
              className="h-11 px-4 rounded-full border border-hairline text-[15px] font-medium text-ink disabled:opacity-40"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold"
            >
              {matched === null ? 'Ver planillas' : matched === 0 ? 'Ninguna coincide' : `Ver ${sheetsText(matched)}`}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}

export default DigitizerSheetFilters
