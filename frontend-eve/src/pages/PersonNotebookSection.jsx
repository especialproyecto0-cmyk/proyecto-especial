import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import NoteSheet from './NoteSheet.jsx'
import { remindStatus, shortDate } from '../utils/notebook.js'

// En la ficha, solo para el Visor: «Anotar», sus notas sobre esta persona
// (privadas) y a cuáles de sus reuniones fue o no llegó (ver Mi libreta).
export default function PersonNotebookSection({ cedula, name, role }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(null)

  const load = useCallback(() => {
    api
      .get(`/notebook/person/${encodeURIComponent(cedula)}`)
      .then((res) => {
        setData(res.data)
        setError('')
      })
      .catch(() => setError('No se pudieron cargar tus notas de esta persona.'))
  }, [cedula])

  useEffect(() => {
    load()
  }, [load])

  const notes = data?.notes ?? []
  const attended = data?.attended ?? []
  const missed = data?.missed ?? []

  return (
    <section aria-label="Mis notas y reuniones" className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[16px] font-semibold text-ink">Mis notas{data ? ` · ${notes.length}` : ''}</h3>
        <span className="text-[12px] text-ink-2">🔒 Solo las ves tú</span>
        <button
          type="button"
          onClick={() => setSheet({ person: { cedula, name, role } })}
          className="ml-auto min-h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
        >
          ✏️ Anotar
        </button>
      </div>

      {error && <p className="text-[14px] text-bad">{error}</p>}
      {data && notes.length === 0 && <p className="text-[14px] text-ink-2">Todavía no has anotado nada de esta persona.</p>}
      {notes.length > 0 && (
        <ul className="space-y-2">
          {notes.map((n) => {
            const remind = remindStatus(n)
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => setSheet({ note: n })}
                  className="w-full text-left rounded-card-sm bg-field px-3 py-2.5 hover:bg-hairline/40"
                >
                  <span className="block text-[14px] leading-snug text-ink whitespace-pre-line">{n.text}</span>
                  <span className="block text-[12px] text-ink-2 mt-1">
                    {shortDate(n.createdAt)}
                    {remind && (
                      <span className={`ml-2 font-semibold ${remind.tone === 'later' ? 'text-ink-2' : 'text-warn'}`}>{remind.text}</span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {data && (attended.length > 0 || missed.length > 0) && (
        <div className="pt-1 border-t border-hairline">
          <h3 className="text-[15px] font-semibold text-ink mt-2">
            Reuniones · {attended.length === 1 ? 'asistió a 1' : `asistió a ${attended.length}`}
          </h3>
          {attended.length > 0 && (
            <ul className="mt-1">
              {attended.map((m) => (
                <li key={m.id} className="flex items-center gap-2 min-h-9 text-[14px] text-ink">
                  <span aria-hidden="true" className="text-ok">
                    ✓
                  </span>
                  <span className="flex-1 min-w-0 truncate">{[m.name, m.place].filter(Boolean).join(' · ')}</span>
                  <span className="text-[12px] text-ink-2">{shortDate(m.startsAt)}</span>
                </li>
              ))}
            </ul>
          )}
          {missed.length > 0 && (
            <p className="text-[13px] text-ink-2 mt-1">
              Estaba en la lista pero no llegó: {missed.map((m) => `${m.place || m.name}, ${shortDate(m.startsAt)}`).join(' · ')}.
            </p>
          )}
        </div>
      )}

      {sheet && <NoteSheet {...sheet} overFicha onClose={() => setSheet(null)} onSaved={load} onDeleted={load} />}
    </section>
  )
}
