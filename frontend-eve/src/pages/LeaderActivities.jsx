import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import PhotoViewer from './PhotoViewer.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { WHO_TEXT, byText, deliveryCaption, registeredByText, whenText } from '../utils/activities.js'

// En la ficha: las Actividades del líder (punto 64): las que recibió, con su foto, y las abiertas
// que todavía le faltan. También sale para alguien que ya no es líder pero recibió alguna (sus
// entregas y fotos quedan con su cédula). Si no tiene ninguna, no se muestra. Desde el punto 87,
// también las del coordinador (las actividades para coordinadores: «Registrada» con su foto).
export default function LeaderActivities({ cedula }) {
  const has = useCampaignHas('activities')
  const [rows, setRows] = useState(null)
  const [viewer, setViewer] = useState(null)

  useEffect(() => {
    if (!has) return undefined
    let alive = true
    api
      .get(`/activities/leader/${encodeURIComponent(cedula)}`)
      .then((r) => alive && setRows(r.data ?? []))
      .catch(() => alive && setRows([]))
    return () => {
      alive = false
    }
  }, [cedula, has])

  if (!has || !rows || rows.length === 0) return null
  const photos = rows.filter((r) => r.photoUrl)
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-sm font-semibold text-gray-800 mb-2">Actividades</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 rounded-lg bg-gray-50 p-2.5">
            {r.thumbUrl && (
              <button
                type="button"
                onClick={() => setViewer(photos.findIndex((p) => p.id === r.id))}
                className="w-16 h-16 shrink-0 rounded-md overflow-hidden bg-gray-200"
                aria-label={`Ver la foto de «${r.name}»`}
              >
                <img src={r.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-gray-800">{r.name}</p>
                {r.delivered ? (
                  <span className="text-xs font-semibold text-green-800 bg-green-50 rounded px-2 py-0.5">
                    {r.target === 'coordinators' ? 'Registrada' : 'Entregada'}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-800 bg-amber-50 rounded px-2 py-0.5">Falta</span>
                )}
              </div>
              <p className="text-xs text-gray-600">
                {r.delivered
                  ? `${whenText(r.deliveredAt)} · ${
                      r.target === 'coordinators'
                        ? `la registró ${registeredByText(r.deliveredByName, r.deliveredByRole)}`
                        : `la entregó ${byText(r.deliveredByName, r.deliveredByRole)}`
                    }${r.open ? '' : ' · cerrada'}`
                  : r.target === 'coordinators'
                    ? 'Abierta · para coordinadores'
                    : `Abierta · la entregan ${WHO_TEXT[r.who].toLowerCase()}`}
              </p>
              {r.note && <p className="text-xs text-gray-700 italic">«{r.note}»</p>}
            </div>
          </li>
        ))}
      </ul>
      {viewer !== null && viewer >= 0 && (
        <PhotoViewer
          photos={photos.map((p) => ({
            url: p.photoUrl,
            caption: deliveryCaption({ activityName: p.name, byName: p.deliveredByName, byRole: p.deliveredByRole, at: p.deliveredAt, target: p.target }),
          }))}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  )
}
