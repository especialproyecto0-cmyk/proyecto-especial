import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import { meetingStateText, shortDate } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PAGE = 20
const TONE = { ok: 'text-ok', bad: 'text-bad', next: 'text-accent' }

// «Ver las 20 reuniones» desde la ficha: Todas · Fue · No llegó · Próximas, de a
// 20 (las más nuevas primero). Cada una se abre para ver sus fotos.
export default function PersonMeetingsSheet({ cedula, name, counts, onOpenMeeting, onClose }) {
  const [filter, setFilter] = useState('all')
  const [state, setState] = useState({ rows: [], total: 0, counts: null, loading: true, error: '' })
  const [open, setOpen] = useState(null)

  const load = useCallback(
    (offset) => {
      setState((s) => ({ ...s, loading: true }))
      api
        .get(`/notebook/person/${encodeURIComponent(cedula)}/meetings`, { params: { filter, limit: PAGE, offset } })
        .then((res) =>
          setState((s) => ({
            rows: offset ? [...s.rows, ...res.data.rows] : res.data.rows,
            total: res.data.total,
            counts: res.data.counts,
            loading: false,
            error: '',
          })),
        )
        .catch(() => setState((s) => ({ ...s, loading: false, error: 'No se pudieron cargar las reuniones.' })))
    },
    [cedula, filter],
  )

  useEffect(() => {
    const timer = setTimeout(() => load(0), 0)
    return () => clearTimeout(timer)
  }, [load])

  const c = state.counts ?? { all: counts.total, went: counts.went, missed: counts.missed, next: counts.upcoming }
  const chips = [
    ['all', 'Todas', c.all],
    ['went', 'Fue', c.went],
    ['missed', 'No llegó', c.missed],
    ['next', 'Próximas', c.next],
  ]

  return (
    <Sheet
      title={`Las ${c.all.toLocaleString('es-CO')} reuniones de ${titleCaseName(name)}`}
      subtitle="Las más nuevas primero"
      onClose={onClose}
      overFicha
      wide
    >
      <div role="group" aria-label="Cuáles ver" className="flex gap-1.5 overflow-x-auto pb-1">
        {chips.map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`shrink-0 min-h-9 px-3 rounded-full border text-[13px] ${filter === key ? 'border-accent bg-accent text-white font-semibold' : 'border-hairline bg-surface text-ink'}`}
          >
            {label} · {n.toLocaleString('es-CO')}
          </button>
        ))}
      </div>
      {state.error && <p className="mt-2 text-[14px] text-bad">{state.error}</p>}
      {!state.loading && !state.error && state.rows.length === 0 && <p className="mt-3 text-[14px] text-ink-2">Ninguna con ese filtro.</p>}
      <ul className="mt-2 divide-y divide-hairline">
        {state.rows.map((m) => {
          const st = meetingStateText(m)
          const isOpen = open === m.id
          return (
            <li key={m.id} className="py-2">
              <div className="flex items-center gap-3">
                <span className="w-12 shrink-0 text-center text-[12px] text-ink-2 leading-tight">{shortDate(m.startsAt)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold text-ink truncate">{[m.name, m.place].filter(Boolean).join(' · ')}</span>
                  <span className={`block text-[12px] ${TONE[st.tone]}`}>{st.text}</span>
                </span>
                {m.photos > 0 && m.state === 'went' ? (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : m.id)}
                    className="shrink-0 min-h-9 px-2.5 rounded-full bg-field text-[12px] font-semibold text-ink"
                  >
                    📷 {m.photos}
                  </button>
                ) : null}
              </div>
              {isOpen && (
                <div className="mt-2 pl-[60px] space-y-1.5">
                  <MeetingPhotoStrip cedula={cedula} meeting={m} />
                  <button type="button" onClick={() => onOpenMeeting(m.id)} className="text-[13px] font-semibold text-accent">
                    Abrir la reunión
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {state.rows.length < state.total && (
        <button
          type="button"
          onClick={() => load(state.rows.length)}
          disabled={state.loading}
          className="mt-3 w-full min-h-11 rounded-card-sm bg-field text-[14px] font-semibold text-accent"
        >
          {state.loading ? 'Cargando…' : `Ver más (van ${state.rows.length} de ${state.total})`}
        </button>
      )}
    </Sheet>
  )
}

// Las fotos de una reunión (de a 30), para verlas en grande
function MeetingPhotoStrip({ cedula, meeting }) {
  const [photos, setPhotos] = useState(null)
  const [viewing, setViewing] = useState(null)
  useEffect(() => {
    let alive = true
    api
      .get(`/notebook/person/${encodeURIComponent(cedula)}/photos`, { params: { meeting: meeting.id, limit: 30 } })
      .then((res) => alive && setPhotos(res.data.rows))
      .catch(() => alive && setPhotos([]))
    return () => {
      alive = false
    }
  }, [cedula, meeting.id])
  if (photos === null) return <p className="text-[13px] text-ink-2">Cargando fotos…</p>
  if (photos.length === 0) return <p className="text-[13px] text-ink-2">Las fotos son de las reuniones a las que llegó.</p>
  return (
    <>
      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
        {photos.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setViewing(i)}
            aria-label={`Ver la foto ${i + 1} de ${meeting.name}`}
            className="aspect-square rounded-card-sm overflow-hidden bg-field"
          >
            {p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
          </button>
        ))}
      </div>
      {viewing !== null && (
        <PhotoViewer
          photos={photos.map((p) => ({
            url: p.url,
            caption: [meeting.name, meeting.place, shortDate(meeting.startsAt)].filter(Boolean).join(' · '),
          }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  )
}
