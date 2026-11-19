import { useEffect, useId, useMemo, useState } from 'react'
import api from '../api/axios.js'
import PersonLink from './PersonLink.jsx'
import { Switch } from './PlatformDiscreet.jsx'
import { showError } from '../utils/notice.js'
import { sinceText } from '../utils/sinceText.js'
import { coveredText, directionsUrl, groupAffiliates, placeWhere } from '../utils/mapPlaces.js'

// La ficha de un puesto en el Mapa de planeación (punto 55), en vez del globo: cómo
// llegar, el Excel del puesto, «Cubierto» con quién y cuándo, votantes y cobertura,
// fotos, la nota del puesto y los afiliados que votan ahí, por coordinador y líder.
// En el computador va en el panel de la izquierda; en el celular, a pantalla completa.
// canCover: Admin, supervisor y coordinador marcan «Cubierto» y escriben la nota; el
// visor y el líder solo miran (como siempre).

const LEADER_PREVIEW = 5
const NOTE_MAX = 500

export default function MapPlaceSheet({ place, params, color, canCover, hasPhotos, onClose, onCovered, onNote }) {
  const [busy, setBusy] = useState(false)
  const [preparing, setPreparing] = useState(false)
  async function toggleCovered(next) {
    setBusy(true)
    try {
      const res = await api.patch(`/map/voting-places/${encodeURIComponent(place.key)}/covered`, { covered: next })
      onCovered(place.key, res.data)
    } catch (err) {
      showError('No se pudo cambiar «Cubierto»', err)
    } finally {
      setBusy(false)
    }
  }

  async function downloadExcel() {
    setPreparing(true)
    try {
      const res = await api.get('/map/export.xlsx', { params: { ...params, placeKey: place.key }, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'afiliados-del-puesto.xlsx'
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el Excel del puesto', err)
    } finally {
      setPreparing(false)
    }
  }

  const who = coveredText(place)
  const where = placeWhere(place)
  return (
    <section
      aria-label={`Puesto ${place.name}`}
      className="fixed inset-0 z-[1050] overflow-y-auto bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:static md:z-auto md:overflow-visible md:rounded-lg md:shadow md:p-4"
    >
      <button
        type="button"
        onClick={onClose}
        className="mb-3 -ml-1 inline-flex min-h-11 items-center gap-1 px-1 text-sm font-semibold text-blue-700 hover:underline"
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
        <span className="md:hidden">Volver</span>
        <span className="hidden md:inline">Volver a la lista</span>
      </button>

      <div className="space-y-1">
        <h3 className="flex items-start gap-2 text-xl font-bold text-gray-900 leading-tight">
          {/* El mismo color del círculo en el mapa */}
          {color && <span aria-hidden="true" className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />}
          <span>{place.name}</span>
        </h3>
        {where && <p className="text-sm text-gray-600">{where}</p>}
        {place.precision === 'calle' && <p className="text-xs text-amber-700">Ubicación aproximada: solo se encontró la calle</p>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={directionsUrl(place)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
        >
          Cómo llegar
        </a>
        {!place.empty && (
          <button
            type="button"
            onClick={downloadExcel}
            disabled={preparing}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:text-gray-500"
          >
            {preparing ? 'Preparando…' : 'Excel del puesto'}
          </button>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3 rounded-lg border border-gray-200 p-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{canCover ? 'Cubierto' : place.covered ? 'Cubierto' : 'Sin cubrir'}</p>
          {who && <p className="text-xs text-gray-600">{who}</p>}
        </div>
        {canCover && <Switch checked={place.covered} onChange={toggleCovered} disabled={busy} label={`Cubierto: ${place.name}`} />}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="afiliados" value={place.count.toLocaleString('es-CO')} className="text-purple-700" />
        <Stat label="votantes" value={place.registeredVoters ? place.registeredVoters.toLocaleString('es-CO') : '—'} />
        <Stat label="cobertura" value={place.registeredVoters ? `${place.coveragePercent} %` : '—'} />
      </dl>

      {hasPhotos && place.count > 0 && <PhotoBar place={place} />}

      <PlaceNote key={place.key} place={place} canEdit={canCover} onNote={onNote} />

      <section aria-label="Afiliados que votan aquí" className="mt-5">
        <h4 className="text-base font-bold text-gray-900">Afiliados que votan aquí</h4>
        {place.empty ? (
          <p className="mt-1 text-sm text-gray-600">Todavía no hay afiliados que voten aquí.</p>
        ) : (
          <PlaceAffiliates key={`${place.key}-${JSON.stringify(params)}`} place={place} params={params} />
        )}
      </section>
    </section>
  )
}

function Stat({ label, value, className = 'text-gray-900' }) {
  return (
    <div className="rounded-lg bg-gray-50 p-2.5">
      <dd className={`text-lg font-bold ${className}`}>{value}</dd>
      <dt className="text-xs text-gray-600">{label}</dt>
    </div>
  )
}

function PhotoBar({ place }) {
  const uploaded = Math.round((place.uploaded / place.count) * 100)
  const approved = Math.round((place.approved / place.count) * 100)
  return (
    <div className="mt-3">
      <div className="flex justify-between text-sm">
        <span className="font-semibold text-gray-900">Fotos</span>
        <span className="text-gray-700">
          {place.uploaded} de {place.count} {place.uploaded === 1 ? 'subida' : 'subidas'} · {place.approved}{' '}
          {place.approved === 1 ? 'aprobada' : 'aprobadas'}
        </span>
      </div>
      <div aria-hidden="true" className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-gray-200">
        <span className="bg-green-700" style={{ width: `${approved}%` }} />
        <span className="bg-green-300" style={{ width: `${Math.max(0, uploaded - approved)}%` }} />
      </div>
    </div>
  )
}

function PlaceNote({ place, canEdit, onNote }) {
  const id = useId()
  const [text, setText] = useState(place.note ?? '')
  const [saving, setSaving] = useState(false)
  const changed = text.trim() !== (place.note ?? '')
  const by = place.noteBy ? `${place.noteBy}${place.noteAt ? ` · ${sinceText(place.noteAt)}` : ''}` : ''

  async function save() {
    setSaving(true)
    try {
      const res = await api.put(`/map/voting-places/${encodeURIComponent(place.key)}/note`, { note: text })
      onNote(place.key, res.data)
      setText(res.data.note ?? '')
    } catch (err) {
      showError('No se pudo guardar la nota del puesto', err)
    } finally {
      setSaving(false)
    }
  }

  if (!canEdit) {
    if (!place.note) return null
    return (
      <div className="mt-4">
        <p className="text-sm font-semibold text-gray-900">Nota del puesto</p>
        <p className="mt-1 whitespace-pre-line text-sm text-gray-800">{place.note}</p>
        {by && <p className="mt-1 text-xs text-gray-600">{by}</p>}
      </div>
    )
  }
  return (
    <div className="mt-4">
      <label htmlFor={id} className="text-sm font-semibold text-gray-900">
        Nota del puesto
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={NOTE_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base md:text-sm"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-xs text-gray-600">{by}</span>
        <button
          type="button"
          onClick={save}
          disabled={!changed || saving}
          className="min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
        >
          {saving ? 'Guardando…' : 'Guardar nota'}
        </button>
      </div>
    </div>
  )
}

// La lista NO viene con el mapa: se pide al abrir la ficha (con miles de afiliados, el
// mapa carga en un momento y cada puesto trae los suyos cuando de verdad se miran)
function PlaceAffiliates({ place, params }) {
  const [affiliates, setAffiliates] = useState(null)
  const [error, setError] = useState(false)
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(null) // Set de llaves abiertas; null = lo de siempre
  const [all, setAll] = useState(() => new Set()) // líderes con «Ver los N»

  useEffect(() => {
    let cancelled = false
    api
      .get(`/map/voting-places/${encodeURIComponent(place.key)}/affiliates`, { params })
      .then((res) => !cancelled && setAffiliates(res.data))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [place.key, params])

  const groups = useMemo(() => groupAffiliates(affiliates ?? [], term), [affiliates, term])
  // Abiertos al empezar: el primer coordinador y su primer líder. Buscando, todo abierto.
  const isOpen = (key) =>
    term.trim() ? true : open ? open.has(key) : key === `c:${groups[0]?.key}` || key === `l:${groups[0]?.key}:${groups[0]?.leaders[0]?.key}`
  function toggle(key) {
    setOpen((prev) => {
      const next = new Set(prev ?? [`c:${groups[0]?.key}`, `l:${groups[0]?.key}:${groups[0]?.leaders[0]?.key}`])
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (error) return <p className="mt-1 text-sm text-red-700">No se pudo cargar la lista de afiliados</p>
  if (affiliates === null) return <p className="mt-1 text-sm text-gray-600">Cargando {place.count} afiliados…</p>

  return (
    <div className="mt-2 space-y-2">
      <input
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        aria-label="Buscar afiliado, líder o mesa"
        placeholder="Buscar afiliado, líder o mesa"
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base md:text-sm"
      />
      {groups.length === 0 && <p className="text-sm text-gray-600">Nadie coincide con «{term}».</p>}
      {groups.map((c) => {
        const cKey = `c:${c.key}`
        return (
          <div key={cKey} className="overflow-hidden rounded-lg border border-gray-200">
            <button
              type="button"
              aria-expanded={isOpen(cKey)}
              onClick={() => toggle(cKey)}
              className="flex min-h-11 w-full items-center gap-2 bg-gray-50 px-3 text-left"
            >
              <Chevron open={isOpen(cKey)} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
                {c.name || 'Sin coordinador'}
                {c.name && <span className="font-normal text-gray-600"> · coordinador</span>}
              </span>
              <span className="text-sm font-semibold text-purple-700">{c.count}</span>
            </button>
            {isOpen(cKey) && (
              <div className="px-3 pb-2">
                {c.leaders.map((l) => {
                  const lKey = `l:${c.key}:${l.key}`
                  const shown = all.has(lKey) ? l.affiliates : l.affiliates.slice(0, LEADER_PREVIEW)
                  return (
                    <div key={lKey}>
                      <button
                        type="button"
                        aria-expanded={isOpen(lKey)}
                        onClick={() => toggle(lKey)}
                        className="flex min-h-11 w-full items-center gap-2 text-left"
                      >
                        <Chevron open={isOpen(lKey)} small />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">
                          {l.name || 'Sin líder'}
                          {l.name && <span className="font-normal text-gray-600"> · líder</span>}
                        </span>
                        <span className="text-sm text-gray-700">{l.count}</span>
                      </button>
                      {isOpen(lKey) && (
                        <ul className="mb-1 ml-5">
                          {shown.map((a) => (
                            <li key={a.cedula} className="flex min-h-9 items-center justify-between gap-2 border-t border-gray-100 text-sm">
                              <PersonLink cedula={a.cedula} className="min-w-0 truncate">
                                {a.firstName} {a.lastName}
                              </PersonLink>
                              <span className="shrink-0 text-gray-700">{a.mesa ? `Mesa ${a.mesa}` : 'Sin mesa'}</span>
                            </li>
                          ))}
                          {shown.length < l.count && (
                            <li className="border-t border-gray-100">
                              <button
                                type="button"
                                onClick={() => setAll((prev) => new Set(prev).add(lKey))}
                                className="min-h-9 text-sm font-semibold text-blue-700 hover:underline"
                              >
                                Ver los {l.count}
                              </button>
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Chevron({ open, small = false }) {
  const size = small ? 12 : 14
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-gray-600"
    >
      <path d={open ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />
    </svg>
  )
}
