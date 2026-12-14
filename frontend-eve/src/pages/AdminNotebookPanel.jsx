import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import useUrlTab from '../hooks/useUrlTab.js'
import useConfirm from '../hooks/useConfirm.jsx'
import usePagedList from '../hooks/usePagedList.js'
import useQueryFilters from '../hooks/useQueryFilters.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { ActiveFilters, Chips, FiltersButton, FiltersSheet } from './NotebookFilters.jsx'
import { MeetingFilterFields, MeetingWhenChips, MeetingsSummary, NoteFilterFields, NoteStateChips } from './NotebookListFilters.jsx'
import {
  MEETING_KEYS,
  NOTE_KEYS,
  clearMeetings,
  clearNotes,
  meetingActive,
  meetingParams,
  noteActive,
  noteParams,
} from '../utils/notebookFilters.js'
import { ROLE_LABEL, attendanceView, meetingBadge, meetingWhen, remindStatus, rolesLine, shortDate, timeLabel } from '../utils/notebook.js'
import { downloadMeetingExcel, downloadMeetingPdf } from '../utils/meetingExport.js'
import { OPEN_TEXT, askToOpenNotes, closeNotes } from '../utils/visorNotes.js'
import { titleCaseName } from '../utils/homeSummary.js'

// «Libreta del Visor» para el Admin (ver ADR 0007): las reuniones del Visor
// solo para mirar (marcar, agregar y borrar lo hace el Visor en su libreta) y
// de sus notas solo cuántas hay. Para leerlas, el código de seguridad de la
// campaña: quedan abiertas en esta sesión, solo para leer, hasta «Cerrar las
// notas» o cerrar sesión. Las dos listas con los filtros de «Mi libreta».
// ?visor= escoge el Visor (si hay varios); ?ver= la pestaña; ?reunion= la lista.

const PICK = '/notebook-admin/pick'

const TAB_SLUGS = { meetings: 'reuniones', notes: 'notas' }
const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const plural = (count, one, many) => `${n(count)} ${count === 1 ? one : many}`

export default function AdminNotebookPanel() {
  const route = useHashRoute()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, selectTab] = useUrlTab('ver', TAB_SLUGS, 'meetings')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    api
      .get('/notebook-admin/visors')
      .then((res) => {
        setData(res.data)
        setError('')
      })
      .catch(() =>
        setError(
          navigator.onLine === false ? 'Sin señal: la libreta del Visor se ve con conexión.' : 'No se pudo cargar. Intenta de nuevo.',
        ),
      )
  }, [version])

  const visors = data?.visors ?? []
  const visor = visors.find((v) => String(v.id) === route.query.visor) ?? visors[0] ?? null
  const reunion = Number(route.query.reunion)
  const setQuery = (query) => navigate({ path: route.path, query: { ...route.query, ...query } })

  if (error)
    return (
      <div className="bg-surface rounded-card shadow-card-sm px-5 py-4 space-y-3">
        <p className="text-[15px] text-ink">{error}</p>
        <button
          type="button"
          onClick={() => setVersion((v) => v + 1)}
          className="min-h-10 px-4 rounded-full border border-accent text-accent text-[14px] font-semibold"
        >
          Volver a intentar
        </button>
      </div>
    )
  if (!data) return <p className="text-[15px] text-ink-2">Cargando…</p>

  if (visor && reunion > 0)
    return <AdminMeetingView key={reunion} visorId={visor.id} id={reunion} onBack={() => setQuery({ reunion: null })} />

  return (
    <div className="min-w-0 space-y-5 pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex-1 min-w-[220px]">
          <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Libreta del Visor</h2>
          <p className="text-[15px] text-ink-2 mt-1">Sus reuniones con quién llegó. Solo para mirar: desde aquí no se cambia nada.</p>
        </div>
        {visors.length > 1 && (
          <label className="flex items-center gap-2 text-[14px] text-ink">
            De:
            <select
              value={visor?.id ?? ''}
              onChange={(e) => setQuery({ visor: e.target.value, reunion: null })}
              className="h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-semibold text-ink"
            >
              {visors.map((v) => (
                <option key={v.id} value={v.id}>
                  {titleCaseName(v.name) || v.username}
                  {v.suspended ? ' (suspendido)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {!visor ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          Esta campaña todavía no tiene Visor. El Visor es el usuario que solo consulta (el candidato o su asistente) y se crea en
          Credenciales.
        </p>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Libreta del Visor"
            className="grid grid-cols-2 sm:inline-grid sm:grid-cols-2 gap-1 p-1 bg-field rounded-card-sm sm:min-w-[340px]"
          >
            {[
              ['meetings', `Reuniones · ${n(visor.meetings)}`],
              ['notes', `🔒 Notas · ${n(visor.notes)}`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => selectTab(key)}
                className={`min-h-9 px-4 rounded-[9px] text-[14px] ${tab === key ? 'bg-surface shadow-card-sm font-semibold text-ink' : 'text-ink-2'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'meetings' ? (
            <AdminMeetings key={visor.id} visorId={visor.id} onOpen={(id) => setQuery({ reunion: String(id) })} />
          ) : (
            <AdminNotes key={visor.id} visor={visor} />
          )}
        </>
      )}
    </div>
  )
}

// ---- Reuniones ----

function AdminMeetings({ visorId, onOpen }) {
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(MEETING_KEYS)
  const [filtering, setFiltering] = useState(false)
  const [state, more] = usePagedList(`/notebook-admin/${visorId}/meetings`, meetingParams(f, search), 0)
  const [selected, setSelected] = useState(null)
  const current = selected ?? state.rows[0]?.id ?? null
  const active = meetingActive(f, setF)
  const clearAll = () => clearMeetings(setF)
  const filtered = active.length > 0 || !!f.cuando || !!search.trim()

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar por reunión, lugar o persona" />
      <MeetingWhenChips f={f} setF={setF} counts={state.data?.counts} />
      <div className="flex items-center gap-2 flex-wrap">
        <FiltersButton count={active.length} onClick={() => setFiltering(true)} />
        <MeetingsSummary f={f} summary={state.data?.summary} />
      </div>
      <div className="hidden lg:grid lg:grid-cols-2 xl:grid-cols-5 gap-4 bg-surface rounded-card shadow-card-sm p-4">
        <MeetingFilterFields f={f} setF={setF} places={state.data?.places} pickPath={PICK} />
      </div>
      <ActiveFilters items={active} onClear={clearAll} />
      {filtering && (
        <FiltersSheet
          title="Filtrar reuniones"
          total={state.total}
          noun={['reunión', 'reuniones']}
          onClear={clearAll}
          onClose={() => setFiltering(false)}
        >
          <MeetingFilterFields f={f} setF={setF} places={state.data?.places} pickPath={PICK} />
        </FiltersSheet>
      )}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {filtered
            ? 'Ninguna reunión con esos filtros.'
            : 'El Visor todavía no tiene reuniones. Las crea en «Mi libreta» y pasa lista desde el celular.'}
        </p>
      )}
      {state.rows.length > 0 && (
        <div className="lg:flex lg:items-start lg:gap-4">
          <div className="flex-1 min-w-0">
            <ul className="lg:hidden space-y-2">
              {state.rows.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(m.id)}
                    className="w-full text-left bg-surface rounded-card-sm border border-hairline px-4 py-3"
                  >
                    <span className="block text-[15px] font-semibold text-ink">
                      {m.name} <Badge meeting={m} />
                    </span>
                    <span className="block text-[13px] text-ink-2">{[m.place, meetingWhen(m.startsAt)].filter(Boolean).join(' · ')}</span>
                    <span className="block text-[13px] text-ink mt-1">
                      {m.here} de {m.total} llegaron{m.guests ? ` · ${m.guests} de fuera de la campaña` : ''}
                      {m.photos ? ` · ${plural(m.photos, 'foto', 'fotos')}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="hidden lg:block bg-surface rounded-card shadow-card-sm overflow-hidden">
              <table className="w-full text-[14px]">
                <thead>
                  <tr className="text-left text-[12px] text-ink-2 border-b border-hairline">
                    <th className="px-4 py-3 font-semibold">Fecha</th>
                    <th className="px-2 py-3 font-semibold">Reunión</th>
                    <th className="px-2 py-3 font-semibold">Lugar</th>
                    <th className="px-2 py-3 font-semibold">Llegaron</th>
                    <th className="px-2 py-3 font-semibold text-right">Fotos</th>
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((m) => {
                    const pct = m.total ? Math.round((m.here / m.total) * 100) : 0
                    const on = m.id === current
                    return (
                      <tr
                        key={m.id}
                        onClick={() => setSelected(m.id)}
                        className={`cursor-pointer border-b border-hairline/60 ${on ? 'bg-accent/5 shadow-[inset_3px_0_0_var(--color-accent)]' : 'hover:bg-field'}`}
                      >
                        <td className="px-4 py-3 whitespace-nowrap text-ink">{meetingWhen(m.startsAt)}</td>
                        <td className="px-2 py-3 font-semibold text-ink">
                          <button type="button" onClick={() => setSelected(m.id)} className="text-left" aria-pressed={on}>
                            {m.name}
                          </button>
                          <Badge meeting={m} />
                          {/* La creó un Auxiliar del Visor (punto 60) */}
                          {m.by && <span className="block text-[12px] font-normal text-ink-2">Creada por {titleCaseName(m.by)} (auxiliar)</span>}
                        </td>
                        <td className="px-2 py-3 text-ink-2">{m.place}</td>
                        <td className="px-2 py-3 whitespace-nowrap">
                          {m.here} de {m.total}
                          <span aria-hidden="true" className="block w-24 h-1.5 mt-1 rounded-full bg-hairline overflow-hidden">
                            <span className="block h-full bg-ok" style={{ width: `${pct}%` }} />
                          </span>
                        </td>
                        <td className="px-2 py-3 text-right text-ink-2">{m.photos}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <MoreButton state={state} more={more} />
          </div>
          {current && <AdminMeetingSummary key={current} visorId={visorId} id={current} onOpen={onOpen} />}
        </div>
      )}
    </div>
  )
}

// En el computador, al lado de la tabla: la reunión escogida, con sus números, Excel y PDF
function AdminMeetingSummary({ visorId, id, onOpen }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/notebook-admin/${visorId}/meetings/${id}`)
      .then((res) => setDetail(res.data))
      .catch(() => setError('No se pudo cargar la reunión.'))
  }, [visorId, id])

  const view = detail ? attendanceView(detail.attendees) : null

  return (
    <aside
      aria-label="La reunión escogida"
      className="hidden lg:block w-[380px] shrink-0 bg-surface rounded-card shadow-card-sm p-5 space-y-4"
    >
      {error && <p className="text-[14px] text-bad">{error}</p>}
      {!detail && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {detail && (
        <>
          <div>
            <h3 className="text-[18px] font-bold tracking-title text-ink">{detail.meeting.name}</h3>
            <p className="text-[13px] text-ink-2 mt-0.5">
              {[detail.meeting.place, meetingWhen(detail.meeting.startsAt)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <MeetingNumbers detail={detail} view={view} />
          <ExportButtons detail={detail} />
          <button
            type="button"
            onClick={() => onOpen(id)}
            className="w-full min-h-11 rounded-full bg-accent/10 text-accent text-[14px] font-semibold hover:bg-accent/15"
          >
            Ver la lista (solo mirar)
          </button>
          <p className="text-[12px] text-ink-2">El Admin no marca, no agrega ni borra: eso solo lo hace el Visor en su libreta.</p>
        </>
      )}
    </aside>
  )
}

function MeetingNumbers({ detail, view }) {
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Stat value={view.here} label="llegaron" tone="ok" />
        <Stat value={view.missing} label="no llegaron" />
        <Stat value={detail.guests.length} label="no están en la campaña" tone="accent" />
      </div>
      {view.total > 0 && (
        <div className="border border-hairline rounded-card-sm overflow-hidden text-[13px]">
          <p className="px-3 py-2 bg-field font-semibold text-ink">{rolesLine(view.roles)}</p>
          {view.sections.length > 1 &&
            view.sections.map((s) => (
              <p key={s.key} className="flex px-3 py-2 border-t border-hairline">
                <span className="flex-1 text-ink">{s.title}</span>
                <span className="font-semibold text-ink">
                  {s.here} de {s.total}
                </span>
              </p>
            ))}
        </div>
      )}
    </>
  )
}

function ExportButtons({ detail }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => downloadMeetingExcel(detail)}
          className="min-h-10 rounded-card-sm border border-hairline text-[14px] font-semibold text-ink hover:bg-field"
        >
          ⬇ Bajar Excel
        </button>
        <button
          type="button"
          onClick={() => downloadMeetingPdf(detail)}
          className="min-h-10 rounded-card-sm border border-hairline text-[14px] font-semibold text-ink hover:bg-field"
        >
          ⬇ Bajar PDF
        </button>
      </div>
      <p className="mt-2 text-[12px] text-ink-2">Trae nombre, cédula, celular, rol, su coordinador, si llegó y a qué hora.</p>
    </div>
  )
}

// La lista de una reunión, solo para mirar (en el celular y con «Ver la lista»)
function AdminMeetingView({ visorId, id, onBack }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [group, setGroup] = useState('all')
  const [show, setShow] = useState('all')
  const [query, setQuery] = useState('')
  const ficha = usePersonDetail()

  useEffect(() => {
    api
      .get(`/notebook-admin/${visorId}/meetings/${id}`)
      .then((res) => setDetail(res.data))
      .catch((err) =>
        setError(err?.response?.status === 404 ? 'Esa reunión ya no está (el Visor la borró).' : 'No se pudo cargar la reunión.'),
      )
  }, [visorId, id])

  const all = detail ? attendanceView(detail.attendees) : null
  const view = detail ? attendanceView(detail.attendees, { group, tab: show, query }) : null

  return (
    <div className="max-w-3xl mx-auto min-w-0 space-y-4 pb-6 [overflow-wrap:anywhere]">
      <button
        type="button"
        onClick={onBack}
        className="min-h-11 -ml-1 px-1 inline-flex items-center gap-1 text-[15px] font-medium text-accent"
      >
        <span aria-hidden="true">‹</span> Libreta del Visor
      </button>
      {error && <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{error}</p>}
      {!detail && !error && <p className="text-[15px] text-ink-2">Cargando…</p>}
      {detail && (
        <>
          <div>
            <h2 className="font-display text-[26px] sm:text-[30px] leading-tight font-bold tracking-title text-ink">
              {detail.meeting.name}
            </h2>
            <p className="text-[14px] text-ink-2 mt-1">
              {[detail.meeting.place, meetingWhen(detail.meeting.startsAt)].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-2 inline-block rounded-full bg-field px-3 py-1 text-[12px] font-semibold text-ink-2">
              Solo para mirar: la lista la pasa el Visor
            </p>
          </div>
          <section className="bg-surface rounded-card shadow-card-sm p-4 space-y-4">
            <MeetingNumbers detail={detail} view={all} />
            <ExportButtons detail={detail} />
          </section>

          {all.total > 0 && (
            <section aria-label="La lista" className="space-y-3">
              {all.chips.length > 0 && (
                <Chips
                  label="Por coordinador"
                  scroll
                  value={group}
                  onChange={setGroup}
                  options={all.chips.map((c) => [c.key, c.label, null])}
                />
              )}
              <div className="flex gap-2 flex-wrap items-center">
                <Chips
                  label="Quiénes"
                  value={show}
                  onChange={setShow}
                  options={[
                    ['all', 'Todos', view.tabs.all],
                    ['here', 'Llegaron', view.tabs.here],
                    ['missing', 'No llegaron', view.tabs.missing],
                  ]}
                />
              </div>
              <SearchBox value={query} onChange={setQuery} placeholder="Buscar por nombre o cédula" />
              {view.sections.length === 0 && <p className="text-[14px] text-ink-2">Nadie con eso.</p>}
              {view.sections.map((s) => (
                <div key={s.key} className="bg-surface rounded-card shadow-card-sm overflow-hidden">
                  <p className="flex px-4 py-2.5 bg-field text-[13px] font-semibold text-ink">
                    <span className="flex-1">{s.title}</span>
                    <span>
                      {s.here} de {s.total}
                    </span>
                  </p>
                  <ul className="divide-y divide-hairline">
                    {s.rows.map((a) => (
                      <li key={a.cedula} className="flex items-center gap-3 px-4 py-2.5">
                        <span
                          aria-hidden="true"
                          className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[12px] font-bold ${a.arrivedAt ? 'bg-ok text-white' : 'border-2 border-hairline'}`}
                        >
                          {a.arrivedAt ? '✓' : ''}
                        </span>
                        <span className="flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => ficha?.openPerson(a.cedula)}
                            className="block text-left text-[15px] font-semibold text-ink hover:text-accent"
                          >
                            {titleCaseName(a.name)}
                          </button>
                          <span className="block text-[12px] text-ink-2">
                            {[ROLE_LABEL[a.role] ?? ROLE_LABEL.other, a.detail].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className={`shrink-0 text-[13px] ${a.arrivedAt ? 'text-ok font-semibold' : 'text-ink-2'}`}>
                          {a.arrivedAt ? `Llegó ${timeLabel(a.arrivedAt)}` : 'No llegó'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {detail.guests.length > 0 && (
            <section className="bg-surface rounded-card shadow-card-sm p-4">
              <h3 className="text-[15px] font-semibold text-ink">No están en la campaña · {detail.guests.length}</h3>
              <ul className="mt-2 space-y-1 text-[14px] text-ink">
                {detail.guests.map((g) => (
                  <li key={g.id}>{[g.name, g.phone, g.note].filter(Boolean).join(' · ')}</li>
                ))}
              </ul>
            </section>
          )}

          {detail.photos.length > 0 && (
            <section className="bg-surface rounded-card shadow-card-sm p-4">
              <h3 className="text-[15px] font-semibold text-ink">Fotos · {detail.photos.length}</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {detail.photos.map((p, i) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="w-24 h-20 rounded-card-sm overflow-hidden bg-field"
                    aria-label={`Ver la foto ${i + 1}`}
                  >
                    {p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  </a>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

// ---- Notas ----

function AdminNotes({ visor }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [confirm, confirmDialog] = useConfirm()
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  // Si están abiertas en esta sesión lo dice el servidor (status.open)
  useEffect(() => {
    api
      .get(`/notebook-admin/${visor.id}/notes/status`)
      .then((res) => {
        setStatus(res.data)
        setError('')
      })
      .catch(() => setError('No se pudo cargar. Intenta de nuevo.'))
  }, [visor.id, version])

  async function open() {
    if (await askToOpenNotes(confirm, { visorId: visor.id, visorName: visor.name || visor.username, total: status.total })) reload()
  }

  async function close() {
    await closeNotes(visor.id)
    reload()
  }

  if (error) return <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{error}</p>
  if (!status) return <p className="text-[15px] text-ink-2">Cargando…</p>

  if (status.open) return <OpenNotes visorId={visor.id} onClose={close} onClosed={reload} />

  return (
    <div className="space-y-4">
      <section aria-label="Notas del Visor" className="max-w-2xl bg-surface rounded-card shadow-card-sm p-5 space-y-4">
        <div className="flex items-center gap-4 flex-wrap">
          <span aria-hidden="true" className="w-12 h-12 shrink-0 rounded-card-sm bg-field flex items-center justify-center text-[22px]">
            🔒
          </span>
          <div className="flex-1 min-w-[180px]">
            <p className="text-[22px] font-bold tracking-title text-ink">{plural(status.total, 'nota', 'notas')}</p>
            <p className="text-[14px] text-ink-2">
              {[
                status.pending ? `${n(status.pending)} por recordar` : null,
                status.byAux ? `${n(status.byAux)} de sus auxiliares` : null,
                status.lastAt ? `la última, ${shortDate(status.lastAt)}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Todavía no ha anotado nada.'}
            </p>
          </div>
          {status.total > 0 && (
            <button
              type="button"
              onClick={open}
              className="min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
            >
              Ver las notas
            </button>
          )}
        </div>
        <p className="text-[14px] text-ink-2 leading-relaxed">
          Las notas son del Visor. Aquí solo sale cuántas hay. Para leerlas hace falta el código de seguridad de la campaña; quedan abiertas
          en este equipo, solo para leer, hasta que toques «Cerrar las notas» o cierres sesión.
        </p>
        <AccessLog log={status.log} title="Quién las ha abierto" empty="Nadie las ha abierto." />
      </section>
      {confirmDialog}
    </div>
  )
}

export function AccessLog({ log, title, empty }) {
  return (
    <div className="border-t border-hairline pt-3">
      <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{title}</h3>
      {log.length === 0 ? (
        <p className="mt-1 text-[14px] text-ink-2">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {log.map((a) => (
            <li key={a.id} className="flex gap-3 text-[14px]">
              <span className="flex-1 text-ink">{a.by}</span>
              <span className="text-ink-2">
                {shortDate(a.openedAt)} · {timeLabel(a.openedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Las notas abiertas: solo para leer, con los filtros de «Mi libreta» (en la dirección)
function OpenNotes({ visorId, onClose, onClosed }) {
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(NOTE_KEYS)
  const [filtering, setFiltering] = useState(false)
  const byPerson = f.vista === 'persona'
  const ficha = usePersonDetail()
  const [state, more] = usePagedList(`/notebook-admin/${visorId}/notes${byPerson ? '/by-person' : ''}`, noteParams(f, search), 0)
  const active = noteActive(f, setF)
  const clearAll = () => clearNotes(setF)
  const filtered = active.length > 0 || !!f.estado || !!search.trim()

  return (
    <div className="space-y-3">
      <div role="status" className="flex items-center gap-3 flex-wrap rounded-card-sm border border-warn/30 bg-warn/10 px-4 py-3">
        <p className="flex-1 min-w-[200px] text-[14px] text-ink">{OPEN_TEXT}</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-10 px-4 rounded-full bg-surface border border-hairline text-[14px] font-semibold text-ink"
        >
          Cerrar las notas
        </button>
      </div>
      {state.errorStatus === 403 ? (
        <div className="bg-surface rounded-card shadow-card-sm px-5 py-4 space-y-3">
          <p className="text-[15px] text-ink">Las notas se cerraron. Para leerlas otra vez pon el código de seguridad.</p>
          <button
            type="button"
            onClick={onClosed}
            className="min-h-10 px-4 rounded-full border border-accent text-accent text-[14px] font-semibold"
          >
            Entendido
          </button>
        </div>
      ) : (
        <>
          <SearchBox value={search} onChange={setSearch} placeholder="Buscar por nombre, cédula o lo que anotó" />
          <NoteStateChips f={f} setF={setF} counts={state.data?.counts} />
          <div className="flex items-center gap-2 flex-wrap">
            <FiltersButton count={active.length} onClick={() => setFiltering(true)} />
            <div role="group" aria-label="Cómo ver" className="ml-auto inline-flex p-1 bg-field rounded-full">
              {[
                ['', 'Lista'],
                ['persona', 'Por persona'],
              ].map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={f.vista === v}
                  onClick={() => setF({ vista: v })}
                  className={`min-h-8 px-3.5 rounded-full text-[13px] ${f.vista === v ? 'bg-surface shadow-card-sm font-semibold text-ink' : 'text-ink-2'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="hidden lg:grid lg:grid-cols-2 xl:grid-cols-4 gap-4 bg-surface rounded-card shadow-card-sm p-4">
            <NoteFilterFields f={f} setF={setF} roles={state.data?.roles} pickPath={PICK} mine={false} />
          </div>
          <ActiveFilters items={active} onClear={clearAll} />
          {filtering && (
            <FiltersSheet
              title="Filtrar notas"
              total={state.total}
              noun={byPerson ? ['persona', 'personas'] : ['nota', 'notas']}
              onClear={clearAll}
              onClose={() => setFiltering(false)}
            >
              <NoteFilterFields f={f} setF={setF} roles={state.data?.roles} pickPath={PICK} mine={false} />
            </FiltersSheet>
          )}
          {!state.loading && !state.error && (state.rows.length > 0 || filtered) && (
            <p className="text-[13px] text-ink-2">
              {byPerson ? plural(state.total, 'persona', 'personas') : plural(state.total, 'nota', 'notas')}
              {byPerson ? ' · las más recientes primero' : f.orden === 'remind' ? ' · por fecha de recordar' : ' · las más nuevas primero'}
            </p>
          )}
          {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
          {!state.loading && !state.error && state.rows.length === 0 && (
            <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
              {filtered ? 'Ninguna nota con esos filtros.' : 'Todavía no ha anotado nada.'}
            </p>
          )}
          {byPerson ? (
            <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {state.rows.map((p) => (
                <li key={p.personCedula ?? 'sueltas'} className="bg-surface rounded-card-sm border border-hairline px-4 py-3">
                  <span className="flex items-center gap-2 min-w-0">
                    {p.personCedula ? (
                      <button
                        type="button"
                        onClick={() => ficha?.openPerson(p.personCedula)}
                        className="text-[15px] font-semibold text-ink hover:text-accent truncate"
                      >
                        {titleCaseName(p.personName)}
                      </button>
                    ) : (
                      <span className="text-[15px] font-semibold text-ink">Notas sueltas</span>
                    )}
                    {p.role && (
                      <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-field text-ink-2">{ROLE_LABEL[p.role]}</span>
                    )}
                    <span className="ml-auto shrink-0 text-[12px] text-ink-2">{shortDate(p.lastAt)}</span>
                  </span>
                  <span className="block text-[13px] text-ink mt-1">
                    {plural(p.notes, 'nota', 'notas')}
                    {p.pending > 0 && <span className="ml-2 font-semibold text-warn">{n(p.pending)} por recordar</span>}
                  </span>
                  <span className="block text-[13px] text-ink-2 mt-0.5 line-clamp-2">{p.lastText}</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {state.rows.map((note) => (
                <NoteCard key={note.id} note={note} onPerson={(c) => ficha?.openPerson(c)} />
              ))}
            </ul>
          )}
          <MoreButton state={state} more={more} />
          <p className="text-[13px] text-ink-2">Sin «Anotar», sin editar y sin borrar: las notas siguen siendo del Visor.</p>
        </>
      )}
    </div>
  )
}

export function NoteCard({ note, onPerson }) {
  const remind = remindStatus(note)
  return (
    <li className="bg-surface rounded-card-sm border border-hairline px-4 py-3">
      <div className="flex items-center gap-2 min-w-0">
        {note.personCedula && onPerson ? (
          <button
            type="button"
            onClick={() => onPerson(note.personCedula)}
            className="text-[15px] font-semibold text-ink hover:text-accent truncate"
          >
            {titleCaseName(note.personName)}
          </button>
        ) : (
          <span className="text-[15px] font-semibold text-ink truncate">{titleCaseName(note.personName) || 'Nota'}</span>
        )}
        {note.role && <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-field text-ink-2">{ROLE_LABEL[note.role]}</span>}
        {note.authorName && (
          <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-accent/10 text-accent">por {titleCaseName(note.authorName)}</span>
        )}
        <span className="ml-auto shrink-0 text-[12px] text-ink-2">{shortDate(note.createdAt)}</span>
      </div>
      <p className="mt-1.5 text-[14px] leading-snug text-ink whitespace-pre-line">{note.text}</p>
      {remind && (
        <span
          className={`inline-block mt-2 text-[12px] font-semibold px-2 py-0.5 rounded-md ${remind.tone === 'later' ? 'bg-field text-ink-2' : 'bg-warn/15 text-warn'}`}
        >
          {remind.text}
        </span>
      )}
    </li>
  )
}

// ---- Piezas ----

function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="block">
      <span className="sr-only">{placeholder}</span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full sm:max-w-md h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink"
      />
    </label>
  )
}

function MoreButton({ state, more }) {
  if (state.rows.length >= state.total) return null
  return (
    <button
      type="button"
      onClick={more}
      disabled={state.loading}
      className="mt-3 w-full min-h-11 rounded-card-sm bg-surface shadow-card-sm text-[14px] font-semibold text-accent"
    >
      {state.loading ? 'Cargando…' : `Ver más (van ${n(state.rows.length)} de ${n(state.total)})`}
    </button>
  )
}

function Badge({ meeting }) {
  const badge = meetingBadge(meeting)
  if (!badge) return null
  return (
    <span
      className={`ml-1.5 inline-block align-middle px-2 py-0.5 rounded-full text-[11px] font-semibold ${badge.tone === 'warn' ? 'bg-warn/15 text-warn' : 'bg-accent/10 text-accent'}`}
    >
      {badge.text}
    </span>
  )
}

function Stat({ value, label, tone }) {
  const color = tone === 'ok' ? 'bg-ok/10 text-ok' : tone === 'accent' ? 'bg-accent/10 text-accent' : 'bg-field text-ink'
  return (
    <div className={`rounded-card-sm px-3 py-2.5 ${color}`}>
      <p className="text-[20px] font-bold tabular-nums">{value}</p>
      <p className="text-[12px] text-ink">{label}</p>
    </div>
  )
}
