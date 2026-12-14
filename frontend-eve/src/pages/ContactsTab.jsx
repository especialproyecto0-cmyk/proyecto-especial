import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import usePagedList from '../hooks/usePagedList.js'
import { CONTACT_STATES, canSend, contactBadge, contactLine, contactName, initials, readPendingContacts } from '../utils/contacts.js'
import { NOTEBOOK_CHANGED, shortDate } from '../utils/notebook.js'
import { ContactBadge, ContactFace } from './ContactBits.jsx'
import ContactSendSheet from './ContactSendSheet.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// «Mi libreta» › Contactos: la gente que el Visor conoció (y los de fuera de sus reuniones, que pasan
// solos). «Marcar varios» y «Mandar al admin»: varios a la vez con un líder para todos (ver ADR 0009).
export default function ContactsTab({ owner, version, onOpen, onChanged }) {
  const [search, setSearch] = useState('')
  const [state, setState] = useState('all')
  const [meeting, setMeeting] = useState('')
  const [meetings, setMeetings] = useState([])
  const [selecting, setSelecting] = useState(false)
  const [marked, setMarked] = useState(() => new Map())
  const [sending, setSending] = useState(null)
  const [notice, setNotice] = useState('')
  const [kept, setKept] = useState(() => readPendingContacts(owner))
  const params = useMemo(() => ({ search: search.trim(), state, ...(meeting ? { meeting } : {}) }), [search, state, meeting])
  const [list, loadMore] = usePagedList('/notebook/contacts', params, version)

  // Las reuniones, para «De la reunión…»
  useEffect(() => {
    api
      .get('/notebook/meetings', { params: { limit: 50 } })
      .then((res) => setMeetings(res.data.rows ?? []))
      .catch(() => {})
  }, [version])

  // Lo guardado sin señal (se sube solo): al cambiar la libreta se vuelve a leer
  useEffect(() => {
    const refresh = () => setKept(readPendingContacts(owner))
    refresh()
    window.addEventListener(NOTEBOOK_CHANGED, refresh)
    return () => window.removeEventListener(NOTEBOOK_CHANGED, refresh)
  }, [owner, version])

  const counts = list.data?.counts
  const rows = list.rows
  const sendable = rows.filter(canSend)
  const showKept = kept.length > 0 && !params.search && (state === 'all' || state === 'unsent') && !meeting

  function toggle(c) {
    setMarked((m) => {
      const next = new Map(m)
      if (next.has(c.id)) next.delete(c.id)
      else next.set(c.id, c)
      return next
    })
  }

  function stopSelecting() {
    setSelecting(false)
    setMarked(new Map())
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex-1 min-w-[220px]">
          <span className="sr-only">Buscar contacto</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, celular, cédula o nota"
            className="w-full sm:max-w-md h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink"
          />
        </label>
        {meetings.length > 0 && (
          <label className="flex items-center gap-2 text-[14px] text-ink">
            <span className="sr-only">De la reunión</span>
            <select
              value={meeting}
              onChange={(e) => setMeeting(e.target.value)}
              className="h-11 max-w-[260px] rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
            >
              <option value="">De todas las reuniones</option>
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {shortDate(m.startsAt)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div role="group" aria-label="Cómo van" className="flex flex-wrap gap-1.5">
        {CONTACT_STATES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={state === key}
            onClick={() => setState(key)}
            className={`min-h-9 px-3 rounded-full border text-[13px] ${
              state === key ? 'bg-ink text-white border-ink font-semibold' : 'bg-surface border-hairline text-ink'
            }`}
          >
            {label}
            {counts ? ` · ${(counts[key] ?? 0).toLocaleString('es-CO')}` : ''}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!selecting ? (
          <button
            type="button"
            onClick={() => setSelecting(true)}
            disabled={rows.length === 0}
            className="min-h-10 px-4 rounded-full border border-hairline bg-surface text-[14px] font-semibold text-ink disabled:opacity-50"
          >
            Marcar varios
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMarked(new Map(sendable.map((c) => [c.id, c])))}
              disabled={sendable.length === 0}
              className="min-h-10 px-4 rounded-full bg-accent/10 text-accent text-[14px] font-semibold disabled:opacity-50"
            >
              Marcar los que se pueden mandar ({sendable.length.toLocaleString('es-CO')})
            </button>
            <button type="button" onClick={stopSelecting} className="min-h-10 px-3 text-[14px] font-medium text-ink-2">
              Terminar
            </button>
          </>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-card-sm bg-ok/10 px-4 py-2.5 text-[14px] text-ink">
          {notice}
        </p>
      )}

      {showKept && (
        <ul aria-label="Guardados en este equipo" className="space-y-2">
          {kept.map((c) => (
            <li key={c.clientId} className="bg-surface rounded-card shadow-card-sm p-3 flex items-center gap-3">
              <ContactFace initials={initials(c)} label={contactName(c)} />
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-ink">{titleCaseName(contactName(c))}</span>
                <span className="block text-[13px] text-ink-2">{contactLine({ pending: true })}</span>
              </span>
              <ContactBadge badge={contactBadge({ pending: true })} />
            </li>
          ))}
        </ul>
      )}

      {list.error ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{list.error}</p>
      ) : rows.length === 0 && !list.loading ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {params.search || state !== 'all' || meeting
            ? 'Nadie coincide con eso.'
            : 'Todavía no tienes contactos. Toca «+ Contacto» para guardar a alguien que conociste; los de fuera de tus reuniones salen aquí solos.'}
        </p>
      ) : (
        <ul aria-label="Tus contactos" className="space-y-2">
          {rows.map((c) => {
            const can = canSend(c)
            const on = marked.has(c.id)
            return (
              <li
                key={c.id}
                data-testid="contact-row"
                className={`bg-surface rounded-card shadow-card-sm flex items-center gap-3 ${on ? 'ring-2 ring-accent' : ''}`}
              >
                {selecting && (
                  <label className="pl-3 py-3 shrink-0">
                    <span className="sr-only">Marcar a {titleCaseName(contactName(c))}</span>
                    <input type="checkbox" checked={on} disabled={!can} onChange={() => toggle(c)} className="w-5 h-5 accent-purple-600" />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => (selecting && can ? toggle(c) : onOpen(c))}
                  className={`flex-1 min-w-0 flex items-center gap-3 py-3 pr-3 text-left ${selecting ? '' : 'pl-3'}`}
                >
                  <ContactFace url={c.thumbUrl} initials={initials(c)} label={`Foto con ${contactName(c)}`} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold text-ink">{titleCaseName(contactName(c))}</span>
                    <span className="block text-[13px] text-ink-2">{contactLine(c)}</span>
                    {c.by && <span className="block text-[12px] text-ink-2">{c.by === 'tú' ? 'Lo agregaste tú' : `Lo agregó ${titleCaseName(c.by)}`}</span>}
                    {selecting && !can && <span className="block text-[12px] text-ink-2">No se puede mandar: {c.sendProblem}</span>}
                  </span>
                  <ContactBadge badge={contactBadge(c)} />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {rows.length < list.total && (
        <button
          type="button"
          onClick={loadMore}
          disabled={list.loading}
          className="w-full h-11 rounded-full text-[15px] font-medium text-accent hover:bg-field disabled:opacity-50"
        >
          {list.loading ? 'Cargando…' : `Ver más (${(list.total - rows.length).toLocaleString('es-CO')})`}
        </button>
      )}

      {selecting && marked.size > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-hairline px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:static sm:z-auto sm:border-0 sm:p-0 sm:bg-transparent">
          <div className="flex items-center gap-2 sm:bg-surface sm:rounded-card sm:shadow-card-sm sm:px-4 sm:py-3">
            <span className="flex-1 text-[14px] font-semibold text-ink">
              {marked.size.toLocaleString('es-CO')} {marked.size === 1 ? 'marcado' : 'marcados'}
            </span>
            <button type="button" onClick={() => setMarked(new Map())} className="min-h-11 px-3 text-[14px] font-medium text-ink-2">
              Quitar marcas
            </button>
            <button
              type="button"
              onClick={() => setSending([...marked.values()])}
              className="min-h-11 px-4 rounded-full bg-accent text-white text-[15px] font-semibold"
            >
              Mandar al admin
            </button>
          </div>
        </div>
      )}

      {sending && (
        <ContactSendSheet
          contacts={sending}
          onClose={() => setSending(null)}
          onSent={(text) => {
            setSending(null)
            stopSelecting()
            setNotice(text)
            onChanged()
          }}
        />
      )}
    </div>
  )
}
