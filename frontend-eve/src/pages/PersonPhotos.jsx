import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import PhotoViewer from './PhotoViewer.jsx'
import PhotoThumb from './PhotoThumb.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { groupPersonPhotos, photoCaption } from '../utils/personPhotos.js'

// En la ficha: "📷 Fotos (5)", plegado por defecto. Al abrirlo, las fotos de
// esa cédula agrupadas (foto del afiliado, visitas de Pedagogía, rondas de
// Afiliados); tocar una la abre en el visor. Si no hay fotos, no aparece. Una
// campaña sin fotos ni pedagogía (Edil) ni siquiera las pide.
function PersonPhotos({ cedula }) {
  const hasPhotos = useCampaignHas('photos')
  const hasPedagogy = useCampaignHas('pedagogy')
  const enabled = hasPhotos || hasPedagogy
  const [loaded, setLoaded] = useState({ cedula: null, photos: [] })
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    api
      .get(`/lookup/person/${cedula}/photos`)
      .then((res) => !cancelled && setLoaded({ cedula, photos: res.data }))
      .catch(() => !cancelled && setLoaded({ cedula, photos: [] }))
    return () => {
      cancelled = true
    }
  }, [cedula, enabled])

  const photos = loaded.cedula === cedula ? loaded.photos : []
  if (!enabled || photos.length === 0) return null
  const groups = groupPersonPhotos(photos)

  return (
    <div className="bg-white border border-gray-200 rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-gray-800 hover:bg-gray-50 rounded-xl"
      >
        <span>📷 Fotos ({photos.length})</span>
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
