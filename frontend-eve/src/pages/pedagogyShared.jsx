import { useState } from 'react'
import api from '../api/axios.js'
import { STATUS_LABELS, STATUS_BADGE_CLASSES, fullName, formatDate } from '../utils/pedagogyUtils.js'
import { shortDate } from '../utils/personPhotos.js'
import PhotoViewer from './PhotoViewer.jsx'
import { matchesWords, searchMatcher } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

export function StatusBadge({ status }) {
  if (!status) {
    return <span className="shrink-0 whitespace-nowrap text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Sin visitar</span>
  }
  return (
    <span className={`shrink-0 whitespace-nowrap text-xs px-2 py-0.5 rounded-full border font-medium ${STATUS_BADGE_CLASSES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

function yesNo(value) {
  return value === null ? 'No registrado' : value ? 'Sí' : 'No'
}

// Filtro por Coordinador con buscador — un desplegable en vez de una pared de
// chips, que se vuelve intratable apenas hay unas cuantas decenas de
// Coordinadores. Lo usan tanto el mapa de Líderes (PedagogyMap) como el panel
// de Admin (geocodificación / ubicación de Pedagogos).
export function CoordinatorFilter({ options, selected, onToggle, onClear }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const filtered = options.filter((o) => matchesWords(search, o.name))

  const summary =
    selected.length === 0
      ? 'Todos los Coordinadores'
      : selected.length === 1
        ? (options.find((o) => o.cedula === selected[0])?.name ?? '1 Coordinador')
        : `${selected.length} Coordinadores`

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-sm border border-gray-300 rounded px-3 py-1.5 bg-white hover:border-purple-400 text-gray-700"
      >
        {summary}
        <span className="text-gray-400 text-xs">▾</span>
      </button>

      {open && (
        <>
          {/* Leaflet pinta sus paneles/controles hasta z-index 1000 — sin superar
              eso, el mapa de abajo tapaba este desplegable. */}
          <div className="fixed inset-0 z-[1000]" onClick={() => setOpen(false)} />
          <div className="absolute z-[1001] mt-1 w-72 bg-white border border-gray-200 rounded-lg shadow-lg p-2">
            <input
              type="text"
              autoFocus
              placeholder="Buscar coordinador..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
            <div className="flex items-center justify-between mb-1 px-1">
              <span className="text-xs text-gray-400">{selected.length} seleccionados</span>
              {selected.length > 0 && (
                <button type="button" onClick={onClear} className="text-xs text-purple-600 hover:underline">
                  Ver todos
                </button>
              )}
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-gray-100">
              {filtered.length === 0 ? (
                <p className="text-sm text-gray-400 px-2 py-2">Nadie coincide</p>
              ) : (
                filtered.map((o) => (
                  <label key={o.cedula} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer hover:bg-gray-50 rounded">
                    <input
                      type="checkbox"
                      checked={selected.includes(o.cedula)}
                      onChange={() => onToggle(o.cedula)}
                      className="accent-purple-600 shrink-0"
                    />
                    <span className="text-gray-700 truncate">{titleCaseName(o.name)}</span>
                  </label>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// Buscador para ubicar a alguien puntual en un mapa con muchos marcadores —
// en vez de una lista completa (bolita por bolita) o un orden de visita que
// el Admin no necesita, escribe un nombre y elige de los que coincidan.
export function PersonSearchList({ items, selectedCedula, onSelect, placeholder = 'Buscar por nombre...' }) {
  const [search, setSearch] = useState('')
  const trimmed = search.trim()
  const match = searchMatcher(search)
  const matches = !match ? [] : items.filter((it) => match(it.name, it.cedula)).slice(0, 20)

  return (
    <div>
      <input
        type="text"
        placeholder={placeholder}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      {trimmed === '' ? (
        <p className="text-sm text-gray-400">Escribe un nombre para ubicarlo en el mapa.</p>
      ) : matches.length === 0 ? (
        <p className="text-sm text-gray-400">Nadie coincide.</p>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-1">
          {matches.map((it) => (
            <button
              key={it.cedula}
              onClick={() => onSelect(it.cedula)}
              className={`w-full text-left px-2 py-1.5 rounded text-sm transition-colors ${
                selectedCedula === it.cedula ? 'bg-green-50 text-green-800 font-medium' : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              {titleCaseName(it.name)}
              {it.subtitle && <span className="block text-xs text-gray-400 truncate">{it.subtitle}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Lista del historial de visitas de un líder — al hacer clic en una nota se
// abre un cuadro con todo el detalle, y las fotos se cargan solas (si en
// esa visita se subió alguna). La usan tanto el panel del Pedagogo como el
// de consulta del Admin, para no repetir esta pantalla dos veces.
export function NoteHistoryList({ notes, loading }) {
  const [openNote, setOpenNote] = useState(null)
  const [photoUrls, setPhotoUrls] = useState({})
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const [viewing, setViewing] = useState(null) // índice de la foto abierta en el visor

  async function openNoteDetail(note) {
    setOpenNote(note)

    const toFetch = []
    if (note.leaderPhotoPath && !photoUrls[`${note.id}-leader`]) toFetch.push('leader')
    if (note.housePhotoPath && !photoUrls[`${note.id}-house`]) toFetch.push('house')
    if (toFetch.length === 0) return

    setLoadingPhotos(true)
    try {
      const results = await Promise.all(
        toFetch.map((type) => api.get(`/pedagogy/notes/${note.id}/photo-url`, { params: { type } })),
      )
      setPhotoUrls((prev) => {
        const next = { ...prev }
        toFetch.forEach((type, i) => {
          next[`${note.id}-${type}`] = results[i].data.url
        })
        return next
      })
    } finally {
      setLoadingPhotos(false)
    }
  }

  // Las fotos de una visita, listas para el visor (con su leyenda).
  function notePhotos(note) {
    const when = `Visita del ${shortDate(note.createdAt)}`
    return [
      note.leaderPhotoPath && photoUrls[`${note.id}-leader`] && { url: photoUrls[`${note.id}-leader`], caption: `Líder · ${when}` },
      note.housePhotoPath && photoUrls[`${note.id}-house`] && { url: photoUrls[`${note.id}-house`], caption: `Casa · ${when}` },
    ].filter(Boolean)
  }

  if (loading) return <p className="text-sm text-gray-500">Cargando...</p>
  if (notes.length === 0) return <p className="text-sm text-gray-400">Todavía no hay visitas registradas a este líder.</p>

  return (
    <>
      <div className="space-y-2">
        {notes.map((note) => (
          <button
            key={note.id}
            onClick={() => openNoteDetail(note)}
            className="w-full text-left border border-gray-200 rounded p-3 hover:bg-gray-50"
          >
            <div className="flex items-center justify-between mb-1">
              <StatusBadge status={note.status} />
              <span className="text-xs text-gray-400">{formatDate(note.createdAt)}</span>
            </div>
            <p className="text-xs text-gray-500">
              Visitado por: {titleCaseName(fullName(note.reviewedByPerson))}
              {(note.leaderPhotoPath || note.housePhotoPath) && (
                <span className="text-gray-400"> · 📷 {note.leaderPhotoPath && note.housePhotoPath ? '2 fotos' : '1 foto'}</span>
              )}
            </p>
            {note.notes && <p className="text-sm text-gray-700 mt-1 truncate">{note.notes}</p>}
          </button>
        ))}
      </div>

      {openNote && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => {
            setOpenNote(null)
            setViewing(null)
          }}
        >
          <div
            className="bg-white rounded-lg p-4 max-w-lg w-full max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <StatusBadge status={openNote.status} />
              <span className="text-xs text-gray-400">{formatDate(openNote.createdAt)}</span>
            </div>
            <p className="text-sm text-gray-500 mb-3">Visitado por: {titleCaseName(fullName(openNote.reviewedByPerson))}</p>

            <div className="bg-gray-50 rounded-md p-3 mb-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Publicidad</span>
                <span className="text-gray-800 font-medium">{yesNo(openNote.hasPublicity)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">Dirección correcta</span>
                <span className="text-gray-800 font-medium text-right">
                  {openNote.addressUnknown ? 'No — no vive ahí' : yesNo(openNote.addressCorrect)}
                </span>
              </div>
              {openNote.addressCorrect === false && openNote.suggestedAddress && (
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Dirección nueva</span>
                  <span className="text-gray-800 font-medium text-right">
                    {openNote.suggestedAddress}
                    {openNote.suggestedNeighborhood && ` · Barrio ${openNote.suggestedNeighborhood}`}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">Teléfono correcto</span>
                <span className="text-gray-800 font-medium text-right">
                  {openNote.phoneUnknown ? 'No — no sabe el correcto' : yesNo(openNote.phoneCorrect)}
                </span>
              </div>
              {openNote.phoneCorrect === false && openNote.suggestedPhone && (
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Número nuevo</span>
                  <span className="text-gray-800 font-medium text-right">{openNote.suggestedPhone}</span>
                </div>
              )}
            </div>

            {openNote.notes && <p className="text-sm text-gray-700 mb-3">{openNote.notes}</p>}

            <p className="text-xs text-gray-500 mb-1">Fotos</p>
            {!openNote.leaderPhotoPath && !openNote.housePhotoPath ? (
              <p className="text-sm text-gray-400">No se subió ninguna foto en esta visita.</p>
            ) : loadingPhotos ? (
              <p className="text-sm text-gray-400">Cargando fotos...</p>
            ) : (
              <div className="flex gap-2">
                {notePhotos(openNote).map((photo, i) => (
                  <button key={photo.url} type="button" onClick={() => setViewing(i)} className="hover:opacity-80" title="Ver en grande">
                    <img src={photo.url} alt={photo.caption} className="w-32 h-32 object-cover rounded border border-gray-200" />
                  </button>
                ))}
              </div>
            )}
            {viewing !== null && (
              <PhotoViewer photos={notePhotos(openNote)} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
            )}

            <button
              onClick={() => {
                setOpenNote(null)
                setViewing(null)
              }}
              className="mt-4 text-sm text-purple-600 hover:underline"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </>
  )
}
