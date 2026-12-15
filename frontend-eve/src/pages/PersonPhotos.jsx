import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import PhotoViewer from './PhotoViewer.jsx'
import PhotoThumb from './PhotoThumb.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { groupPersonPhotos, meetingPhoto, photoCaption } from '../utils/personPhotos.js'

const MEETING_PAGE = 24

// En la ficha: "📷 Fotos (5)", plegado por defecto. Al abrirlo, las fotos de
// esa cédula agrupadas (foto del afiliado, visitas de Pedagogía, rondas de
// Afiliados); tocar una la abre en el visor. Si no hay fotos, no aparece. Una
// campaña sin fotos ni pedagogía (Edil) ni siquiera las pide.
// meetingPhotosPath: el Admin y el Visor ven también las fotos de las reuniones
// de la libreta a las que llegó («Reuniones a las que fue»), de a 24 (pueden ser
// cientos con los meses): «Ver más» trae las siguientes.
function PersonPhotos({ cedula, meetingPhotosPath = null }) {
  const hasPhotos = useCampaignHas('photos')
  const hasPedagogy = useCampaignHas('pedagogy')
  const enabled = hasPhotos || hasPedagogy
  const [loaded, setLoaded] = useState({ cedula: null, photos: [] })
  const [meetings, setMeetings] = useState({ path: null, rows: [], total: 0, loading: false })
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    api
      .get(`/lookup/person/${encodeURIComponent(cedula)}/photos`)
      .then((res) => !cancelled && setLoaded({ cedula, photos: res.data }))
      .catch(() => !cancelled && setLoaded({ cedula, photos: [] }))
    return () => {
      cancelled = true
    }
  }, [cedula, enabled])

  useEffect(() => {
    if (!meetingPhotosPath) return
    let cancelled = false
    api
      .get(meetingPhotosPath, { params: { limit: MEETING_PAGE, offset: 0 } })
      .then((res) => !cancelled && setMeetings({ path: meetingPhotosPath, rows: res.data.rows, total: res.data.total, loading: false }))
      .catch(() => !cancelled && setMeetings({ path: meetingPhotosPath, rows: [], total: 0, loading: false }))
    return () => {
      cancelled = true
    }
  }, [meetingPhotosPath])

  function moreMeetings() {
    setMeetings((m) => ({ ...m, loading: true }))
    api
      .get(meetingPhotosPath, { params: { limit: MEETING_PAGE, offset: meetings.rows.length } })
      .then((res) => setMeetings((m) => ({ ...m, rows: [...m.rows, ...res.data.rows], total: res.data.total, loading: false })))
      .catch(() => setMeetings((m) => ({ ...m, loading: false })))
  }

  const ownPhotos = enabled && loaded.cedula === cedula ? loaded.photos : []
  const meetingRows = meetingPhotosPath && meetings.path === meetingPhotosPath ? meetings.rows : []
  const meetingTotal = meetingRows.length > 0 ? meetings.total : 0
  const photos = [...ownPhotos, ...meetingRows.map(meetingPhoto)]
  if (photos.length === 0) return null
  const groups = groupPersonPhotos(photos)

  return (
    <div className="bg-white border border-gray-200 rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50 rounded-xl"
      >
        <span>📷 Fotos ({ownPhotos.length + meetingTotal})</span>
        <span className={`text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          {groups.map((g) => (
            <div key={g.id}>
              <p className="text-xs font-medium text-gray-500 mb-1.5">{g.title}</p>
              <div className="flex flex-wrap gap-2">
                {g.items.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setViewing(p.index)}
                    title={p.caption}
                    className="w-20 text-left hover:opacity-80"
                  >
                    <PhotoThumb
                      thumbUrl={p.thumbUrl}
                      url={p.url}
                      alt={p.caption}
                      className="w-20 h-20 object-cover rounded border border-gray-200"
                    />
                    <span className="block text-[11px] text-gray-500 leading-tight mt-0.5">{p.label}</span>
                  </button>
                ))}
              </div>
              {g.id === 'meetings' && meetingRows.length < meetingTotal && (
                <button
                  type="button"
                  onClick={moreMeetings}
                  disabled={meetings.loading}
                  className="mt-2 min-h-9 px-3 rounded-full border border-gray-300 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  {meetings.loading ? 'Cargando…' : `Ver más (van ${meetingRows.length} de ${meetingTotal})`}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {viewing !== null && (
        <PhotoViewer
          photos={photos.map((p) => ({ url: p.url, caption: photoCaption(p) }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

export default PersonPhotos
