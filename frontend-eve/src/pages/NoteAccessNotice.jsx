import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { shortDate, timeLabel } from '../utils/notebook.js'

// En «Mi libreta» del Visor: el Admin abrió sus notas con el código de
// seguridad (ver AdminNotebookPanel). Sale hasta que toca «Entendido».

const when = (at) => `${shortDate(at)}, ${timeLabel(at)}`

export default function NoteAccessNotice() {
  const [data, setData] = useState(null)

  useEffect(() => {
    api
      .get('/notebook/note-access')
      .then((res) => setData(res.data))
      .catch(() => {})
  }, [])

  if (!data || data.unseen === 0) return null
  const last = data.log[0]

  function seen() {
    setData({ ...data, unseen: 0 })
    api.post('/notebook/note-access/seen').catch(() => {})
  }

  return (
    <section
      role="status"
      aria-label="El Admin abrió tus notas"
      className="bg-surface rounded-card shadow-card-sm border border-warn/30 p-4 flex gap-3 items-start"
    >
      <span aria-hidden="true" className="w-9 h-9 shrink-0 rounded-card-sm bg-warn/10 flex items-center justify-center">
        🔓
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold text-ink">El Admin abrió tus notas</p>
        <p className="text-[14px] text-ink-2 mt-0.5">
          {last ? `${last.by[0].toUpperCase()}${last.by.slice(1)}: ${when(last.openedAt)}, con el código de seguridad. ` : ''}
          Solo pudo leerlas, por 15 minutos.
          {data.unseen > 1 ? ` Las abrieron ${data.unseen} veces desde la última vez que miraste.` : ''}
        </p>
        <button type="button" onClick={seen} className="mt-2 min-h-9 px-4 rounded-full bg-field text-[14px] font-semibold text-ink">
          Entendido
        </button>
      </div>
    </section>
  )
}

// «Quién vio mis notas»: todas las veces (las últimas 20), al final de las notas
export function NoteAccessHistory() {
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState(null)

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && !log)
      api
        .get('/notebook/note-access')
        .then((res) => setLog(res.data.log))
        .catch(() => setLog([]))
  }

  return (
    <div className="text-[13px]">
      <button type="button" onClick={toggle} aria-expanded={open} className="min-h-10 font-semibold text-accent">
        {open ? '▾' : '▸'} Quién vio mis notas
      </button>
      {open && (
        <div className="bg-surface rounded-card-sm shadow-card-sm px-4 py-3 space-y-1">
          {!log && <p className="text-ink-2">Cargando…</p>}
          {log && log.length === 0 && <p className="text-ink-2">Nadie más ha visto tus notas.</p>}
          {log?.map((a) => (
            <p key={a.id} className="flex gap-3">
              <span className="flex-1 text-ink">{a.by}</span>
              <span className="text-ink-2">{when(a.openedAt)}</span>
            </p>
          ))}
          <p className="pt-1 text-ink-2">
            El Admin solo ve cuántas notas tienes. Para leerlas necesita el código de seguridad, por 15 minutos.
          </p>
        </div>
      )}
    </div>
  )
}
