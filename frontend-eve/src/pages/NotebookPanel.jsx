import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import useUrlTab from '../hooks/useUrlTab.js'
import useQueryFilters from '../hooks/useQueryFilters.js'
import usePagedList from '../hooks/usePagedList.js'
import { ActiveFilters, FiltersButton, FiltersSheet } from './NotebookFilters.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { ownerOf } from '../utils/offlineQueue.js'
import {
  NOTEBOOK_CHANGED,
  ROLE_LABEL,
  attendanceView,
  meetingBadge,
  meetingWhen,
  remindStatus,
  rolesLine,
  shortDate,
} from '../utils/notebook.js'
import { downloadMeetingExcel, downloadMeetingPdf } from '../utils/meetingExport.js'
import NoteSheet from './NoteSheet.jsx'
import MeetingForm from './MeetingForm.jsx'
import MeetingAttendance from './MeetingAttendance.jsx'
import { MeetingFilterFields, MeetingWhenChips, MeetingsSummary, NoteFilterFields, NoteStateChips } from './NotebookListFilters.jsx'
import { MEETING_KEYS, NOTE_KEYS, clearMeetings, clearNotes, meetingActive, meetingParams, noteActive, noteParams } from '../utils/notebookFilters.js'
import ContactsTab from './ContactsTab.jsx'
import ContactSheet from './ContactSheet.jsx'
import ContactSendSheet from './ContactSendSheet.jsx'
import VisorTeamCard from './VisorTeamCard.jsx'
import { NotebookAuxContext, auxBlockedReason, createdBy, useNotebookAux } from '../hooks/notebookAux.js'
import { titleCaseName } from '../utils/homeSummary.js'

const TAB_SLUGS = { notes: 'notas', meetings: 'reuniones', contacts: 'contactos' }

// «nota de hoy» · «nota de ayer» · «nota del 3 nov»
const noteOf = (createdAt) => {
  const day = shortDate(createdAt)
  return day === 'hoy' || day === 'ayer' ? `nota de ${day}` : `nota del ${day}`
}

// «Mi libreta» del Visor: sus notas privadas con «¿Te lo recuerdo?», «Para hoy» y sus reuniones con
// lista de asistencia. ?reunion=<id> abre Pasar lista; ?reunion=nueva, Nueva reunión.
// Su Auxiliar (punto 60) usa esta misma pantalla, en la libreta de su Visor: ve solo sus notas, no baja
// Excel ni PDF y cambia o borra solo lo que creó.
// onDueCount(n): los recordatorios de hoy y atrasados, para el número de «Mi libreta» en el menú
export default function NotebookPanel({ user, onDueCount }) {
  const aux = user?.role === 'visor_aux'
  return (
    <NotebookAuxContext.Provider value={aux}>
      <NotebookScreens user={user} onDueCount={onDueCount} />
    </NotebookAuxContext.Provider>
  )
}

function NotebookScreens({ user, onDueCount }) {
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
  return (
    <NotebookHome
      owner={owner}
      onOpenMeeting={(id, adding) => go(String(id), false, adding ? '1' : null)}
      onNewMeeting={() => go('nueva')}
      onDueCount={onDueCount}
    />
  )
}

function NotebookHome({ owner, onOpenMeeting, onNewMeeting, onDueCount }) {
  const aux = useNotebookAux()
  const [tab, selectTab] = useUrlTab('ver', TAB_SLUGS, 'notes')
  const [today, setToday] = useState(null)
  const [todayError, setTodayError] = useState('')
  // Auxiliar que no puede usar la libreta de su Visor: por qué (ver auxBlockedReason)
  const [blocked, setBlocked] = useState('')
  const [sheet, setSheet] = useState(null)
  // Contactos: la ventana de uno (nuevo o el que se tocó) y «Pasar a afiliado» de uno
  const [contactSheet, setContactSheet] = useState(null)
  const [sendOne, setSendOne] = useState(null)
  const [contactNotice, setContactNotice] = useState('')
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
        setBlocked('')
        onDueCount?.(res.data.remindersDue ?? res.data.reminders?.length ?? 0)
      })
      .catch((err) => {
        const why = auxBlockedReason(aux, err)
        if (why) return setBlocked(why)
        setTodayError(
          navigator.onLine === false
            ? 'Sin señal: tu libreta se ve cuando vuelva la conexión.'
            : 'No se pudo cargar tu libreta. Intenta de nuevo.',
        )
      })
  }, [version, onDueCount, aux])

  async function done(note) {
    await api.patch(`/notebook/notes/${note.id}`, { remindDone: true }).catch(() => {})
    reload()
  }

  // Sin su Visor no hay nada que hacer aquí: el motivo y volver a intentar (cuando el Admin lo arregle)
  if (blocked)
    return (
      <div role="alert" className="bg-surface rounded-card shadow-card-sm px-5 py-5 space-y-3">
        <h2 className="font-display text-[22px] leading-tight font-bold text-ink">Por ahora no puedes usar la libreta</h2>
        <p className="text-[15px] text-ink">{blocked}</p>
        <button
          type="button"
          onClick={reload}
          className="h-11 px-4 rounded-full bg-accent/10 text-accent text-[15px] font-semibold"
        >
          Intentar de nuevo
        </button>
      </div>
    )

  return (
    <div className="min-w-0 space-y-5 pb-24 sm:pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-end gap-3 flex-wrap">
        <div className="flex-1 min-w-[220px]">
          <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">
            {aux ? `Libreta de ${titleCaseName(today?.book?.ownerName ?? '') || 'tu Visor'}` : 'Mi libreta'}
          </h2>
          <p className="text-[15px] text-ink-2 mt-1">
            {aux
              ? `Lo que hagas aquí queda en la libreta de ${titleCaseName(today?.book?.ownerName ?? '') || 'tu Visor'}, con tu nombre. Ves solo tus notas.`
              : 'Tus notas, reuniones y recordatorios.'}
          </p>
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
          <button
            type="button"
            onClick={() => setContactSheet({})}
            className="h-11 px-4 rounded-full bg-accent/10 text-accent text-[15px] font-semibold"
          >
            + Contacto
          </button>
        </div>
      </div>

      {!aux && <VisorTeamCard />}

      {todayError && <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{todayError}</p>}
      {today && <ForToday today={today} onOpenNote={(n) => setSheet({ note: n })} onDone={done} onOpenMeeting={onOpenMeeting} />}

      <div
        role="tablist"
        aria-label="Mi libreta"
        className="grid grid-cols-3 sm:inline-grid sm:grid-cols-3 gap-1 p-1 bg-field rounded-card-sm sm:min-w-[480px]"
      >
        {[
          ['notes', `${aux ? 'Mis notas' : 'Notas'}${today ? ` · ${today.counts.notes}` : ''}`],
          ['meetings', `Reuniones${today ? ` · ${today.counts.meetings}` : ''}`],
          ['contacts', `Contactos${today ? ` · ${today.counts.contacts ?? 0}` : ''}`],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
            className={`min-h-9 px-2 sm:px-4 rounded-[9px] text-[14px] ${tab === key ? 'bg-surface shadow-card-sm font-semibold text-ink' : 'text-ink-2'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {contactNotice && tab === 'contacts' && (
        <p role="status" className="rounded-card-sm bg-ok/10 px-4 py-2.5 text-[14px] text-ink">
          {contactNotice}
        </p>
      )}

      {tab === 'notes' ? (
        <NotesList version={version} onOpen={(n) => setSheet({ note: n })} />
      ) : tab === 'meetings' ? (
        <MeetingsList version={version} onOpenMeeting={onOpenMeeting} onChanged={reload} />
      ) : (
        <ContactsTab owner={owner} version={version} onOpen={(c) => setContactSheet({ contact: c })} onChanged={reload} />
      )}

      <nav
        aria-label="Agregar"
        className="sm:hidden fixed bottom-0 inset-x-0 z-20 bg-surface border-t border-hairline grid grid-cols-3 gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <button type="button" onClick={() => setSheet({})} className="h-12 rounded-card-sm bg-accent text-white text-[15px] font-semibold">
          + Nota
        </button>
        <button type="button" onClick={onNewMeeting} className="h-12 rounded-card-sm bg-accent/10 text-accent text-[15px] font-semibold">
          + Reunión
        </button>
        <button type="button" onClick={() => setContactSheet({})} className="h-12 rounded-card-sm bg-accent/10 text-accent text-[15px] font-semibold">
          + Contacto
        </button>
      </nav>

      {sheet && <NoteSheet {...sheet} onClose={() => setSheet(null)} onSaved={reload} onDeleted={reload} />}
      {contactSheet && (
        <ContactSheet
          key={contactSheet.contact?.id ?? 'nuevo'}
          contact={contactSheet.contact ?? null}
          owner={owner}
          onClose={() => setContactSheet(null)}
          onSaved={(info) => {
            reload()
            if (tab !== 'contacts') selectTab('contacts')
            // Uno nuevo: la ventana se cierra y aquí se dice cómo quedó
            if (info?.message) setContactNotice(info.message)
          }}
          onSend={(list) => {
            setContactSheet(null)
            setSendOne(list)
          }}
        />
      )}
      {sendOne && (
        <ContactSendSheet
          contacts={sendOne}
          onClose={() => setSendOne(null)}
          onSent={(text) => {
            setSendOne(null)
            setContactNotice(text)
            reload()
          }}
        />
      )}
    </div>
  )
}

// «Para hoy»: lo que toca recordar hoy (o quedó atrasado) y las reuniones de hoy
function ForToday({ today, onOpenNote, onDone, onOpenMeeting }) {
  const aux = useNotebookAux()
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
                <span className="block text-[15px] font-semibold text-ink">{titleCaseName(n.personName) || 'Nota'}</span>
                <span className="block text-[14px] text-ink line-clamp-2">{n.text}</span>
                <span className="block text-[12px] text-ink-2">
                  {[n.role ? ROLE_LABEL[n.role] : null, noteOf(n.createdAt), n.authorName && !aux ? `por ${titleCaseName(n.authorName)}` : null, remind?.tone === 'late' ? remind.text : null]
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

function NotesList({ version, onOpen }) {
  const aux = useNotebookAux()
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(NOTE_KEYS)
  const [filtering, setFiltering] = useState(false)
  // El Visor con auxiliares: «Todas · Mías · De Ana» (by: 'mine' o el id del auxiliar)
  const [by, setBy] = useState('')
  const byPerson = f.vista === 'persona'
  const params = useMemo(() => ({ ...noteParams(f, search), ...(by ? { by } : {}) }), [f, search, by])
  const [state, more] = usePagedList(byPerson ? '/notebook/notes/by-person' : '/notebook/notes', params, version)
  const ficha = usePersonDetail()
  const counts = state.data?.counts
  const active = noteActive(f, setF)
  const clearAll = () => clearNotes(setF)
  const filtered = active.length > 0 || !!f.estado || !!search.trim()

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar por nombre, cédula o lo que anotaste" />
      <NoteStateChips f={f} setF={setF} counts={counts} />
      <AuthorChips authors={state.data?.authors} by={by} setBy={setBy} />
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
                    {titleCaseName(n.personName)}
                  </button>
                ) : (
                  <span className="text-[15px] font-semibold text-ink">Nota</span>
                )}
                {n.role && <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-field text-ink-2">{ROLE_LABEL[n.role]}</span>}
                {n.authorName && !aux && (
                  <span className="shrink-0 text-[12px] px-2 py-0.5 rounded-md bg-accent/10 text-accent">por {titleCaseName(n.authorName)}</span>
                )}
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

function MeetingsList({ version, onOpenMeeting, onChanged }) {
  const [search, setSearch] = useState('')
  const [f, setF] = useQueryFilters(MEETING_KEYS)
  const [filtering, setFiltering] = useState(false)
  const params = meetingParams(f, search)
  const [state, more] = usePagedList('/notebook/meetings', params, version)
  const [selected, setSelected] = useState(null)
  const current = selected ?? state.rows[0]?.id ?? null
  const counts = state.data?.counts
  const summary = state.data?.summary
  const active = meetingActive(f, setF)
  const clearAll = () => clearMeetings(setF)
  const filtered = active.length > 0 || !!f.cuando || !!search.trim()

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar por reunión, lugar o persona" />
      <MeetingWhenChips f={f} setF={setF} counts={counts} />
      <div className="flex items-center gap-2 flex-wrap">
        <FiltersButton count={active.length} onClick={() => setFiltering(true)} />
        <MeetingsSummary f={f} summary={summary} />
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
                    <span className="block text-[13px] text-ink-2">
                      {[m.place, meetingWhen(m.startsAt), createdBy(m.by)].filter(Boolean).join(' · ')}
                    </span>
                    <span className="block text-[13px] text-ink mt-1">
                      {m.here} de {m.total} llegaron{m.guests ? ` · ${m.guests} de fuera de la campaña` : ''}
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
                          {m.by && <span className="block text-[12px] font-normal text-ink-2">{createdBy(m.by)}</span>}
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
  const aux = useNotebookAux()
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
      message: 'Se borran su lista, quién llegó, los de fuera de la campaña y las fotos. No se puede deshacer.',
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
              {[detail.meeting.place, meetingWhen(detail.meeting.startsAt), createdBy(detail.meeting.by)].filter(Boolean).join(' · ')}
            </p>
          </div>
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
          {!aux && (
            <>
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
            </>
          )}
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
              <h4 className="text-[14px] font-semibold text-ink">No están en la campaña · {detail.guests.length}</h4>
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
          {detail.meeting.canChange !== false && (
            <button type="button" onClick={remove} className="w-full min-h-10 text-[13px] font-medium text-bad">
              Borrar reunión
            </button>
          )}
        </>
      )}
      {confirmDialog}
    </aside>
  )
}

// El Visor con auxiliares: ver todas las notas, solo las suyas o las de cada auxiliar
function AuthorChips({ authors, by, setBy }) {
  if (!authors || authors.length === 0) return null
  const chips = [
    ['', 'Todas'],
    ...authors.map((a) => [a.userId === null ? 'mine' : String(a.userId), `${a.userId === null ? 'Mías' : `De ${titleCaseName(a.name ?? '') || 'un auxiliar'}`} · ${a.notes}`]),
  ]
  return (
    <div role="group" aria-label="Quién las escribió" className="flex flex-wrap gap-2">
      {chips.map(([key, label]) => (
        <button
          key={key || 'todas'}
          type="button"
          aria-pressed={by === key}
          onClick={() => setBy(key)}
          className={`min-h-9 px-3.5 rounded-full text-[13px] border ${by === key ? 'bg-accent text-white border-accent font-semibold' : 'bg-surface text-ink border-hairline'}`}
        >
          {label}
        </button>
      ))}
    </div>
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
