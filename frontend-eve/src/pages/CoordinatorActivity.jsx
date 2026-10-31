import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { DRAFT_STATES } from '../utils/coordinatorDigit.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { timeText } from '../utils/accessDeadline.js'
import {
  dayDetail,
  defaultDay,
  loginText,
  maxOf,
  monthCells,
  monthList,
  monthOf,
  monthRows,
  monthStrip,
  monthTitle,
  MONTH_NAMES,
  periodList,
  statTiles,
  verifierText,
  WEEKDAY_HEADERS,
  weekRows,
} from '../utils/coordinatorActivity.js'

// El calendario de actividad de un coordinador (Cargas › Digitadores ›
// Coordinadores › 📅, o tocando su nombre): sus plazos para digitar, cuánto
// digitó cada día, lo que hizo con lo suyo el verificador (aprobó, dejó por
// fuera, devolvió) y lo que integró el admin. Un contador por día: de lo que
// revisaron e integraron se ve cuántos; la lista, solo de lo que digitó ese
// día. Ver utils/coordinatorActivity.js y backend coordinator-activity.ts.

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
  verifier: 'bg-amber-50 text-amber-900',
  admin: 'bg-green-50 text-green-800',
}
const initialsOf = (who) =>
  who
    .split(' · ')[0]
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

function CoordinatorActivity({ cedula, name, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [periodId, setPeriodId] = useState(null)
  const [month, setMonth] = useState(null)
  const [day, setDay] = useState(null)
  const [view, setView] = useState('coordinator')
  const person = usePersonDetail()

  useEffect(() => {
    api
      .get(`/coordinator-access/${encodeURIComponent(cedula)}/activity`)
      .then((res) => {
        const d = res.data
        const periods = periodList(d)
        // Abre en el plazo más reciente (o en toda la campaña, si nunca tuvo)
        const start = periods.length > 1 ? periods[periods.length - 1] : periods[0]
        setData(d)
        setPeriodId(start.id)
        setMonth(start.month)
        setDay(defaultDay(start.month, d))
      })
      .catch((err) =>
        setError(
          isUnreachable(err) ? 'Sin señal: para ver la actividad necesitas internet.' : err.response?.data?.message || 'No se pudo cargar',
        ),
      )
  }, [cedula])

  const periods = useMemo(() => (data ? periodList(data) : []), [data])
  const months = useMemo(() => (data ? monthList(data) : []), [data])
  const max = useMemo(() => (data ? maxOf(data.days, view) : 0), [data, view])
  const first = titleCaseName(String(name ?? '').split(' ')[0] ?? '')

  function openMonth(m) {
    setMonth(m)
    setDay(defaultDay(m, data))
  }

  function openPeriod(p) {
    setPeriodId(p.id)
    openMonth(p.month)
  }

  const plazos = periods.length - 1
  const period = periods.find((p) => p.id === periodId) ?? periods[0]

  return (
    <Sheet title={`Actividad de ${titleCaseName(name)}`} subtitle={data ? subtitleOf(data) : undefined} onClose={onClose} xwide>
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {error && <p className="text-[14px] text-bad">{error}</p>}
      {data && period && (
        <div className="space-y-4">
          {person && (
            <button
              type="button"
              onClick={() => person.openPerson(cedula)}
              className="text-[14px] font-semibold text-accent hover:underline -mt-2"
            >
              Ver datos personales
            </button>
          )}

          <section aria-label="Plazos para digitar" className="space-y-2">
            <p className="text-[14px] font-semibold text-ink">
              {plazos === 0
                ? 'Todavía no le has dado plazo para digitar.'
                : `Le diste ${plazos === 1 ? '1 plazo' : `${plazos} plazos`} para digitar:`}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Escoger el plazo">
              {periods.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={p.id === period.id}
                  onClick={() => openPeriod(p)}
                  className={`h-9 px-3.5 rounded-full text-[13px] font-medium border ${
                    p.id === period.id ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'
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

          <section aria-label="Resumen" className="space-y-1.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {statTiles(period).map((t) => (
                <div key={t.key} className="rounded-card-sm bg-field px-3 py-2.5">
                  <p className="text-[20px] font-bold text-ink leading-tight">{t.value}</p>
                  <p className="text-[12.5px] text-ink-2">{t.label}</p>
                </div>
              ))}
            </div>
            <p className="text-[13px] text-ink-2">
              {loginText(period)}
              {period.id !== 'all' && ' · cuenta también lo que se revisó e integró después de cerrado el plazo'}
            </p>
          </section>

          <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4 items-start">
            <Calendar
              data={data}
              months={months}
              month={month}
              day={day}
              view={view}
              max={max}
              first={first}
              onMonth={openMonth}
              onDay={setDay}
              onView={setView}
            />
            <div className="space-y-4 min-w-0">
              <DayDetail key={day} data={data} day={day} cedula={cedula} first={first} />
              <Totals data={data} months={months} month={month} day={day} byMonth={period.id === 'all'} />
            </div>
          </div>

          {sinceNote(data) && <p className="text-[12px] text-ink-2">{sinceNote(data)}</p>}
        </div>
      )}
    </Sheet>
  )
}

function subtitleOf(data) {
  return [data.coordinator.groupName ?? 'Sin grupo', verifierText(data.coordinator.verifierName, data.verifiers)].join(' · ')
}

// Desde cuándo se anota todo (lo de antes se armó con lo guardado)
function sinceNote(data) {
  if (!data.since) return ''
  const since = new Date(new Date(data.since).getTime() - 5 * 3600000).toISOString().slice(0, 10)
  if (!data.days.some((d) => d.day < since)) return ''
  const [y, m, d] = since.split('-').map(Number)
  return `El calendario anota todo desde el ${d} de ${MONTH_NAMES[m - 1]} de ${y}. Lo de antes se armó con lo que ya estaba guardado: de esos días no se sabe cuáles entró a EVE sin digitar.`
}

function Calendar({ data, months, month, day, view, max, first, onMonth, onDay, onView }) {
  const strip = useMemo(() => monthStrip(months, data), [months, data])
  const stripRef = useRef(null)
  // El mes que se ve, siempre a la vista en la tira (en el celular no caben todos)
  useEffect(() => {
    const box = stripRef.current
    const button = box?.querySelector('[aria-pressed="true"]')
    if (box && button) box.scrollLeft = button.offsetLeft - box.clientWidth / 2 + button.clientWidth / 2
  }, [month])
  const { cells, empty } = monthCells(month, data, view, max)
  const index = months.indexOf(month)
  const arrow =
    'w-10 h-10 rounded-full border border-hairline flex items-center justify-center text-ink hover:bg-field disabled:text-ink-2 disabled:opacity-40'
  const [, m] = month.split('-').map(Number)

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
            className={`shrink-0 w-[54px] h-12 rounded-card-sm border flex flex-col items-center justify-center leading-tight ${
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
        <Segmented
          label="Qué mostrar en el calendario"
          options={[
            ['coordinator', `Lo que digitó ${first}`],
            ['verifier', 'Lo que revisaron'],
          ]}
          value={view}
          onChange={onView}
        />
      </div>

      {empty ? (
        <div className="rounded-card-sm bg-field px-4 py-10 text-center">
          <p className="text-[15px] font-semibold text-ink">
            En {MONTH_NAMES[m - 1]} {first} no tenía plazo, y nadie hizo nada con lo suyo.
          </p>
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
                aria-label={c.label}
                aria-pressed={c.day === day}
                className={`h-14 sm:h-16 rounded-[10px] border px-1.5 py-1 flex flex-col text-left disabled:opacity-40 ${
                  c.inPlazo ? HEAT[c.level] : 'bg-field border-transparent text-ink'
                } ${c.day === day ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''}`}
              >
                <span className="flex items-center justify-between w-full text-[11px] opacity-80">
                  {c.num}
                  {c.dot && <span className="w-2 h-2 rounded-full bg-orange-600 ring-1 ring-white" aria-hidden="true" />}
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
          {view === 'coordinator' ? 'No digitó' : 'No revisaron nada'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-accent/25" />
          <span className="w-3.5 h-3.5 rounded bg-accent" />
          {view === 'coordinator' ? 'Más oscuro, digitó más' : 'Más oscuro, revisaron más'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-orange-600" />
          Devolvieron registros
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-field" />
          Sin plazo (igual se ve lo que revisaron e integraron)
        </span>
      </div>
    </section>
  )
}

function DayDetail({ data, day, cedula, first }) {
  const detail = dayDetail(day, data)
  const [list, setList] = useState(null) // { items, total, loading, error }

  async function loadTyped(offset = 0) {
    setList((l) => ({ items: offset ? (l?.items ?? []) : [], total: l?.total ?? 0, loading: true, error: '' }))
    try {
      const res = await api.get(`/coordinator-access/${encodeURIComponent(cedula)}/activity/typed`, { params: { day, offset } })
      setList((l) => ({
        items: [...(offset ? (l?.items ?? []) : []), ...res.data.items],
        total: res.data.total,
        loading: false,
        error: '',
      }))
    } catch (err) {
      setList((l) => ({
        ...(l ?? { items: [], total: 0 }),
        loading: false,
        error: isUnreachable(err) ? 'Sin señal.' : 'No se pudo cargar',
      }))
    }
  }

  return (
    <section aria-label="El día" className="rounded-card border border-hairline px-4 pt-3.5 pb-1">
      <h3 className="text-[17px] font-semibold text-ink mb-1">{detail.title}</h3>
      {detail.blocks.map((b) => (
        <div key={b.key} className="flex gap-3 py-3 border-t border-hairline">
          <span
            className={`w-8 h-8 rounded-full text-[11.5px] font-bold flex items-center justify-center shrink-0 ${ROLE_TINT[b.role]}`}
            aria-hidden="true"
          >
            {b.who.startsWith('El ') ? (b.role === 'admin' ? 'AD' : 'VE') : initialsOf(b.who)}
          </span>
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="text-[12.5px] font-semibold text-ink-2">{b.who}</p>
            {b.lines.map((l) => (
              <div key={l.key}>
                <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="text-[15px] font-semibold text-ink">{l.text}</span>
                  {l.sub && <span className="text-[13px] text-ink-2">{l.sub}</span>}
                  {l.list === 'typed' && (
                    <button
                      type="button"
                      aria-expanded={!!list}
                      onClick={() => (list ? setList(null) : loadTyped(0))}
                      className="text-[13px] font-semibold text-accent hover:underline"
                    >
                      {list ? 'Ocultar' : `Ver los ${l.count.toLocaleString('es-CO')}`}
                    </button>
                  )}
                </p>
                {l.list === 'typed' && list && <TypedList list={list} onMore={() => loadTyped(list.items.length)} />}
              </div>
            ))}
          </div>
        </div>
      ))}
      <p className="py-2.5 border-t border-hairline text-[12px] text-ink-2">
        De lo que revisaron e integraron se ve cuántos; la lista, solo de lo que digitó {first} ese día.
      </p>
    </section>
  )
}

function TypedList({ list, onMore }) {
  const remaining = list.total - list.items.length
  return (
    <div className="mt-2 rounded-card-sm bg-field px-3 py-2">
      {list.items.length === 0 && list.loading && <p className="text-[13px] text-ink-2">Cargando…</p>}
      <ul className="divide-y divide-hairline">
        {list.items.map((d) => {
          const state = DRAFT_STATES[d.state] ?? DRAFT_STATES.reviewed
          return (
            <li key={d.id} className="py-2 flex items-center gap-2">
              <span className="flex-1 min-w-0">
                <span className="block text-[13.5px] text-ink break-words">{titleCaseName(d.name)}</span>
                <span className="block text-[12px] text-ink-2">
                  CC {d.cedula} · líder {titleCaseName(d.leaderName)} · {timeText(new Date(d.at))}
                </span>
              </span>
              <span className={`shrink-0 text-[11.5px] font-semibold rounded-full px-2 py-0.5 ${state.className}`}>{state.label}</span>
            </li>
          )
        })}
      </ul>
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

function Totals({ data, months, month, day, byMonth }) {
  const rows = byMonth ? monthRows(months, data, month) : weekRows(month, data, monthOf(day) === month ? day : '')
  const [, m] = month.split('-').map(Number)
  const grid = 'grid grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))] gap-1 px-2'
  return (
    <section aria-label={byMonth ? 'Mes a mes' : 'Semana a semana'} className="rounded-card border border-hairline px-3 py-3">
      <h3 className="text-[15px] font-semibold text-ink mb-2 px-1">{byMonth ? 'Mes a mes' : `Semana a semana · ${MONTH_NAMES[m - 1]}`}</h3>
      <div className={`${grid} text-[11.5px] sm:text-[12.5px] font-semibold text-ink-2 pb-1.5`}>
        <span>{byMonth ? 'Mes' : 'Semana'}</span>
        <span className="text-right">Digitó</span>
        <span className="text-right">Aprob.</span>
        <span className="text-right">Devuel.</span>
        <span className="text-right">A la base</span>
      </div>
      {rows.map((r) => (
        <div
          key={r.key}
          className={`${grid} py-1.5 rounded-lg text-[13px] sm:text-[14px] ${r.total ? 'bg-field font-bold text-ink' : r.current ? 'bg-accent/10 font-semibold text-ink' : 'text-ink'}`}
        >
          <span className="truncate">{r.label}</span>
          <span className="text-right">{r.typed}</span>
          <span className="text-right">{r.approved}</span>
          <span className="text-right">{r.returned}</span>
          <span className="text-right">{r.integrated}</span>
        </div>
      ))}
    </section>
  )
}

export default CoordinatorActivity
