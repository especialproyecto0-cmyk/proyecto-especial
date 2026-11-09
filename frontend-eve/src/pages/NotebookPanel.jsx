import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import useUrlTab from '../hooks/useUrlTab.js'
import useQueryFilters from '../hooks/useQueryFilters.js'
import { ActiveFilters, Chips, CoordinatorField, Field, FiltersButton, FiltersSheet, RangeFields } from './NotebookFilters.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { ownerOf } from '../utils/offlineQueue.js'
import {
  NOTEBOOK_CHANGED,
  ROLE_LABEL,
  attendanceView,
  meetingBadge,
  meetingWhen,
  rangeLabel,
  remindStatus,
  rolesLine,
  shortDate,
} from '../utils/notebook.js'
import { downloadMeetingExcel, downloadMeetingPdf } from '../utils/meetingExport.js'
import NoteSheet from './NoteSheet.jsx'
import MeetingForm from './MeetingForm.jsx'
import MeetingAttendance from './MeetingAttendance.jsx'

const TAB_SLUGS = { notes: 'notas', meetings: 'reuniones' }

// «nota de hoy» · «nota de ayer» · «nota del 3 nov»
const noteOf = (createdAt) => {
  const day = shortDate(createdAt)
  return day === 'hoy' || day === 'ayer' ? `nota de ${day}` : `nota del ${day}`
}
const PAGE = 30

// «Mi libreta» del Visor (lo usa el jefe o su asistente con el mismo usuario):
// sus notas privadas con «¿Te lo recuerdo?», «Para hoy» y sus reuniones con
// lista de asistencia. ?reunion=<id> abre Pasar lista; ?reunion=nueva, Nueva reunión.
export default function NotebookPanel({ user }) {
  const route = useHashRoute()
  const owner = ownerOf(user)
  const open = route.query.reunion

  // agregar=1: abre la reunión con «+ Agregar» abierto (desde el detalle del computador)
  const go = useCallback(
    (reunion, replace = false, agregar = null) => {
      const current = route
      navigate({ path: current.path, query: { ...current.query, reunion, agregar } }, { replace })
    },
    [route],
  )

  if (open === 'nueva') return <MeetingForm onCancel={() => go(null)} onCreated={(d) => go(String(d.meeting.id), true)} />
  if (open && Number(open) > 0)
    return (
      <MeetingAttendance
        key={open}
        id={Number(open)}
        owner={owner}
        onBack={() => go(null)}
        startAdding={route.query.agregar === '1'}
        onAddClosed={() => route.query.agregar && go(open, true)}
      />
    )
  return <NotebookHome onOpenMeeting={(id, adding) => go(String(id), false, adding ? '1' : null)} onNewMeeting={() => go('nueva')} />
}

function NotebookHome({ onOpenMeeting, onNewMeeting }) {
  const [tab, selectTab] = useUrlTab('ver', TAB_SLUGS, 'notes')
  const [today, setToday] = useState(null)
  const [todayError, setTodayError] = useState('')
  const [sheet, setSheet] = useState(null)
  const [version, setVersion] = useState(0)

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  // «Anotar» desde una ficha abierta encima (o desde otra ventana): la lista se vuelve a pedir
  useEffect(() => {
    window.addEventListener(NOTEBOOK_CHANGED, reload)
    return () => window.removeEventListener(NOTEBOOK_CHANGED, reload)
  }, [reload])

  useEffect(() => {
    api
      .get('/notebook/today')
      .then((res) => {
        setToday(res.data)
        setTodayError('')
      })
      .catch(() =>
        setTodayError(
          navigator.onLine === false
            ? 'Sin señal: tu libreta se ve cuando vuelva la conexión.'
            : 'No se pudo cargar tu libreta. Intenta de nuevo.',
        ),
      )
  }, [version])

  async function done(note) {
    await api.patch(`/notebook/notes/${note.id}`, { remindDone: true }).catch(() => {})
    reload()
  }

  return (
    <div className="min-w-0 space-y-5 pb-24 sm:pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex-1 min-w-[220px]">
          <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Mi libreta</h2>
          <p className="text-[15px] text-ink-2 mt-1">Tus notas, reuniones y recordatorios. Solo los ve este usuario.</p>
        </div>
        <div className="hidden sm:flex gap-2">
          <button
            type="button"
            onClick={() => setSheet({})}
            className="h-11 px-4 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
          >
            + Nota
          </button>
          <button
            type="button"
            onClick={onNewMeeting}
            className="h-11 px-4 rounded-full bg-accent/10 text-accent text-[15px] font-semibold"
          >
            + Reunión
          </button>
        </div>
      </div>

      {todayError && <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{todayError}</p>}
      {today && <ForToday today={today} onOpenNote={(n) => setSheet({ note: n })} onDone={done} onOpenMeeting={onOpenMeeting} />}

      <div
        role="tablist"
        aria-label="Mi libreta"
        className="grid grid-cols-2 sm:inline-grid sm:grid-cols-2 gap-1 p-1 bg-field rounded-card-sm sm:min-w-[340px]"
      >
        {[
          ['notes', `Notas${today ? ` · ${today.counts.notes}` : ''}`],
          ['meetings', `Reuniones${today ? ` · ${today.counts.meetings}` : ''}`],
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

      {tab === 'notes' ? (
        <NotesList version={version} onOpen={(n) => setSheet({ note: n })} />
      ) : (
        <MeetingsList version={version} onOpenMeeting={onOpenMeeting} onChanged={reload} />
      )}

      <nav
        aria-label="Agregar"
        className="sm:hidden fixed bottom-0 inset-x-0 z-20 bg-surface border-t border-hairline grid grid-cols-2 gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <button type="button" onClick={() => setSheet({})} className="h-12 rounded-card-sm bg-accent text-white text-[15px] font-semibold">
          + Nota
        </button>
        <button type="button" onClick={onNewMeeting} className="h-12 rounded-card-sm bg-accent/10 text-accent text-[15px] font-semibold">
          + Reunión
        </button>
      </nav>

      {sheet && <NoteSheet {...sheet} onClose={() => setSheet(null)} onSaved={reload} onDeleted={reload} />}
    </div>
  )
}

// «Para hoy»: lo que toca recordar hoy (o quedó atrasado) y las reuniones de hoy
function ForToday({ today, onOpenNote, onDone, onOpenMeeting }) {
  const items = today.reminders.length + today.meetings.length
  if (items === 0)
    return <p className="text-[14px] text-ink-2 px-1">Nada para hoy. Lo que te pidas recordar sale aquí el día que escojas.</p>
  return (
    <section aria-label="Para hoy" className="bg-surface rounded-card shadow-card-sm px-4 py-3.5">
      <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-2 mb-1">Para hoy · {items}</h3>
      <ul className="divide-y divide-hairline">
        {today.meetings.map((m) => (
          <li key={`m${m.id}`} className="flex items-start gap-3 py-2.5">
            <span aria-hidden="true" className="w-8 h-8 shrink-0 rounded-[10px] bg-accent/10 text-accent flex items-center justify-center">
              👥
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold text-ink">{m.name}</span>
              <span className="block text-[14px] text-ink-2">
                {[m.place, meetingWhen(m.startsAt).replace(/^hoy · /, '')].filter(Boolean).join(' · ')}
                {m.total > 0 && ` · ${m.here} de ${m.total} llegaron`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onOpenMeeting(m.id)}
              className="shrink-0 min-h-9 px-3 rounded-full bg-accent text-white text-[13px] font-semibold"
            >
              Pasar lista
            </button>
          </li>
        ))}
        {today.reminders.map((n) => {
          const remind = remindStatus(n)
          return (
            <li key={`n${n.id}`} className="flex items-start gap-3 py-2.5">
              <span aria-hidden="true" className="w-8 h-8 shrink-0 rounded-[10px] bg-warn/15 text-warn flex items-center justify-center">
                🔔
              </span>
              <button type="button" onClick={() => onOpenNote(n)} className="flex-1 min-w-0 text-left">
                <span className="block text-[15px] font-semibold text-ink">{n.personName ?? 'Nota'}</span>
                <span className="block text-[14px] text-ink line-clamp-2">{n.text}</span>
                <span className="block text-[12px] text-ink-2">
                  {[n.role ? ROLE_LABEL[n.role] : null, noteOf(n.createdAt), remind?.tone === 'late' ? remind.text : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDone(n)}
                className="shrink-0 min-h-9 px-3 rounded-full border border-hairline text-[13px] font-semibold text-ink"
              >
                ✓ Listo
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Páginas de una lista del servidor (notas o reuniones), con buscador y filtros.
// data: lo demás que manda el servidor (los números de cada botón, el resumen…).
// Al cambiar de ruta (Notas «Lista» ↔ «Por persona») las filas son de otra forma:
// mientras llegan las nuevas no se muestran las viejas (rompían la pantalla).
const EMPTY_PAGE = { rows: [], total: 0, loading: true, error: '', data: null }
function usePaged(path, params, version) {
  const key = JSON.stringify(params)
  const [state, setState] = useState({ ...EMPTY_PAGE, path })
  const latest = useRef(0)
  const load = useCallback(
    (offset) => {
      const ask = ++latest.current
      setState((s) => ({ ...s, loading: true }))
      api
        .get(path, { params: { ...JSON.parse(key), limit: PAGE, offset } })
        .then((res) => {
          if (ask !== latest.current) return
          setState((s) => ({
            rows: offset === 0 || s.path !== path ? res.data.rows : [...s.rows, ...res.data.rows],
            total: res.data.total,
            loading: false,
            error: '',
            data: res.data,
            path,
          }))
        })
        .catch(
          () =>
            ask === latest.current &&
            setState((s) => ({ ...(s.path === path ? s : EMPTY_PAGE), path, loading: false, error: 'No se pudo cargar. Intenta de nuevo.' })),
        )
    },
    [path, key],
  )
  useEffect(() => {
    const timer = setTimeout(() => load(0), JSON.parse(key).search ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, key, version])
  const shown = state.path === path ? state : { ...EMPTY_PAGE, path }
  return [shown, () => load(shown.rows.length)]
}

// Lo que se manda al servidor: sin lo vacío
const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, v]) => v))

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

const NOTE_KEYS = ['estado', 'sobre', 'de', 'dn', 'anotada', 'desde', 'hasta', 'orden', 'vista']
const ROLE_PLURAL = { coordinator: 'coordinadores', leader: 'líderes', affiliate: 'afiliados', loose: 'notas sueltas' }
const WHEN_LABEL = { today: 'Anotadas hoy', week: 'Últimos 7 días', month: 'Este mes' }

// Los campos de los filtros de Notas (en la ventana del celular o a la vista en el computador)
function NoteFilterFields({ f, setF, roles }) {
  return (
    <>
      <Field title="Sobre quién">
        <Chips
          label="Sobre quién"
          value={f.sobre}
          onChange={(v) => setF({ sobre: v })}
          options={[
            ['', 'Todas'],
            ['coordinator', 'Coordinadores', roles?.coordinator],
            ['leader', 'Líderes', roles?.leader],
            ['affiliate', 'Afiliados', roles?.affiliate],
            ['loose', 'Sueltas', roles?.loose],
          ]}
        />
      </Field>
      <Field title="La gente de un coordinador" hint="Él, sus líderes y los afiliados de ellos.">
        <CoordinatorField cedula={f.de} name={f.dn} onChange={(de, dn) => setF({ de, dn })} />
      </Field>
      <Field title="Cuándo la anotaste">
        <Chips
          label="Cuándo la anotaste"
          value={f.anotada}
          onChange={(v) => setF({ anotada: v, ...(v === 'range' ? {} : { desde: '', hasta: '' }) })}
          options={[
            ['', 'Cualquier día'],
            ['today', 'Hoy'],
            ['week', 'Últimos 7 días'],
            ['month', 'Este mes'],
            ['range', 'Desde… hasta…'],
          ]}
        />
        {f.anotada === 'range' && <RangeFields from={f.desde} to={f.hasta} onChange={({ from, to }) => setF({ desde: from, hasta: to })} />}
      </Field>
      <Field title="Orden">
        <Chips
          label="Orden"
          value={f.orden}
          onChange={(v) => setF({ orden: v })}
          options={[
            ['', 'Más nuevas'],
            ['remind', 'Por fecha de recordar'],
          ]}
        />
      </Field>
    </>
  )
}

function NotesList({ version, onOpen }) {
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(NOTE_KEYS)
  const [filtering, setFiltering] = useState(false)
  const byPerson = f.vista === 'persona'
  const params = clean({
    search: search.trim(),
    state: f.estado,
    role: f.sobre,
    coordinator: f.de,
    when: f.anotada,
    from: f.anotada === 'range' ? f.desde : '',
    to: f.anotada === 'range' ? f.hasta : '',
    order: f.orden,
  })
  const [state, more] = usePaged(byPerson ? '/notebook/notes/by-person' : '/notebook/notes', params, version)
  const ficha = usePersonDetail()
  const counts = state.data?.counts
  const active = [
    f.sobre && { key: 'sobre', label: `Sobre ${ROLE_PLURAL[f.sobre] ?? f.sobre}`, onRemove: () => setF({ sobre: '' }) },
    f.de && { key: 'de', label: `La gente de ${f.dn || f.de}`, onRemove: () => setF({ de: '', dn: '' }) },
    f.anotada && {
      key: 'anotada',
      label: f.anotada === 'range' ? rangeLabel(f.desde, f.hasta) || 'Desde… hasta…' : WHEN_LABEL[f.anotada],
      onRemove: () => setF({ anotada: '', desde: '', hasta: '' }),
    },
    f.orden === 'remind' && { key: 'orden', label: 'Por fecha de recordar', onRemove: () => setF({ orden: '' }) },
  ].filter(Boolean)
  const clearAll = () => setF({ estado: '', sobre: '', de: '', dn: '', anotada: '', desde: '', hasta: '', orden: '' })
  const filtered = active.length > 0 || !!f.estado || !!search.trim()

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar por nombre, cédula o lo que anotaste" />
      <Chips
        label="Recordatorio"
        scroll
        value={f.estado}
        onChange={(v) => setF({ estado: v })}
        options={[
          ['', 'Todas', counts?.all],
          ['pending', 'Por recordar', counts?.pending],
          ['overdue', 'Atrasadas', counts?.overdue],
          ['done', 'Hechas', counts?.done],
          ['none', 'Sin recordatorio', counts?.none],
        ]}
      />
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
        <NoteFilterFields f={f} setF={setF} roles={state.data?.roles} />
      </div>
      <ActiveFilters items={active} onClear={clearAll} />
      {!state.loading && !state.error && (state.rows.length > 0 || filtered) && (
        <p className="text-[13px] text-ink-2">
          {byPerson
            ? `${state.total.toLocaleString('es-CO')} ${state.total === 1 ? 'persona' : 'personas'} · las más recientes primero`
            : `${state.total.toLocaleString('es-CO')} ${state.total === 1 ? 'nota' : 'notas'} · ${f.orden === 'remind' ? 'por fecha de recordar' : 'las más nuevas primero'}`}
        </p>
      )}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {filtered
            ? 'Ninguna nota con esos filtros.'
            : 'Todavía no tienes notas. Anota desde la ficha de cualquier persona o con «+ Nota».'}
        </p>
      )}
      {filtering && (
        <FiltersSheet title="Filtrar notas" total={state.total} noun={byPerson ? ['persona', 'personas'] : ['nota', 'notas']} onClear={clearAll} onClose={() => setFiltering(false)}>
          <NoteFilterFields f={f} setF={setF} roles={state.data?.roles} />
        </FiltersSheet>
      )}
      {byPerson ? (
        <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {state.rows.map((p) => (
            <li key={p.personCedula ?? 'sueltas'}>
              <button
                type="button"
                onClick={() => (p.personCedula ? ficha?.openPerson(p.personCedula) : setF({ vista: '', sobre: 'loose' }))}
                className="w-full text-left bg-surface rounded-card-sm border border-hairline px-4 py-3 hover:bg-field/60"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-[15px] font-semibold text-ink truncate">{p.personCedula ? p.personName : 'Notas sueltas'}</span>
                  {p.role && <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-field text-ink-2">{ROLE_LABEL[p.role]}</span>}
                  <span className="ml-auto shrink-0 text-[12px] text-ink-2">{shortDate(p.lastAt)}</span>
                </span>
                <span className="block text-[13px] text-ink mt-1">
                  {p.notes === 1 ? '1 nota' : `${p.notes} notas`}
                  {p.pending > 0 && <span className="ml-2 font-semibold text-warn">{p.pending} por recordar</span>}
                </span>
                <span className="block text-[13px] text-ink-2 mt-0.5 line-clamp-2">{p.lastText}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
      <ul className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        {state.rows.map((n) => {
          const remind = remindStatus(n)
          return (
            <li key={n.id} className="bg-surface rounded-card-sm border border-hairline px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                {n.personCedula ? (
                  <button
                    type="button"
                    onClick={() => ficha?.openPerson(n.personCedula)}
                    className="text-[15px] font-semibold text-ink hover:text-accent truncate"
                  >
                    {n.personName}
                  </button>
                ) : (
                  <span className="text-[15px] font-semibold text-ink">Nota</span>
                )}
                {n.role && <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-field text-ink-2">{ROLE_LABEL[n.role]}</span>}
                <span className="ml-auto shrink-0 text-[12px] text-ink-2">{shortDate(n.createdAt)}</span>
              </div>
              <button type="button" onClick={() => onOpen(n)} className="block w-full text-left mt-1.5">
                <span className="block text-[14px] leading-snug text-ink whitespace-pre-line line-clamp-4">{n.text}</span>
                {remind && (
                  <span
                    className={`inline-block mt-2 text-[12px] font-semibold px-2 py-0.5 rounded-md ${remind.tone === 'later' ? 'bg-field text-ink-2' : 'bg-warn/15 text-warn'}`}
                  >
                    {remind.text}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      )}
      {state.rows.length < state.total && (
        <button
          type="button"
          onClick={more}
          disabled={state.loading}
          className="w-full min-h-11 rounded-card-sm bg-surface shadow-card-sm text-[14px] font-semibold text-accent"
        >
          {state.loading ? 'Cargando…' : `Ver más (van ${state.rows.length} de ${state.total})`}
        </button>
      )}
    </div>
  )
}

const MEETING_KEYS = ['cuando', 'con', 'cn', 'asistencia', 'fotos', 'lugar', 'rdesde', 'rhasta']

// Los campos de los filtros de Reuniones
function MeetingFilterFields({ f, setF, places }) {
  const placeOptions = [['', 'Todos'], ...(places ?? []).map((p) => [p.place, p.place, p.meetings])]
  if (f.lugar && !placeOptions.some(([v]) => v === f.lugar)) placeOptions.push([f.lugar, f.lugar])
  return (
    <>
      <Field title="Con un coordinador" hint="Donde estuvo él o sus líderes.">
        <CoordinatorField cedula={f.con} name={f.cn} onChange={(con, cn) => setF({ con, cn })} />
      </Field>
      <Field title="Asistencia">
        <Chips
          label="Asistencia"
          value={f.asistencia}
          onChange={(v) => setF({ asistencia: v })}
          options={[
            ['', 'Cualquiera'],
            ['low', 'Baja: llegó menos de la mitad'],
          ]}
        />
      </Field>
      <Field title="Fotos">
        <Chips
          label="Fotos"
          value={f.fotos}
          onChange={(v) => setF({ fotos: v })}
          options={[
            ['', 'Con o sin fotos'],
            ['with', 'Con fotos'],
            ['without', 'Sin fotos'],
          ]}
        />
      </Field>
      {placeOptions.length > 1 && (
        <Field title="Lugar">
          <Chips label="Lugar" value={f.lugar} onChange={(v) => setF({ lugar: v })} options={placeOptions} />
        </Field>
      )}
      <Field title="Fechas">
        <RangeFields from={f.rdesde} to={f.rhasta} onChange={({ from, to }) => setF({ rdesde: from, rhasta: to })} />
      </Field>
    </>
  )
}

function MeetingsList({ version, onOpenMeeting, onChanged }) {
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(MEETING_KEYS)
  const [filtering, setFiltering] = useState(false)
  const params = clean({
    search: search.trim(),
    when: f.cuando,
    coordinator: f.con,
    attendance: f.asistencia,
    photos: f.fotos,
    place: f.lugar,
    from: f.rdesde,
    to: f.rhasta,
  })
  const [state, more] = usePaged('/notebook/meetings', params, version)
  const [selected, setSelected] = useState(null)
  const current = selected ?? state.rows[0]?.id ?? null
  const counts = state.data?.counts
  const summary = state.data?.summary
  const active = [
    f.con && { key: 'con', label: `Con ${f.cn || f.con}`, onRemove: () => setF({ con: '', cn: '' }) },
    f.asistencia && { key: 'asistencia', label: 'Asistencia baja', onRemove: () => setF({ asistencia: '' }) },
    f.fotos && { key: 'fotos', label: f.fotos === 'with' ? 'Con fotos' : 'Sin fotos', onRemove: () => setF({ fotos: '' }) },
    f.lugar && { key: 'lugar', label: `En ${f.lugar}`, onRemove: () => setF({ lugar: '' }) },
    (f.rdesde || f.rhasta) && { key: 'rango', label: rangeLabel(f.rdesde, f.rhasta), onRemove: () => setF({ rdesde: '', rhasta: '' }) },
  ].filter(Boolean)
  const clearAll = () => setF({ cuando: '', con: '', cn: '', asistencia: '', fotos: '', lugar: '', rdesde: '', rhasta: '' })
  const filtered = active.length > 0 || !!f.cuando || !!search.trim()

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar por reunión, lugar o persona" />
      <Chips
        label="Cuándo"
        scroll
        value={f.cuando}
        onChange={(v) => setF({ cuando: v })}
        options={[
          ['', 'Todas', counts?.all],
          ['upcoming', 'Próximas', counts?.upcoming],
          ['today', 'Hoy', counts?.today],
          ['past', 'Pasadas', counts?.past],
          ['unfinished', 'Sin terminar', counts?.unfinished],
        ]}
      />
      <div className="flex items-center gap-2 flex-wrap">
        <FiltersButton count={active.length} onClick={() => setFiltering(true)} />
        {summary && summary.meetings > 0 && (
          <p className="text-[13px] text-ink-2">
            <strong className="text-ink">
              {summary.meetings.toLocaleString('es-CO')} {summary.meetings === 1 ? 'reunión' : 'reuniones'}
            </strong>
            {f.con ? ` con ${f.cn || f.con} o sus líderes` : ''}
            {summary.avgPct !== null && summary.avgPct !== undefined ? ` · ${summary.avgPct} % llegó en promedio` : ''}
            {summary.photos ? ` · ${summary.photos.toLocaleString('es-CO')} ${summary.photos === 1 ? 'foto' : 'fotos'}` : ''}
          </p>
        )}
      </div>
      <div className="hidden lg:grid lg:grid-cols-2 xl:grid-cols-5 gap-4 bg-surface rounded-card shadow-card-sm p-4">
        <MeetingFilterFields f={f} setF={setF} places={state.data?.places} />
      </div>
      <ActiveFilters items={active} onClear={clearAll} />
      {filtering && (
        <FiltersSheet title="Filtrar reuniones" total={state.total} noun={['reunión', 'reuniones']} onClear={clearAll} onClose={() => setFiltering(false)}>
          <MeetingFilterFields f={f} setF={setF} places={state.data?.places} />
        </FiltersSheet>
      )}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {filtered ? 'Ninguna reunión con esos filtros.' : 'Todavía no tienes reuniones. Crea una con «+ Reunión» y pasa lista desde el celular.'}
        </p>
      )}
      {state.rows.length > 0 && (
        <div className="lg:flex lg:items-start lg:gap-4">
          <div className="flex-1 min-w-0">
            {/* Celular: tarjetas. Computador: tabla. */}
            <ul className="lg:hidden space-y-2">
              {state.rows.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onOpenMeeting(m.id)}
                    className="w-full text-left bg-surface rounded-card-sm border border-hairline px-4 py-3"
                  >
                    <span className="block text-[15px] font-semibold text-ink">
                      {m.name} <Badge meeting={m} />
                    </span>
                    <span className="block text-[13px] text-ink-2">{[m.place, meetingWhen(m.startsAt)].filter(Boolean).join(' · ')}</span>
                    <span className="block text-[13px] text-ink mt-1">
                      {m.here} de {m.total} llegaron{m.guests ? ` · ${m.guests} de fuera de EVE` : ''}
                      {m.photos ? ` · ${m.photos} ${m.photos === 1 ? 'foto' : 'fotos'}` : ''}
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
            {state.rows.length < state.total && (
              <button
                type="button"
                onClick={more}
                disabled={state.loading}
                className="mt-3 w-full min-h-11 rounded-card-sm bg-surface shadow-card-sm text-[14px] font-semibold text-accent"
              >
                {state.loading ? 'Cargando…' : `Ver más (van ${state.rows.length} de ${state.total})`}
              </button>
            )}
          </div>
          {current && (
            <MeetingSummary
              key={current}
              id={current}
              onOpenMeeting={onOpenMeeting}
              onDeleted={() => {
                setSelected(null)
                onChanged()
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}

// En el computador, al lado de la tabla: la reunión escogida, con sus números, Excel y PDF
function MeetingSummary({ id, onOpenMeeting, onDeleted }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  useEffect(() => {
    api
      .get(`/notebook/meetings/${id}`)
      .then((res) => setDetail(res.data))
      .catch(() => setError('No se pudo cargar la reunión.'))
  }, [id])

  async function remove() {
    const ok = await confirm({
      title: '¿Borrar esta reunión?',
      message: 'Se borran su lista, quién llegó, los de fuera de EVE y las fotos. No se puede deshacer.',
      confirmLabel: 'Borrar reunión',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/notebook/meetings/${id}`)
      onDeleted()
    } catch {
      setError('No se pudo borrar la reunión. Intenta de nuevo.')
    }
  }

  const view = detail ? attendanceView(detail.attendees) : null
  const names = (rows) => rows.slice(0, 6).map((a) => a.name)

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
          <div className="grid grid-cols-3 gap-2">
            <Stat value={view.here} label="llegaron" tone="ok" />
            <Stat value={view.missing} label="no llegaron" />
            <Stat value={detail.guests.length} label="no están en EVE" tone="accent" />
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
          <p className="-mt-2 text-[12px] text-ink-2">Trae nombre, cédula, celular, rol, su coordinador, si llegó y a qué hora.</p>
          {view.missing > 0 && (
            <div>
              <h4 className="text-[14px] font-semibold text-ink">No llegaron · {view.missing}</h4>
              <p className="text-[13px] text-ink-2 leading-relaxed">
                {names(detail.attendees.filter((a) => !a.arrivedAt)).join(', ')}
                {view.missing > 6 ? '…' : ''}
              </p>
            </div>
          )}
          {detail.guests.length > 0 && (
            <div>
              <h4 className="text-[14px] font-semibold text-ink">No están en EVE · {detail.guests.length}</h4>
              <p className="text-[13px] text-ink-2 leading-relaxed">
                {detail.guests.map((g) => [g.name, g.phone].filter(Boolean).join(' · ')).join(' — ')}
              </p>
            </div>
          )}
          {detail.photos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {detail.photos.map((p, i) => (
                <a
                  key={p.id}
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="w-[72px] h-14 rounded-card-sm overflow-hidden bg-field"
                  aria-label={`Ver la foto ${i + 1}`}
                >
                  {p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                </a>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => onOpenMeeting(id)}
            className="w-full min-h-11 rounded-full bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
          >
            {detail.meeting.finishedAt ? 'Seguir pasando lista' : 'Pasar lista'}
          </button>
          <button
            type="button"
            onClick={() => onOpenMeeting(id, true)}
            className="w-full min-h-11 rounded-full border border-accent text-accent text-[14px] font-semibold"
          >
            + Agregar a la lista
          </button>
          <button type="button" onClick={remove} className="w-full min-h-10 text-[13px] font-medium text-bad">
            Borrar reunión
          </button>
        </>
      )}
      {confirmDialog}
    </aside>
  )
}

// «Próxima» · «Hoy» · «Sin terminar» junto al nombre de la reunión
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
