import { useCallback, useState } from 'react'
import api from '../api/axios.js'
import PhotoViewer from './PhotoViewer.jsx'
import { shortDate } from '../utils/notebook.js'

const PAGE = 30

// «📷 Fotos de sus reuniones» en la ficha: plegado (no hace lenta la ficha). Al
// abrirlo, las fotos de las reuniones a las que fue, agrupadas por reunión, de a
// 30 miniaturas; tocar una la abre en grande y se pasa con las flechas o
// deslizando. Solo se firman las fotos de lo que se ve.
export default function PersonMeetingPhotos({ cedula, total }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ rows: [], total, loading: false, error: '' })
  const [viewing, setViewing] = useState(null)

  const load = useCallback(
    (offset) => {
      setState((s) => ({ ...s, loading: true }))
      api
        .get(`/notebook/person/${encodeURIComponent(cedula)}/photos`, { params: { limit: PAGE, offset } })
        .then((res) =>
          setState((s) => ({
            rows: offset ? [...s.rows, ...res.data.rows] : res.data.rows,
            total: res.data.total,
            loading: false,
            error: '',
          })),
        )
        .catch(() => setState((s) => ({ ...s, loading: false, error: 'No se pudieron cargar las fotos.' })))
    },
    [cedula],
  )

  function toggle() {
    if (!open && state.rows.length === 0) load(0)
    setOpen(!open)
  }

  // Agrupadas por reunión, en el orden en que llegan (las más nuevas primero)
  const groups = []
  state.rows.forEach((p, i) => {
    const last = groups[groups.length - 1]
    if (last && last.meetingId === p.meetingId) last.photos.push({ ...p, i })
    else
      groups.push({
        meetingId: p.meetingId,
        title: [p.name, p.place].filter(Boolean).join(' · '),
        startsAt: p.startsAt,
        photos: [{ ...p, i }],
      })
  })

  return (
    <div className="bg-surface rounded-card shadow-card-sm px-4" role="group" aria-label="Fotos de sus reuniones">
      <button type="button" aria-expanded={open} onClick={toggle} className="w-full min-h-[52px] flex items-center gap-2 text-left">
        <span aria-hidden="true">📷</span>
        <span className="flex-1 text-[15px] font-semibold text-ink">Fotos de sus reuniones · {state.total.toLocaleString('es-CO')}</span>
        <span className="text-[13px] font-semibold text-accent">{open ? 'Plegar' : 'Ver'}</span>
      </button>
      {open && (
        <div className="pb-4 space-y-3">
          <p className="text-[12px] text-ink-2">De las reuniones a las que fue. Toca una para verla en grande y pasar a la siguiente.</p>
          {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
          {groups.map((g) => (
            <div key={`${g.meetingId}-${g.photos[0].i}`} className="space-y-1.5">
              <p className="text-[13px] font-semibold text-ink">
                {g.title} <span className="font-normal text-ink-2">· {shortDate(g.startsAt)}</span>
              </p>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                {g.photos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setViewing(p.i)}
                    aria-label={`Ver la foto de ${g.title}`}
                    className="aspect-square rounded-card-sm overflow-hidden bg-field"
                  >
                    {p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {state.loading && <p className="text-[13px] text-ink-2">Cargando fotos…</p>}
          {!state.loading && state.rows.length < state.total && (
            <button
              type="button"
              onClick={() => load(state.rows.length)}
              className="w-full min-h-11 rounded-card-sm bg-field text-[14px] font-semibold text-accent"
            >
              Ver más fotos (van {state.rows.length} de {state.total})
            </button>
          )}
        </div>
      )}
      {viewing !== null && state.rows[viewing] && (
        <PhotoViewer
          photos={state.rows.map((p) => ({ url: p.url, caption: [p.name, p.place, shortDate(p.startsAt)].filter(Boolean).join(' · ') }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}
