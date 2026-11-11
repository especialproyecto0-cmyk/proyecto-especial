import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import ActivityHistory from './ActivityHistory.jsx'
import ActivityDownload from './ActivityDownload.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { ActivityCalendar, ActivityTotals, DayBlocks, PagedList, PlazoChips, StatGrid } from './ActivityParts.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { timeText } from '../utils/accessDeadline.js'
import { defaultDay, maxOf, monthList, monthOf, monthRows, MONTH_NAMES, periodList, weekRows } from '../utils/coordinatorActivity.js'
import {
  digitizerDayDetail,
  digitizerKind,
  digitizerLine,
  digitizerTiles,
  KIND_LABELS,
  scopeLine,
  TYPED_STATES,
  usesSheets,
  VERIFIED_STATES,
} from '../utils/digitizerActivity.js'

// El calendario de actividad de un digitador (Cargas › Digitadores › Equipo ›
// 📅, o tocando su nombre): los plazos de su cuenta, lo que digitó cada día
// (con lo que quedó en la base y los cruces), lo que verificó de sus
// coordinadores, los días que lo frenó el límite de velocidad y lo que el
// admin integró de sus planillas. Quien solo verifica ve solo lo suyo. Las
// piezas: ActivityParts.jsx. Ver utils/digitizerActivity.js y backend
// digitizer-activity.ts.

function DigitizerActivity({ cedula, name, onClose }) {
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
      .get(`/digitizers/${encodeURIComponent(cedula)}/activity`)
      .then((res) => {
        const d = res.data
        const periods = periodList(d)
        // Abre en el plazo más reciente (o en toda la campaña, si nunca tuvo)
        const start = periods.length > 1 ? periods[periods.length - 1] : periods[0]
        setData(d)
        setView(digitizerKind(d).types ? 'coordinator' : 'verifier')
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
  const kind = useMemo(() => (data ? digitizerKind(data) : { types: true, verifies: false }), [data])
  const first = titleCaseName(String(name ?? '').split(' ')[0] ?? '')

  function openMonth(m) {
    setMonth(m)
    setDay(defaultDay(m, data))
  }

  const plazos = periods.length - 1
  const period = periods.find((p) => p.id === periodId) ?? periods[0]
  const byMonth = period?.id === 'all'
  const latest = period && (period.id === 'all' || period.id === periods[periods.length - 1].id)
  const typing = view === 'coordinator'

  return (
    <Sheet title={`Actividad de ${titleCaseName(name)}`} subtitle={data ? scopeLine(data.digitizer) : undefined} onClose={onClose} xwide>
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

          {tab === 'history' && <ActivityHistory base={`/digitizers/${encodeURIComponent(cedula)}/activity`} mode="digitizer" />}

          {tab === 'calendar' && (
            <>

          <PlazoChips
            title={
              plazos === 0
                ? 'Todavía no tiene plazo para entrar.'
                : `Le diste ${plazos === 1 ? '1 plazo' : `${plazos} plazos`} para entrar:`
            }
            periods={periods}
            current={period.id}
            onPick={(p) => {
              setPeriodId(p.id)
              openMonth(p.month)
            }}
          />

          <StatGrid tiles={digitizerTiles(period, kind)} line={digitizerLine(period, kind, latest ? data.digitizer.waiting : 0)} />

          <div className="grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4 items-start">
            <ActivityCalendar
              data={data}
              months={months}
              month={month}
              day={day}
              view={view}
              max={max}
              verifies={kind.verifies}
              views={
                kind.types && kind.verifies
                  ? [
                      ['coordinator', `Lo que digitó ${first}`],
                      ['verifier', 'Lo que verificó'],
                    ]
                  : null
              }
              legend={{
                empty: typing ? 'No digitó' : 'No verificó',
                more: typing ? 'Más oscuro, digitó más' : 'Más oscuro, verificó más',
                returned: 'Devolvió registros',
                alerts: kind.types,
                noPlazo: 'Sin plazo para entrar',
              }}
              emptyText={(monthName) => `En ${monthName} ${first} no tenía plazo para entrar ni hizo nada.`}
              onMonth={openMonth}
              onDay={setDay}
              onView={setView}
            />
            <div className="space-y-4 min-w-0">
              <DayDetail key={day} data={data} day={day} cedula={cedula} kind={kind} />
              <ActivityTotals
                title={byMonth ? 'Mes a mes' : `Semana a semana · ${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}`}
                first={byMonth ? 'Mes' : 'Semana'}
                columns={
                  kind.types
                    ? [
                        ['typed', 'Digitó'],
                        ['inBase', 'En la base'],
                        ['verified', 'Verificó'],
                        ['returned', 'Devolvió'],
                      ]
                    : [
                        ['verified', 'Verificó'],
                        ['approved', 'Aprob.'],
                        ['notIn', 'No entran'],
                        ['returned', 'Devuel.'],
                      ]
                }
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
          base={`/digitizers/${encodeURIComponent(cedula)}/activity`}
          mode="digitizer"
          name={titleCaseName(name)}
          subtitle={scopeLine(data.digitizer)}
          data={data}
          onClose={() => setDownloading(false)}
        />
      )}
    </Sheet>
  )
}

// Desde cuándo se anotan los días que entra (antes solo se sabe por lo que hizo)
function sinceNote(data) {
  if (!data.since) return ''
  const since = new Date(new Date(data.since).getTime() - 5 * 3600000).toISOString().slice(0, 10)
  if (!data.days.some((d) => d.day < since)) return ''
  const [y, m, d] = since.split('-').map(Number)
  return `Los días que entró a la app se anotan desde el ${d} de ${MONTH_NAMES[m - 1]} de ${y}; antes, solo se sabe por lo que hizo. Lo que digitó y verificó sí está completo.`
}

function DayDetail({ data, day, cedula, kind }) {
  // La lista abierta («Ver los N»): 'typed' (lo que digitó) o 'campaign:3' (lo que verificó de otra campaña)
  const [open, setOpen] = useState(null)
  const [list, setList] = useState(null) // { items, total, loading, error }

  async function load(which, offset = 0) {
    setList((l) => ({ items: offset ? (l?.items ?? []) : [], total: offset ? (l?.total ?? 0) : 0, loading: true, error: '' }))
    try {
      const base = `/digitizers/${encodeURIComponent(cedula)}/activity`
      const res =
        which === 'typed'
          ? await api.get(`${base}/typed`, { params: { day, offset } })
          : await api.get(`${base}/verified`, { params: { day, source: which.replace('campaign:', ''), offset } })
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

  function toggle(which = 'typed') {
    if (open === which) {
      setOpen(null)
      setList(null)
      return
    }
    setOpen(which)
    load(which, 0)
  }

  const sheets = usesSheets(data)
  return (
    <DayBlocks
      detail={digitizerDayDetail(day, data, kind, sheets)}
      footer={
        kind.types
          ? `${sheets ? 'Los afiliados van en planillas que integra el admin; los líderes y coordinadores entran directo. ' : ''}De lo que verificó de sus coordinadores se ve cuántos; la lista, de lo que digitó y de lo que verificó de otra campaña.`
          : 'Lo que aprueba sigue en la planilla del coordinador hasta que el admin la integra: eso se ve en el calendario de cada coordinador. De otra campaña, la lista muestra cómo quedó cada persona.'
      }
      listOpen={open ?? false}
      onToggleList={toggle}
      renderList={(which) => (
        <PagedList
          list={list}
          onMore={() => load(which, list.items.length)}
          renderItem={(d) => {
            if (which !== 'typed') {
              const state = VERIFIED_STATES[d.status] ?? VERIFIED_STATES.ok
              return (
                <li key={`v-${d.cedula}`} className="py-2 flex items-center gap-2">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13.5px] text-ink break-words">{titleCaseName(d.name)}</span>
                    <span className="block text-[12px] text-ink-2">
                      CC {d.cedula} · {timeText(new Date(d.at))}
                    </span>
                  </span>
                  <span className={`shrink-0 text-[11.5px] font-semibold rounded-full px-2 py-0.5 ${state.className}`}>{state.label}</span>
                </li>
              )
            }
            const state = TYPED_STATES[d.state] ?? TYPED_STATES['in-base']
            return (
              <li key={`${d.kind}-${d.cedula}`} className="py-2 flex items-center gap-2">
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] text-ink break-words">{titleCaseName(d.name)}</span>
                  <span className="block text-[12px] text-ink-2">
                    {KIND_LABELS[d.kind] ?? d.kind} · CC {d.cedula} · {timeText(new Date(d.at))}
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

export default DigitizerActivity
