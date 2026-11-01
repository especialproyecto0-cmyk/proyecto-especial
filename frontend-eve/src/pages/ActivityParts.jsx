import { useEffect, useMemo, useRef } from 'react'
import { Segmented } from './assignmentsUi.jsx'
import { monthCells, monthStrip, monthTitle, MONTH_NAMES, WEEKDAY_HEADERS } from '../utils/coordinatorActivity.js'

// Las piezas del calendario de actividad, las mismas para el coordinador
// (CoordinatorActivity) y el digitador (DigitizerActivity): los plazos, los
// números, la tira de meses con el mes en cuadritos, el detalle del día y las
// tablas. Ver utils/coordinatorActivity.js.

// Qué tan oscuro es cada día (0: nada · 5: su día más alto)
const HEAT = [
  'bg-surface border-hairline text-ink-2',
  'bg-accent/10 border-transparent text-ink',
  'bg-accent/25 border-transparent text-ink',
  'bg-accent/45 border-transparent text-ink',
  'bg-accent border-transparent text-white',
  'bg-accent-hover border-transparent text-white',
]
const ROLE_TINT = {
  coordinator: 'bg-accent/10 text-accent',
  digitizer: 'bg-green-50 text-green-800',
  verifier: 'bg-amber-50 text-amber-900',
  admin: 'bg-field text-ink',
}
const initialsOf = (block) => {
  if (block.who.startsWith('El ')) return block.role === 'admin' ? 'AD' : 'VE'
  return block.who
    .split(' · ')[0]
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

// «Le diste 3 plazos para digitar:» y un botón por plazo (y «Toda la campaña»)
export function PlazoChips({ title, periods, current, onPick }) {
  return (
    <section aria-label="Plazos" className="space-y-2">
      <p className="text-[14px] font-semibold text-ink">{title}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Escoger el plazo">
        {periods.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === current}
            onClick={() => onPick(p)}
            className={`h-9 px-3.5 rounded-full text-[13px] font-medium border ${
              p.id === current ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'
            }`}
          >
            {p.chip}
          </button>
        ))}
      </div>
      {periods.some((p) => p.inferred) && (
        <p className="text-[12px] text-ink-2">≈ Armado con lo que ya estaba guardado: antes no se anotaban los plazos.</p>
      )}
    </section>
  )
}

export function StatGrid({ tiles, line }) {
  return (
    <section aria-label="Resumen" className="space-y-1.5">
      <div
        className={`grid grid-cols-2 sm:grid-cols-3 ${tiles.length > 5 ? 'lg:grid-cols-6' : tiles.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-2`}
      >
        {tiles.map((t) => (
          <div key={t.key} className="rounded-card-sm bg-field px-3 py-2.5">
            <p className="text-[20px] font-bold text-ink leading-tight">{t.value}</p>
            <p className="text-[12.5px] text-ink-2">{t.label}</p>
          </div>
        ))}
      </div>
      {line && <p className="text-[13px] text-ink-2">{line}</p>}
    </section>
  )
}

// La tira de meses, el mes en cuadritos y la leyenda. views: [[id, texto], …]
// (null: sin escoger qué mostrar). legend: { empty, more, noPlazo, alerts? }
export function ActivityCalendar({
  data,
  months,
  month,
  day,
  view,
  max,
  views,
  legend,
  verifies = false,
  emptyText,
  onMonth,
  onDay,
  onView,
}) {
  const strip = useMemo(() => monthStrip(months, data), [months, data])
  const { cells, empty } = monthCells(month, data, view, max, { verifies })
  const index = months.indexOf(month)
  const stripRef = useRef(null)
  const arrow =
    'w-10 h-10 rounded-full border border-hairline flex items-center justify-center text-ink hover:bg-field disabled:text-ink-2 disabled:opacity-40'

  // El mes que se ve, siempre a la vista en la tira (en el celular no caben todos)
  useEffect(() => {
    const box = stripRef.current
    const button = box?.querySelector('[aria-pressed="true"]')
    if (box && button) box.scrollLeft = button.offsetLeft - box.clientWidth / 2 + button.clientWidth / 2
  }, [month])

  return (
    <section aria-label="Calendario" className="rounded-card border border-hairline p-3 sm:p-4 space-y-3 min-w-0">
      <div ref={stripRef} className="relative flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Escoger el mes">
        {strip.map((s) => (
          <button
            key={s.month}
            type="button"
            onClick={() => onMonth(s.month)}
            aria-pressed={s.month === month}
            aria-label={s.label}
            className={`shrink-0 ${s.withYear ? 'min-w-[54px] px-2' : 'w-[54px]'} h-12 rounded-card-sm border flex flex-col items-center justify-center leading-tight ${
              s.month === month
                ? 'bg-ink text-surface border-ink'
                : s.hasPlazo
                  ? 'bg-accent/10 text-accent border-accent/30'
                  : 'bg-surface text-ink-2 border-hairline'
            }`}
          >
            <span className="text-[12.5px] font-semibold">{s.short}</span>
            <span className="text-[11px] opacity-90">{s.value}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={() => onMonth(months[index - 1])} disabled={index <= 0} aria-label="Mes anterior" className={arrow}>
          ‹
        </button>
        <p className="text-[16px] font-semibold text-ink min-w-[136px] text-center">{monthTitle(month)}</p>
        <button
          type="button"
          onClick={() => onMonth(months[index + 1])}
          disabled={index >= months.length - 1}
          aria-label="Mes siguiente"
          className={arrow}
        >
          ›
        </button>
        <div className="flex-1" />
        {views && <Segmented label="Qué mostrar en el calendario" options={views} value={view} onChange={onView} />}
      </div>

      {empty ? (
        <div className="rounded-card-sm bg-field px-4 py-10 text-center">
          <p className="text-[15px] font-semibold text-ink">{emptyText(MONTH_NAMES[Number(month.slice(5, 7)) - 1])}</p>
          <p className="text-[13px] text-ink-2 mt-1">Toca un mes marcado arriba para ver su actividad.</p>
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {WEEKDAY_HEADERS.map((w) => (
            <span key={w} className="text-[11.5px] font-semibold text-ink-2 text-center">
              {w}
            </span>
          ))}
          {cells.map((c, i) =>
            c ? (
              <button
                key={c.day}
                type="button"
                disabled={c.future}
                onClick={() => onDay(c.day)}
                aria-label={`${c.label}${c.alert ? ', lo frenó el límite de velocidad' : ''}`}
                aria-pressed={c.day === day}
                className={`h-14 sm:h-16 rounded-[10px] border px-1.5 py-1 flex flex-col text-left disabled:opacity-40 ${
                  c.inPlazo ? HEAT[c.level] : 'bg-field border-transparent text-ink'
                } ${c.day === day ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''}`}
              >
                <span className="flex items-center justify-between w-full text-[11px] opacity-80">
                  {c.num}
                  <span className="flex items-center gap-0.5">
                    {c.alert && <span className="w-2 h-2 rounded-[2px] bg-red-700 ring-1 ring-white" aria-hidden="true" />}
                    {c.dot && <span className="w-2 h-2 rounded-full bg-orange-600 ring-1 ring-white" aria-hidden="true" />}
                  </span>
                </span>
                <span className="text-[15px] sm:text-[17px] font-bold leading-tight">{c.value}</span>
                {c.sub && <span className="hidden sm:block text-[10.5px] opacity-80 truncate w-full">{c.sub}</span>}
              </button>
            ) : (
              <span key={`x${i}`} aria-hidden="true" />
            ),
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded border border-hairline bg-surface" />
          {legend.empty}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-accent/25" />
          <span className="w-3.5 h-3.5 rounded bg-accent" />
          {legend.more}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-orange-600" />
          {legend.returned ?? 'Devolvieron registros'}
        </span>
        {legend.alerts && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-[2px] bg-red-700" />
            Consultó cédulas más rápido de lo normal
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-field" />
          {legend.noPlazo}
        </span>
      </div>
    </section>
  )
}

// El detalle de un día: un bloque por quien hizo algo. renderList(list): lo
// que va debajo de la línea con lista («Ver los N»), si está abierta.
// listOpen: true/false (una sola lista) o cuál está abierta (line.list), si hay varias.
export function DayBlocks({ detail, footer, listOpen, onToggleList, renderList }) {
  const isOpen = (l) => (typeof listOpen === 'string' ? listOpen === l.list : !!listOpen)
  return (
    <section aria-label="El día" className="rounded-card border border-hairline px-4 pt-3.5 pb-1">
      <h3 className="text-[17px] font-semibold text-ink mb-1">{detail.title}</h3>
      {detail.blocks.map((b) => (
        <div key={b.key} className="flex gap-3 py-3 border-t border-hairline">
          <span
            className={`w-8 h-8 rounded-full text-[11.5px] font-bold flex items-center justify-center shrink-0 ${ROLE_TINT[b.role]}`}
            aria-hidden="true"
          >
            {b.initials ?? initialsOf(b)}
          </span>
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="text-[12.5px] font-semibold text-ink-2">{b.who}</p>
            {b.lines.map((l) => (
              <div key={l.key}>
                <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span
                    className={
                      l.tone === 'bad'
                        ? 'text-[13.5px] font-medium text-bad'
                        : l.small
                          ? 'text-[13.5px] text-ink-2'
                          : 'text-[15px] font-semibold text-ink'
                    }
                  >
                    {l.text}
                  </span>
                  {l.sub && <span className="text-[13px] text-ink-2">{l.sub}</span>}
                  {l.list && (
                    <button
                      type="button"
                      aria-expanded={isOpen(l)}
                      onClick={() => onToggleList(l.list)}
                      className="text-[13px] font-semibold text-accent hover:underline"
                    >
                      {isOpen(l) ? 'Ocultar' : `Ver los ${l.count.toLocaleString('es-CO')}`}
                    </button>
                  )}
                </p>
                {l.list && isOpen(l) && renderList(l.list)}
              </div>
            ))}
          </div>
        </div>
      ))}
      {footer && <p className="py-2.5 border-t border-hairline text-[12px] text-ink-2">{footer}</p>}
    </section>
  )
}

// Una lista de a 100 con «Ver más» (lo que digitó un día). list: { items, total, loading, error }
export function PagedList({ list, onMore, renderItem }) {
  const remaining = list.total - list.items.length
  return (
    <div className="mt-2 rounded-card-sm bg-field px-3 py-2">
      {list.items.length === 0 && list.loading && <p className="text-[13px] text-ink-2">Cargando…</p>}
      <ul className="divide-y divide-hairline">{list.items.map(renderItem)}</ul>
      {list.error && <p className="text-[13px] text-bad py-1">{list.error}</p>}
      {remaining > 0 && (
        <button
          type="button"
          onClick={onMore}
          disabled={list.loading}
          className="w-full mt-1 mb-1 h-10 rounded-card-sm border border-dashed border-hairline text-[13px] font-medium text-accent disabled:opacity-50"
        >
          {list.loading ? 'Cargando…' : `Ver más (faltan ${remaining.toLocaleString('es-CO')})`}
        </button>
      )}
    </div>
  )
}

// La tabla de abajo: «Semana a semana» o «Mes a mes». columns: [[clave de la fila, título], …] (4)
export function ActivityTotals({ title, first, columns, rows }) {
  const grid = 'grid grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))] gap-1 px-2'
  return (
    <section aria-label={title.split(' · ')[0]} className="rounded-card border border-hairline px-3 py-3">
      <h3 className="text-[15px] font-semibold text-ink mb-2 px-1">{title}</h3>
      <div className={`${grid} text-[11.5px] sm:text-[12.5px] font-semibold text-ink-2 pb-1.5`}>
        <span>{first}</span>
        {columns.map(([key, label]) => (
          <span key={key} className="text-right">
            {label}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          className={`${grid} py-1.5 rounded-lg text-[13px] sm:text-[14px] ${
            r.total ? 'bg-field font-bold text-ink' : r.current ? 'bg-accent/10 font-semibold text-ink' : 'text-ink'
          }`}
        >
          <span className="truncate">{r.label}</span>
          {columns.map(([key]) => (
            <span key={key} className="text-right">
              {r[key]}
            </span>
          ))}
        </div>
      ))}
    </section>
  )
}
