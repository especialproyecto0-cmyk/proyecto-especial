import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import ActivityHistory from './ActivityHistory.jsx'
import ActivityDownload from './ActivityDownload.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { ActivityCalendar, ActivityTotals, DayBlocks, PagedList, PlazoChips, StatGrid } from './ActivityParts.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { DRAFT_STATES } from '../utils/coordinatorDigit.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { timeText } from '../utils/accessDeadline.js'
import { helperShortName } from '../utils/coordinatorHelpers.js'
import {
  dayDetail,
  defaultDay,
  loginText,
  maxOf,
  monthList,
  monthOf,
  monthRows,
  MONTH_NAMES,
  periodList,
  statTiles,
  verifierText,
  weekRows,
} from '../utils/coordinatorActivity.js'

// El calendario de actividad de un coordinador (Cargas › Digitadores ›
// Coordinadores › 📅, o tocando su nombre): sus plazos para digitar, cuánto
// digitó cada día, lo que hizo con lo suyo el verificador (aprobó, dejó por
// fuera, devolvió) y lo que integró el admin. Un contador por día: de lo que
// revisaron e integraron se ve cuántos; la lista, solo de lo que digitó ese
// día. Las piezas: ActivityParts.jsx. Ver utils/coordinatorActivity.js y
// backend coordinator-activity.ts.

function CoordinatorActivity({ cedula, name, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [periodId, setPeriodId] = useState(null)
  const [month, setMonth] = useState(null)
  const [day, setDay] = useState(null)
  const [view, setView] = useState('coordinator')
  const [tab, setTab] = useState('calendar') // 'calendar' | 'history' (ver ActivityHistory)
  const [downloading, setDownloading] = useState(false)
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

  const plazos = periods.length - 1
  const period = periods.find((p) => p.id === periodId) ?? periods[0]
  const byMonth = period?.id === 'all'

  return (
    <Sheet title={`Actividad de ${titleCaseName(name)}`} subtitle={data ? subtitleOf(data) : undefined} onClose={onClose} xwide>
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {error && <p className="text-[14px] text-bad">{error}</p>}
      {data && period && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 -mt-1">
            <Segmented
              label="Qué ver"
              value={tab}
              onChange={setTab}
              options={[
                ['calendar', 'Calendario'],
                ['history', 'Historial'],
              ]}
            />
            {person && (
              <button type="button" onClick={() => person.openPerson(cedula)} className="min-h-11 text-[14px] font-semibold text-accent hover:underline">
                Ver datos personales
              </button>
            )}
            <button
              type="button"
              onClick={() => setDownloading(true)}
              className="ml-auto min-h-11 px-4 rounded-full border border-accent/40 bg-surface text-[14px] font-semibold text-accent hover:bg-accent/5"
            >
              ⬇ Descargar
            </button>
          </div>

          {tab === 'history' && <ActivityHistory base={`/coordinator-access/${encodeURIComponent(cedula)}/activity`} mode="coordinator" />}

          {tab === 'calendar' && (
            <>

          <PlazoChips
            title={
              plazos === 0
                ? 'Todavía no le has dado plazo para digitar.'
                : `Le diste ${plazos === 1 ? '1 plazo' : `${plazos} plazos`} para digitar:`
            }
            periods={periods}
            current={period.id}
            onPick={(p) => {
              setPeriodId(p.id)
              openMonth(p.month)
            }}
          />

          <StatGrid
            tiles={statTiles(period)}
            line={`${loginText(period)}${period.id !== 'all' ? ' · cuenta también lo que se revisó e integró después de cerrado el plazo' : ''}`}
          />

          <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4 items-start">
            <ActivityCalendar
              data={data}
              months={months}
              month={month}
              day={day}
              view={view}
              max={max}
              views={[
                ['coordinator', `Lo que digitó ${first}`],
                ['verifier', 'Lo que revisaron'],
              ]}
              legend={{
                empty: view === 'coordinator' ? 'No digitó' : 'No revisaron nada',
                more: view === 'coordinator' ? 'Más oscuro, digitó más' : 'Más oscuro, revisaron más',
                noPlazo: 'Sin plazo (igual se ve lo que revisaron e integraron)',
              }}
              emptyText={(monthName) => `En ${monthName} ${first} no tenía plazo, y nadie hizo nada con lo suyo.`}
              onMonth={openMonth}
              onDay={setDay}
              onView={setView}
            />
            <div className="space-y-4 min-w-0">
              <DayDetail key={day} data={data} day={day} cedula={cedula} first={first} />
              <ActivityTotals
                title={byMonth ? 'Mes a mes' : `Semana a semana · ${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}`}
                first={byMonth ? 'Mes' : 'Semana'}
                columns={[
                  ['typed', 'Digitó'],
                  ['approved', 'Aprob.'],
                  ['returned', 'Devuel.'],
                  ['integrated', 'A la base'],
                ]}
                rows={byMonth ? monthRows(months, data, month) : weekRows(month, data, monthOf(day) === month ? day : '')}
              />
            </div>
          </div>

          {sinceNote(data) && <p className="text-[12px] text-ink-2">{sinceNote(data)}</p>}
            </>
          )}
        </div>
      )}
      {downloading && data && (
        <ActivityDownload
          base={`/coordinator-access/${encodeURIComponent(cedula)}/activity`}
          mode="coordinator"
          name={titleCaseName(name)}
          subtitle={subtitleOf(data)}
          data={data}
          onClose={() => setDownloading(false)}
        />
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
  return `El calendario anota todo desde el ${d} de ${MONTH_NAMES[m - 1]} de ${y}. Lo de antes se armó con lo que ya estaba guardado: de esos días no se sabe cuáles entró a la app sin digitar.`
}

function DayDetail({ data, day, cedula, first }) {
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
    <DayBlocks
      detail={dayDetail(day, data)}
      footer={`De lo que revisaron e integraron se ve cuántos; la lista, solo de lo que digitó ${first} ese día.`}
      listOpen={!!list}
      onToggleList={() => (list ? setList(null) : loadTyped(0))}
      renderList={() => (
        <PagedList
          list={list}
          onMore={() => loadTyped(list.items.length)}
          renderItem={(d) => {
            const state = DRAFT_STATES[d.state] ?? DRAFT_STATES.reviewed
            return (
              <li key={d.id} className="py-2 flex items-center gap-2">
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] text-ink break-words">{titleCaseName(d.name)}</span>
                  <span className="block text-[12px] text-ink-2">
                    CC {d.cedula} · líder {titleCaseName(d.leaderName)} · {timeText(new Date(d.at))}
                    {d.typedBy && ` · digitó ${helperShortName(d.typedBy)}`}
                  </span>
                </span>
                <span className={`shrink-0 text-[11.5px] font-semibold rounded-full px-2 py-0.5 ${state.className}`}>{state.label}</span>
              </li>
            )
          }}
        />
      )}
    />
  )
}

export default CoordinatorActivity
