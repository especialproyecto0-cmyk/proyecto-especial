import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import TimeSeriesChart from './charts/TimeSeriesChart.jsx'
import { CATEGORICAL } from './charts/theme.js'
import useIsPhone from '../hooks/useIsPhone.js'
import { campaignOptionLabel } from '../utils/platformItems.js'
import { MONTH_NAMES, WEEKDAY_HEADERS, addMonths, monthTitle } from '../utils/coordinatorActivity.js'
import {
  FILTERS,
  KIND_TEXT,
  MARKS,
  activityText,
  chartPoints,
  closingText,
  dayCounts,
  dayTitle,
  exportRange,
  monthCalendar,
  monthDays,
  monthRange,
  monthSummaryText,
  movementsFileName,
  shortDay,
  signed,
  timeText,
  whoText,
} from '../utils/movements.js'

// Super Admin › Movimientos (ver backend movements/ y ADR 0010): cómo se movió la información de una campaña, como
// un calendario. Cada día dice cuánto entró y salió; al tocarlo, qué pasó: las cargas de Excel con su archivo, los
// borrados con su motivo, las integraciones y restauraciones, y lo uno por uno de cada persona. Lo de antes de que
// empezara el registro se reconstruyó con la fecha de registro de lo que hay hoy (y así se dice).

const card = 'bg-surface rounded-card shadow-card-sm p-4 sm:p-5'
const primary = 'min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-50'
const secondary =
  'min-h-11 px-4 rounded-full border border-hairline bg-surface text-[15px] font-semibold text-accent hover:bg-field disabled:opacity-50'
const arrow =
  'w-10 h-10 rounded-full border border-hairline flex items-center justify-center text-ink hover:bg-field disabled:text-ink-2 disabled:opacity-40'
const KIND_TONE = {
  carga: 'bg-accent/10 text-accent',
  borrado: 'bg-red-50 text-bad',
  integracion: 'bg-violet-50 text-violet-700',
  restauracion: 'bg-orange-50 text-orange-700',
}
const SHOWS = {
  all: null,
  carga: ['carga'],
  borrado: ['borrado'],
  digitacion: [],
  integracion: ['integracion', 'restauracion'],
}
const errorOf = (err, fallback) => err?.response?.data?.message || fallback

// El día que se abre solo en el computador: hoy en el mes de hoy; si no, el último con algo
function defaultDay(data) {
  if (data.month === data.today.slice(0, 7)) return data.today
  return monthDays(data)[0]?.day ?? null
}

function PlatformMovements({ campaigns, focusCampaignId, loading = false }) {
  const phone = useIsPhone()
  // La campaña: la de su tarjeta («Movimientos ›») o la primera (PlatformDashboard la vuelve a armar si cambia)
  const [campaignId, setCampaignId] = useState(focusCampaignId ?? campaigns[0]?.id ?? null)
  const [month, setMonth] = useState(null)
  const [filter, setFilter] = useState('all')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [totals, setTotals] = useState(null)
  const [day, setDay] = useState(null)
  // En el celular, el día se abre en una ventana solo cuando se toca
  const [sheetOpen, setSheetOpen] = useState(false)
  // Lo de un día, con de qué campaña y día es (así no se ve el de antes mientras llega el nuevo)
  const [loaded, setLoaded] = useState(null)
  const [downloading, setDownloading] = useState(false)

  // El mes
  useEffect(() => {
    if (!campaignId) return undefined
    let alive = true
    api
      .get(`/platform/campaigns/${campaignId}/movements/month`, { params: month ? { month } : {} })
      .then((res) => {
        if (!alive) return
        setError('')
        setData(res.data)
        setDay((current) => (current && current.startsWith(res.data.month) ? current : phone ? null : defaultDay(res.data)))
      })
      .catch((err) => alive && setError(errorOf(err, 'No se pudieron cargar los movimientos. Revisa la conexión.')))
    return () => {
      alive = false
    }
    // phone: solo para el día que se abre solo; no hace falta volver a pedir el mes si cambia
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, month])

  // La curva de afiliados (toda la campaña)
  useEffect(() => {
    if (!campaignId) return undefined
    let alive = true
    api
      .get(`/platform/campaigns/${campaignId}/movements/totals`)
      .then((res) => alive && setTotals(res.data.days))
      .catch(() => alive && setTotals([]))
    return () => {
      alive = false
    }
  }, [campaignId])

  // El día escogido
  const dayKey = campaignId && day ? `${campaignId}|${day}` : null
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!dayKey) return undefined
    let alive = true
    api
      .get(`/platform/campaigns/${campaignId}/movements/day`, { params: { day } })
      .then((res) => alive && setLoaded({ key: dayKey, detail: res.data, error: '' }))
      .catch(
        (err) => alive && setLoaded({ key: dayKey, detail: null, error: errorOf(err, 'No se pudo cargar ese día. Revisa la conexión.') }),
      )
    return () => {
      alive = false
    }
  }, [dayKey, campaignId, day, retry])
  const current = loaded?.key === dayKey ? loaded : null
  const detail = current?.detail ?? null
  const detailError = current?.error ?? ''
  const loadDay = () => {
    setLoaded(null)
    setRetry((r) => r + 1)
  }

  const campaign = campaigns.find((c) => c.id === campaignId)
  const months = useMemo(() => (data ? monthRange(data.firstDay, data.today) : []), [data])
  const points = useMemo(() => (totals && data ? chartPoints(totals, data.today) : []), [totals, data])

  async function download(range) {
    setDownloading(true)
    try {
      const res = await api.get(`/platform/campaigns/${campaignId}/movements/export.xlsx`, {
        params: Object.fromEntries(Object.entries(range).filter(([, v]) => v)),
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = movementsFileName(campaign?.name, range.from, range.to)
      link.click()
      URL.revokeObjectURL(url)
      return true
    } catch {
      return false
    } finally {
      setDownloading(false)
    }
  }

  if (campaigns.length === 0) {
    return (
      <div className={card}>
        <p className="text-[15px] text-ink-2">{loading ? 'Cargando campañas…' : 'Todavía no hay campañas.'}</p>
      </div>
    )
  }

  const changeCampaign = (id) => {
    setCampaignId(id)
    setMonth(null)
    setDay(null)
    setData(null)
    setTotals(null)
  }

  return (
    <div className="space-y-4" data-testid="movimientos">
      <div className={card}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[220px]">
            <span className="block text-[13px] font-medium text-ink-2 mb-1">Campaña</span>
            <select
              value={campaignId ?? ''}
              onChange={(e) => changeCampaign(Number(e.target.value))}
              className="w-full min-h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {campaignOptionLabel(c)}
                </option>
              ))}
            </select>
          </label>
          <DownloadButton month={data?.month} disabled={!data} busy={downloading} onDownload={download} />
        </div>
        {data && (
          <p className="text-[13px] text-ink-2 mt-3">
            Desde el {shortDay(data.since)} se anota todo lo que pasa en la campaña. Lo de antes se reconstruyó con la fecha de registro de
            lo que hay hoy: no incluye lo que se borró antes de ese día.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="text-[14px] text-bad">
          {error}
        </p>
      )}

      {data && points.length > 1 && (
        <TimeSeriesChart
          title="Afiliados, día por día"
          subtitle={`Cuántos había al cierre de cada día${points.some((p) => p.rebuilt) ? ` (antes del ${shortDay(data.since)}, reconstruido)` : ''}`}
          points={points}
          color={CATEGORICAL[0]}
        />
      )}
      {data && totals && points.length <= 1 && (
        <div className={card}>
          <h3 className="text-sm font-semibold text-gray-800">Afiliados, día por día</h3>
          <p className="text-[14px] text-ink-2 mt-1">
            {points.length === 1 ? `Hoy hay ${points[0].value.toLocaleString('es-CO')} afiliados. ` : ''}La curva aparece cuando haya
            registro de dos días o más.
          </p>
        </div>
      )}

      {data && (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-4 space-y-4 lg:space-y-0 items-start">
          <section aria-label="Calendario de movimientos" className={`${card} space-y-3 min-w-0`}>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setMonth(addMonths(data.month, -1))}
                disabled={!months.length || data.month <= months[0]}
                aria-label="Mes anterior"
                className={arrow}
              >
                ‹
              </button>
              <h3 className="text-[16px] font-semibold text-ink min-w-[136px] text-center">{monthTitle(data.month)}</h3>
              <button
                type="button"
                onClick={() => setMonth(addMonths(data.month, 1))}
                disabled={data.month >= data.today.slice(0, 7)}
                aria-label="Mes siguiente"
                className={arrow}
              >
                ›
              </button>
            </div>
            <p className="text-[13.5px] text-ink-2" data-testid="resumen-mes">
              {monthSummaryText(data.summary)}
            </p>
            <FilterPills value={filter} onChange={setFilter} />

            {phone ? (
              <DayList
                data={data}
                filter={filter}
                onDay={(d) => {
                  setDay(d)
                  setSheetOpen(true)
                }}
              />
            ) : (
              <MonthGrid data={data} filter={filter} day={day} onDay={setDay} />
            )}
            <Legend />
          </section>

          {!phone && (
            <section aria-label="Lo que pasó ese día" className={`${card} min-w-0`}>
              {day ? (
                <DayDetail detail={detail} error={detailError} filter={filter} onFilter={setFilter} onRetry={loadDay} />
              ) : (
                <p className="text-[14px] text-ink-2">Toca un día del calendario para ver qué pasó.</p>
              )}
            </section>
          )}
        </div>
      )}

      {phone && sheetOpen && day && (
        <Sheet title={dayTitle(day, data?.today)} subtitle={campaign?.name} onClose={() => setSheetOpen(false)} wide>
          <DayDetail detail={detail} error={detailError} filter={filter} onFilter={setFilter} onRetry={loadDay} hideTitle />
        </Sheet>
      )}
    </div>
  )
}

// Qué cuenta el calendario: botones que bajan de línea si no caben (no se cortan)
function FilterPills({ value, onChange }) {
  return (
    <div role="tablist" aria-label="Qué mostrar" className="flex flex-wrap gap-1.5">
      {FILTERS.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`min-h-9 px-3.5 rounded-full text-[13px] font-medium border ${
            value === id ? 'bg-ink text-surface border-ink' : 'bg-surface text-ink-2 border-hairline hover:text-ink'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function MonthGrid({ data, filter, day, onDay }) {
  const cells = monthCalendar(data, filter)
  return (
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
            className={`h-[78px] rounded-[10px] border px-1.5 py-1 flex flex-col text-left disabled:opacity-40 ${
              c.empty ? 'bg-surface border-hairline' : 'bg-field border-transparent'
            } ${c.rebuilt ? 'border-dashed border-ink-2/40' : ''} ${c.day === day ? 'ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''}`}
          >
            <span className="flex items-center justify-between w-full text-[11px] text-ink-2">
              {c.num}
              <span className="flex items-center gap-0.5">
                {c.marks.map((m) => (
                  <span key={m.kind} className={`w-2 h-2 rounded-full ${m.color} ring-1 ring-white`} aria-hidden="true" />
                ))}
              </span>
            </span>
            {c.added > 0 && <span className="text-[13.5px] font-bold leading-tight text-ok">{signed(c.added, '+')}</span>}
            {c.removed > 0 && <span className="text-[13.5px] font-bold leading-tight text-bad">{signed(c.removed, '−')}</span>}
            {c.rebuilt && (
              <span className="mt-auto text-[10px] text-ink-2" aria-hidden="true">
                reconst.
              </span>
            )}
          </button>
        ) : (
          <span key={`x${i}`} aria-hidden="true" />
        ),
      )}
    </div>
  )
}

function DayList({ data, filter, onDay }) {
  const days = monthDays(data, filter)
  if (days.length === 0)
    return (
      <div className="rounded-card-sm bg-field px-4 py-8 text-center">
        <p className="text-[15px] font-semibold text-ink">En {MONTH_NAMES[Number(data.month.slice(5, 7)) - 1]} no hubo movimientos</p>
        <p className="text-[13px] text-ink-2 mt-1">Usa las flechas para ver otro mes.</p>
      </div>
    )
  return (
    <ul className="divide-y divide-hairline">
      {days.map((c) => (
        <li key={c.day}>
          <button
            type="button"
            onClick={() => onDay(c.day)}
            aria-label={c.label}
            className="w-full min-h-14 py-2.5 flex items-center gap-3 text-left"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold text-ink">{dayTitle(c.day, data.today)}</span>
              <span className="block text-[13px] text-ink-2 truncate">
                {[...c.marks.map((m) => m.text), c.rebuilt ? 'reconstruido' : null].filter(Boolean).join(' · ') || 'Uno por uno'}
              </span>
            </span>
            <span className="text-right shrink-0">
              {c.added > 0 && <span className="block text-[15px] font-bold text-ok">{signed(c.added, '+')}</span>}
              {c.removed > 0 && <span className="block text-[15px] font-bold text-bad">{signed(c.removed, '−')}</span>}
            </span>
            <span className="text-ink-2" aria-hidden="true">
              ›
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-ink-2">
      <span>
        <b className="text-ok">+</b> entraron · <b className="text-bad">−</b> salieron (afiliados, líderes y coordinadores)
      </span>
      {MARKS.map(([kind, color, one]) => (
        <span key={kind} className="inline-flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${color}`} />
          {one.charAt(0).toUpperCase() + one.slice(1)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="w-3.5 h-3.5 rounded border border-dashed border-ink-2/60" />
        Reconstruido con la fecha de registro
      </span>
    </div>
  )
}

// Qué ver de un día, con cuántos hay de cada cosa (punto 83, n.º 5): los mismos de arriba del calendario, aquí
// junto a la lista. Solo los que tienen algo, más «Todo» y el escogido.
function DayFilter({ counts, value, onChange }) {
  return (
    <div role="group" aria-label="Qué ver de este día" className="flex flex-wrap gap-1.5">
      {FILTERS.filter(([id]) => id === 'all' || id === value || counts[id] > 0).map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-9 px-3 rounded-full text-[13px] font-medium border ${
            value === id ? 'bg-ink text-surface border-ink' : 'bg-surface text-ink-2 border-hairline hover:text-ink'
          }`}
        >
          {text} · {counts[id].toLocaleString('es-CO')}
        </button>
      ))}
    </div>
  )
}

function DayDetail({ detail, error, filter, onFilter, onRetry, hideTitle = false }) {
  if (error)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-[14px] text-bad">
          {error}
        </p>
        <button type="button" onClick={onRetry} className={secondary}>
          Volver a intentar
        </button>
      </div>
    )
  if (!detail) return <p className="text-[14px] text-ink-2">Cargando…</p>

  const shows = SHOWS[filter]
  const movements = detail.movements.filter((m) => !shows || shows.includes(m.kind))
  const oneByOne = filter === 'all' || filter === 'digitacion'
  const activity = oneByOne ? detail.activity : []
  const rebuilt = oneByOne ? detail.reconstructed : []
  const nothing = movements.length === 0 && activity.length === 0 && rebuilt.length === 0
  const counts = dayCounts(detail)

  return (
    <div className="space-y-4" data-testid="detalle-dia">
      {!hideTitle && <h3 className="text-[17px] font-semibold text-ink">{dayTitle(detail.day, detail.today)}</h3>}
      {detail.totals && (
        <p className="text-[14px] text-ink">
          <span className="text-ink-2">{detail.day === detail.today ? 'Ahora: ' : 'Al cierre: '}</span>
          {closingText(detail.totals, detail.previousTotals)}
          {detail.totals.reconstructed && <span className="ml-1.5 text-[12px] text-ink-2">(reconstruido)</span>}
        </p>
      )}
      {counts.all > 0 && <DayFilter counts={counts} value={filter} onChange={onFilter} />}

      {/* En el computador, la lista del día baja sola sin mover la página (en el celular ya va en su ventana) */}
      <div
        className={hideTitle ? 'space-y-4' : 'space-y-4 max-h-[60vh] overflow-y-auto pr-1 -mr-1'}
        tabIndex={hideTitle ? undefined : 0}
        aria-label={hideTitle ? undefined : 'Lo de este día'}
      >
        {nothing && (
          <p className="rounded-card-sm bg-field px-4 py-6 text-center text-[14px] text-ink-2">
            {filter === 'all'
              ? detail.day === detail.today
                ? 'Hoy todavía no hay movimientos.'
                : 'Este día no hubo movimientos.'
              : 'Este día no hubo de lo que escogiste arriba.'}
          </p>
        )}

        {movements.length > 0 && (
          <div>
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 mb-2">Lo que se hizo de una vez</h4>
            <ul className="space-y-2">
              {movements.map((m) => (
                <li key={m.id} className="rounded-card-sm border border-hairline p-3">
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-2">
                        <span>{timeText(m.at)}</span>
                        <span className={`rounded-badge px-2 py-0.5 font-medium ${KIND_TONE[m.kind] ?? 'bg-field text-ink'}`}>
                          {KIND_TEXT[m.kind] ?? m.kind}
                        </span>
                      </p>
                      <p className="text-[15px] font-semibold text-ink mt-1">{m.title}</p>
                      <p className="text-[13px] text-ink-2 break-words">
                        {[whoText(m), m.fileName ? `«${m.fileName}»` : null].filter(Boolean).join(' · ')}
                      </p>
                      <p className="text-[14px] text-ink mt-1">{m.summary}</p>
                      {m.detail && <p className="text-[13px] text-ink-2">{m.detail}</p>}
                    </div>
                    <Numbers added={m.added} removed={m.removed} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {activity.length > 0 && (
          <div>
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 mb-2">Uno por uno, durante el día</h4>
            <ul className="divide-y divide-hairline">
              {activity.map((l) => (
                <li key={`${l.how}-${l.actorName}`} className="py-2 flex items-start gap-2">
                  <p className="flex-1 min-w-0 text-[14px] text-ink">{activityText(l)}</p>
                  <Numbers added={l.added} removed={l.removed} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {rebuilt.length > 0 && (
          <div>
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 mb-1">Reconstruido</h4>
            <p className="text-[12.5px] text-ink-2 mb-2">
              Lo que hoy tiene fecha de registro de este día (no incluye lo que se borró después).
            </p>
            <ul className="divide-y divide-hairline">
              {rebuilt.map((l) => (
                <li key={`r-${l.actorName}`} className="py-2 flex items-start gap-2">
                  <p className="flex-1 min-w-0 text-[14px] text-ink">{activityText(l)}</p>
                  <Numbers added={l.added} removed={l.removed} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

function Numbers({ added, removed }) {
  if (!added && !removed) return null
  return (
    <span className="shrink-0 text-right leading-tight">
      {added > 0 && <span className="block text-[15px] font-bold text-ok">{signed(added, '+')}</span>}
      {removed > 0 && <span className="block text-[15px] font-bold text-bad">{signed(removed, '−')}</span>}
    </span>
  )
}

// «⬇ Excel»: el mes que se ve, todo, o entre dos fechas
function DownloadButton({ month, disabled, busy, onDownload }) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState('month')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [error, setError] = useState('')
  const monthName = month ? `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}` : ''

  async function go() {
    setError('')
    if (choice === 'range' && !from && !to) {
      setError('Escoge al menos una de las dos fechas')
      return
    }
    if (await onDownload(exportRange(choice, month, from, to))) setOpen(false)
    else setError('No se pudo bajar el Excel. Revisa la conexión y vuelve a intentar.')
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={disabled} className={secondary}>
        ⬇ Excel
      </button>
      {open && (
        <Sheet title="Bajar los movimientos en Excel" subtitle="Por día, cada movimiento y lo uno por uno" onClose={() => setOpen(false)}>
          <fieldset className="space-y-2">
            <legend className="sr-only">Qué días</legend>
            {[
              ['month', `Este mes (${monthName})`],
              ['all', 'Todo, desde el inicio'],
              ['range', 'Entre dos fechas'],
            ].map(([id, label]) => (
              <label key={id} className="flex items-center gap-3 min-h-11 rounded-card-sm border border-hairline px-3 text-[15px] text-ink">
                <input type="radio" name="movements-range" checked={choice === id} onChange={() => setChoice(id)} />
                {label}
              </label>
            ))}
          </fieldset>
          {choice === 'range' && (
            <div className="grid grid-cols-2 gap-3 mt-3">
              <label className="text-[13px] text-ink-2">
                Desde
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="mt-1 w-full min-h-11 rounded-card-sm border border-hairline px-2 text-ink"
                />
              </label>
              <label className="text-[13px] text-ink-2">
                Hasta
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="mt-1 w-full min-h-11 rounded-card-sm border border-hairline px-2 text-ink"
                />
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-[14px] text-bad mt-3">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 mt-4">
            <button type="button" onClick={() => setOpen(false)} className={secondary}>
              Cancelar
            </button>
            <button type="button" onClick={go} disabled={busy} className={primary}>
              {busy ? 'Bajando…' : 'Bajar el Excel'}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}

export default PlatformMovements
