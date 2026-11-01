import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import PhotoViewer from './PhotoViewer.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// En la ficha del coordinador: «📷 Fotos de sus líderes», plegado (no hace
// lenta la ficha). Al abrirlo, la foto de cada líder con su nombre y celular;
// tocar una la abre en grande y con las flechas (o deslizando) se pasa al
// siguiente: para repasar las caras antes o durante una reunión. «Imprimir
// hoja de fotos» arma un PDF con todas (ver utils/leaderPhotosPdf.js).
// matches(leader): el buscador de líderes de la ficha también filtra aquí.

const BATCH = 30

const initials = (name) =>
  String(name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()

async function imageSize(dataUrl) {
  const img = new Image()
  img.src = dataUrl
  await img.decode()
  return { dataUrl, width: img.naturalWidth, height: img.naturalHeight }
}

export default function LeaderPhotos({ cedula, coordinatorName, count, matches = () => true }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [viewing, setViewing] = useState(null)
  const [printing, setPrinting] = useState(null) // { done, total }

  useEffect(() => {
    if (!open || data) return undefined
    let alive = true
    api
      .get(`/person-photos/leaders-of/${encodeURIComponent(cedula)}`)
      .then((res) => alive && setData(res.data))
      .catch((err) => alive && setError(err.response?.data?.message || 'No se pudieron cargar las fotos. Revisa la conexión.'))
    return () => {
      alive = false
    }
  }, [open, data, cedula])

  const list = (data?.leaders ?? []).filter(matches)
  const withPhoto = list.filter((l) => l.photo)
  const photos = withPhoto.map((l) => ({
    url: l.photo.url,
    caption: `${titleCaseName(l.name)} · CC ${l.cedula}${l.phone ? ` · ${l.phone}` : ''}`,
  }))
  const missing = data ? data.total - data.withPhoto : 0

  async function print() {
    if (printing || list.length === 0) return
    setError('')
    const ask = withPhoto.map((l) => l.cedula)
    const images = new Map()
    try {
      setPrinting({ done: 0, total: ask.length })
      for (let i = 0; i < ask.length; i += BATCH) {
        const res = await api.post('/person-photos/batch/images', { cedulas: ask.slice(i, i + BATCH) })
        for (const r of res.data.images) if (r.image) images.set(r.cedula, await imageSize(r.image).catch(() => null))
        setPrinting({ done: Math.min(ask.length, i + BATCH), total: ask.length })
      }
      const { printLeaderPhotos } = await import('../utils/leaderPhotosPdf.js')
      printLeaderPhotos(
        coordinatorName,
        list.map((l) => ({ cedula: l.cedula, name: l.name, phone: l.phone, image: images.get(l.cedula) ?? null })),
      )
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo preparar la hoja de fotos. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setPrinting(null)
    }
  }

  return (
    <div className="mb-4 border border-gray-200 rounded-lg">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-11 flex items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-gray-800 hover:bg-gray-50 rounded-lg"
      >
        <span>
          📷 Fotos de sus líderes ({count}){data && missing > 0 && <span className="font-normal text-gray-500"> · {missing} sin foto</span>}
        </span>
        <span aria-hidden="true" className="text-gray-400">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div className="px-3 pb-3">
          {!data && !error && <p className="text-sm text-gray-500 py-2">Cargando las fotos…</p>}
          {error && <p className="text-sm text-red-600 py-2">{error}</p>}
          {data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                <p className="text-xs text-gray-500">Toca una foto para verla grande y pasar a la siguiente.</p>
                <button
                  type="button"
                  onClick={print}
                  disabled={!!printing || list.length === 0}
                  className="min-h-10 text-xs text-gray-700 border border-gray-300 rounded px-3 py-1.5 hover:bg-gray-100 disabled:opacity-50"
                >
                  {printing ? `Preparando ${printing.done} de ${printing.total}…` : '🖨 Imprimir hoja de fotos'}
                </button>
              </div>
              {list.length === 0 ? (
                <p className="text-sm text-gray-400 py-2">{data.total === 0 ? 'Todavía no tiene líderes.' : 'Ningún líder coincide.'}</p>
              ) : (
                <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {list.map((l) => {
                    const index = withPhoto.indexOf(l)
                    return (
                      <li key={l.cedula} className="min-w-0">
                        {l.photo ? (
                          <button
                            type="button"
                            onClick={() => setViewing(index)}
                            aria-label={`Ver la foto de ${titleCaseName(l.name)}`}
                            className="block w-full"
                          >
                            <img
                              src={l.photo.thumbUrl ?? l.photo.url}
                              alt=""
                              loading="lazy"
                              className="w-full aspect-[4/5] object-cover rounded-lg bg-gray-100 border border-gray-200"
                            />
                          </button>
                        ) : (
                          <div className="w-full aspect-[4/5] rounded-lg bg-gray-100 border border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400">
                            <span className="text-2xl font-semibold">{initials(l.name)}</span>
                            <span className="text-xs mt-1">Sin foto</span>
                          </div>
                        )}
                        <p className="text-sm font-medium text-gray-800 mt-1 leading-tight break-words">{titleCaseName(l.name)}</p>
                        <p className="text-xs text-gray-500">{l.phone || `CC ${l.cedula}`}</p>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      )}
      {viewing !== null && photos[viewing] && (
        <PhotoViewer photos={photos} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
      )}
    </div>
  )
}
