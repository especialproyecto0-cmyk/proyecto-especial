import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import { navigate } from '../hooks/useHashRoute.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { attendedLine, shortDate } from '../utils/notebook.js'
import { askToOpenNotes, closeNotes } from '../utils/visorNotes.js'
import { NoteCard } from './AdminNotebookPanel.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// En la ficha, para el Admin: las reuniones del Visor con esta persona (solo
// para mirar) y cuántas notas tiene de ella. Las notas se leen con el código de
// seguridad (15 minutos, y el Visor se entera). Un bloque por Visor que tenga algo.

const SQUARE = {
  went: 'bg-ok text-white',
  missed: 'bg-bad/20 text-bad',
  next: 'border-2 border-dashed border-ink-2/60 text-ink-2',
}
const SQUARE_MARK = { went: '✓', missed: '×', next: '' }
const SQUARE_WORD = { went: 'fue', missed: 'no llegó', next: 'próxima' }

const openMeeting = (visorId, id) => navigate({ path: ['libreta-visor'], query: { visor: String(visorId), reunion: String(id) } })

export default function AdminPersonNotebook({ cedula, name }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    api
      .get(`/notebook-admin/person/${encodeURIComponent(cedula)}/summary`)
      .then((res) => setData(res.data))
      .catch(() => setData({ visors: [] }))
  }, [cedula])

  if (!data || data.visors.length === 0) return null
  const several = data.visors.length > 1
  return (
    <section aria-label="Libreta del Visor" className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      {data.visors.map((block) => (
        <VisorBlock key={block.visor.id} block={block} cedula={cedula} name={name} several={several} />
      ))}
    </section>
  )
}

function VisorBlock({ block, cedula, name, several }) {
  const { visor, meetings, notes } = block
  const line = meetings.total > 0 ? attendedLine(meetings) : null
  const of = several ? ` de ${titleCaseName(visor.name)}` : ' del Visor'

  return (
    <>
      {meetings.total > 0 && (
        <div role="group" aria-label={`Reuniones${of}`} className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
          <div className="flex items-baseline gap-2">
            <h3 className="text-[16px] font-semibold text-ink">Reuniones{of}</h3>
            <span className="ml-auto text-[12px] text-ink-2">Solo para mirar</span>
          </div>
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
          <div className="flex gap-[5px] flex-wrap" role="list" aria-label="Las últimas reuniones, de la más vieja a la más nueva">
            {meetings.strip.map((m) => (
              <button
                key={m.id}
                type="button"
                role="listitem"
                onClick={() => openMeeting(visor.id, m.id)}
                title={`${m.name} · ${shortDate(m.startsAt)}`}
                aria-label={`${m.name}, ${shortDate(m.startsAt)}: ${SQUARE_WORD[m.state]}`}
                className={`w-6 h-6 rounded-[5px] text-[12px] font-bold flex items-center justify-center ${SQUARE[m.state]}`}
              >
                {SQUARE_MARK[m.state]}
              </button>
            ))}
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
        </div>
      )}
      {notes.total > 0 && (
        <PersonNotes visor={visor} cedula={cedula} name={name} total={notes.total} initialOpen={block.open} several={several} />
      )}
    </>
  )
}

function PersonNotes({ visor, cedula, name, total, initialOpen, several }) {
  const [isOpen, setOpen] = useState(Boolean(initialOpen))
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(() => {
    api
      .get(`/notebook-admin/${visor.id}/person/${encodeURIComponent(cedula)}/notes`, { params: { limit: 50 } })
      .then((res) => {
        setRows(res.data)
        setError('')
      })
      .catch((err) => {
        if (err?.response?.status === 403) setOpen(false)
        else setError('No se pudieron cargar las notas.')
      })
  }, [visor.id, cedula])

  useEffect(() => {
    if (isOpen) load()
  }, [isOpen, load])

  async function openNotes() {
    const result = await askToOpenNotes(confirm, { visorId: visor.id, visorName: visor.name, total, person: name, overFicha: true })
    if (result) setOpen(true)
  }

  async function close() {
    await closeNotes(visor.id)
    setOpen(false)
  }

  const who = several ? visor.name : 'El Visor'
  return (
    <div
      role="group"
      aria-label={`Notas${several ? ` de ${visor.name}` : ' del Visor'}`}
      className="bg-surface rounded-card shadow-card-sm p-4 space-y-3"
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span aria-hidden="true" className="w-9 h-9 shrink-0 rounded-card-sm bg-field flex items-center justify-center">
          🔒
        </span>
        <div className="flex-1 min-w-[180px]">
          <p className="text-[15px] font-semibold text-ink">
            {who} tiene {total === 1 ? '1 nota' : `${total.toLocaleString('es-CO')} notas`} de esta persona
          </p>
          <p className="text-[13px] text-ink-2">
            {isOpen
              ? 'Abiertas en este equipo hasta que cierres sesión · solo para leer'
              : 'Son privadas. Se leen con el código de seguridad.'}
          </p>
        </div>
        {isOpen ? (
          <button
            type="button"
            onClick={close}
            className="shrink-0 min-h-10 px-4 rounded-full border border-hairline text-[14px] font-semibold text-ink"
          >
            Cerrar las notas
          </button>
        ) : (
          <button
            type="button"
            onClick={openNotes}
            className="shrink-0 min-h-10 px-4 rounded-full border border-accent text-accent text-[14px] font-semibold"
          >
            Ver con el código
          </button>
        )}
      </div>
      {isOpen && error && <p className="text-[14px] text-bad">{error}</p>}
      {isOpen && rows && (
        <ul className="space-y-2">
          {rows.rows.map((note) => (
            <NoteCard key={note.id} note={note} />
          ))}
          {rows.total > rows.rows.length && (
            <li className="text-[13px] text-ink-2">
              Van las {rows.rows.length} más nuevas de {rows.total.toLocaleString('es-CO')}. Las demás están en «Libreta del Visor».
            </li>
          )}
        </ul>
      )}
      {confirmDialog}
    </div>
  )
}
