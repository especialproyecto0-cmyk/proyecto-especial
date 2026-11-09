import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { navigate } from '../hooks/useHashRoute.js'
import NoteSheet from './NoteSheet.jsx'
import PersonMeetingsSheet from './PersonMeetingsSheet.jsx'
import PersonNotesSheet from './PersonNotesSheet.jsx'
import PersonMeetingPhotos from './PersonMeetingPhotos.jsx'
import PersonLeadersAttendance from './PersonLeadersAttendance.jsx'
import { NOTEBOOK_CHANGED, attendedLine, meetingStateText, remindStatus, shortDate } from '../utils/notebook.js'

// En la ficha, solo para el Visor y solo con lo suyo (privado): «Anotar» y sus
// notas (primero lo pendiente), sus reuniones con esta persona (a cuántas fue,
// la tira de las últimas 12, la última y la próxima), las fotos de esas
// reuniones y, si es coordinador, cuáles de sus líderes van. Pensado para
// muchas: la ficha trae un resumen y lo demás se pide al abrirlo, de a poco.

const TONE = { ok: 'text-ok', bad: 'text-bad', next: 'text-accent' }
const SQUARE = {
  went: 'bg-ok text-white',
  missed: 'bg-bad/20 text-bad',
  next: 'border-2 border-dashed border-ink-2/60 text-ink-2',
}
const SQUARE_MARK = { went: '✓', missed: '×', next: '' }
const SQUARE_WORD = { went: 'fue', missed: 'no llegó', next: 'próxima' }

const openMeeting = (id) => navigate({ path: ['libreta'], query: { reunion: String(id) } })

export default function PersonNotebookSection({ cedula, name, role }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(null)

  const load = useCallback(() => {
    api
      .get(`/notebook/person/${encodeURIComponent(cedula)}/summary`)
      .then((res) => {
        setData(res.data)
        setError('')
      })
      .catch(() =>
        setError(navigator.onLine === false ? 'Sin señal: tus notas y reuniones se ven con conexión.' : 'No se pudieron cargar tus notas de esta persona.'),
      )
  }, [cedula])

  useEffect(() => {
    load()
  }, [load])

  const notes = data?.notes
  const meetings = data?.meetings
  const line = meetings ? attendedLine(meetings) : null

  function changed() {
    load()
    window.dispatchEvent(new Event(NOTEBOOK_CHANGED))
  }

  return (
    <section aria-label="Mis notas y reuniones" className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="text-[16px] font-semibold text-ink">Mis notas{notes ? ` · ${notes.total}` : ''}</h3>
          <span className="text-[12px] text-ink-2" title="El Admin solo ve cuántas son; para leerlas necesita el código de seguridad, y tú te enteras">
            🔒 Privadas
          </span>
          <button
            type="button"
            onClick={() => setSheet({ kind: 'note', props: { person: { cedula, name, role } } })}
            className="ml-auto min-h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
          >
            ✏️ Anotar
          </button>
        </div>
        {error && <p className="text-[14px] text-bad">{error}</p>}
        {notes && notes.total === 0 && <p className="text-[14px] text-ink-2">Todavía no has anotado nada de esta persona.</p>}
        {notes && notes.total > 0 && (
          <ul className="space-y-2">
            {[...notes.pending, ...notes.latest].map((n) => {
              const remind = remindStatus(n)
              const pendingNote = notes.pending.some((p) => p.id === n.id)
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => setSheet({ kind: 'note', props: { note: n } })}
                    className={`w-full text-left rounded-card-sm px-3 py-2.5 ${pendingNote ? 'bg-warn/10 hover:bg-warn/15' : 'bg-field hover:bg-hairline/40'}`}
                  >
                    <span className="block text-[14px] leading-snug text-ink whitespace-pre-line line-clamp-4">{n.text}</span>
                    <span className="block text-[12px] text-ink-2 mt-1">
                      {shortDate(n.createdAt)}
                      {remind && <span className={`ml-2 font-semibold ${remind.tone === 'later' ? 'text-ink-2' : 'text-warn'}`}>{remind.text}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {notes && notes.total > notes.pending.length + notes.latest.length && (
          <button type="button" onClick={() => setSheet({ kind: 'notes' })} className="min-h-10 text-[14px] font-semibold text-accent">
            Ver las {notes.total.toLocaleString('es-CO')} notas
          </button>
        )}
      </div>

      {meetings && meetings.total > 0 && (
        <div className="bg-surface rounded-card shadow-card-sm p-4 space-y-3" aria-label="Mis reuniones con esta persona" role="group">
          <h3 className="text-[16px] font-semibold text-ink">Mis reuniones</h3>
          {line ? (
            <p className="flex items-baseline gap-2 flex-wrap">
              <span className="font-display text-[26px] font-bold tracking-title text-ink tabular-nums">
                {line.went} de {line.done}
              </span>
              <span className="text-[14px] text-ink-2">
                fue · <strong className="text-ink">{line.pct} %</strong>
                {meetings.upcoming > 0 ? ` · ${meetings.upcoming} ${meetings.upcoming === 1 ? 'próxima' : 'próximas'}` : ''}
              </span>
            </p>
          ) : (
            <p className="text-[14px] text-ink">
              Está en la lista de {meetings.upcoming === 1 ? '1 reunión próxima' : `${meetings.upcoming} reuniones próximas`}.
            </p>
          )}

          <div className="space-y-1.5">
            <div className="flex gap-[5px] flex-wrap" role="list" aria-label="Las últimas reuniones, de la más vieja a la más nueva">
              {meetings.strip.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="listitem"
                  onClick={() => openMeeting(m.id)}
                  title={`${m.name} · ${shortDate(m.startsAt)}`}
                  aria-label={`${m.name}, ${shortDate(m.startsAt)}: ${SQUARE_WORD[m.state]}`}
                  className={`w-6 h-6 rounded-[5px] text-[12px] font-bold flex items-center justify-center ${SQUARE[m.state]}`}
                >
                  {SQUARE_MARK[m.state]}
                </button>
              ))}
            </div>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-2">
              <span>
                <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm bg-ok align-middle mr-1" />
                Fue
              </span>
              <span>
                <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm bg-bad/20 align-middle mr-1" />
                No llegó
              </span>
              <span>
                <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm border border-dashed border-ink-2 align-middle mr-1" />
                Próxima
              </span>
              <span className="ml-auto">{meetings.total > meetings.strip.length ? `Las últimas ${meetings.strip.length}` : ''}</span>
            </p>
          </div>

          {(meetings.last || meetings.next) && (
            <div className="grid grid-cols-2 gap-2 text-[13px]">
              <div className="rounded-card-sm bg-field px-3 py-2">
                <span className="block text-ink-2">Última vez</span>
                <span className="block font-semibold text-ink truncate">
                  {meetings.last ? [shortDate(meetings.last.startsAt), meetings.last.place || meetings.last.name].join(' · ') : '—'}
                </span>
              </div>
              <div className="rounded-card-sm bg-field px-3 py-2">
                <span className="block text-ink-2">Próxima</span>
                <span className="block font-semibold text-ink truncate">
                  {meetings.next ? [shortDate(meetings.next.startsAt), meetings.next.place || meetings.next.name].join(' · ') : '—'}
                </span>
              </div>
            </div>
          )}

          <ul className="divide-y divide-hairline">
            {meetings.recent.map((m) => {
              const st = meetingStateText(m)
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => openMeeting(m.id)} className="w-full flex items-center gap-3 py-2 text-left hover:bg-field/60">
                    <span className="w-12 shrink-0 text-center text-[12px] text-ink-2 leading-tight">{shortDate(m.startsAt)}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold text-ink truncate">{[m.name, m.place].filter(Boolean).join(' · ')}</span>
                      <span className={`block text-[12px] ${TONE[st.tone]}`}>{st.text}</span>
                    </span>
                    {m.photos > 0 && <span className="shrink-0 text-[12px] text-ink-2">📷 {m.photos}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
          {meetings.total > meetings.recent.length && (
            <button
              type="button"
              onClick={() => setSheet({ kind: 'meetings' })}
              className="w-full min-h-11 rounded-full border border-accent text-accent text-[14px] font-semibold"
            >
              Ver las {meetings.total.toLocaleString('es-CO')} reuniones
            </button>
          )}
        </div>
      )}

      {data?.photos?.total > 0 && <PersonMeetingPhotos cedula={cedula} total={data.photos.total} />}

      {data?.leaders && <PersonLeadersAttendance cedula={cedula} summary={data.leaders} />}

      {sheet?.kind === 'note' && <NoteSheet {...sheet.props} overFicha onClose={() => setSheet(null)} onSaved={changed} onDeleted={changed} />}
      {sheet?.kind === 'notes' && (
        <PersonNotesSheet
          cedula={cedula}
          name={name}
          onOpen={(n) => setSheet({ kind: 'note', props: { note: n } })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'meetings' && (
        <PersonMeetingsSheet cedula={cedula} name={name} counts={meetings} onOpenMeeting={openMeeting} onClose={() => setSheet(null)} />
      )}
    </section>
  )
}
