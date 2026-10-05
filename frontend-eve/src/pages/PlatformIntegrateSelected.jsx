import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
import { SearchPick } from './platformShared.jsx'
import {
  ROLE_LABEL,
  coordinatorItems,
  leaderItems,
  groupItems,
  parseCedulaList,
  selectedOutcomeText,
  followersText,
  selectedPreviewBlocker,
  selectedIntegrateBlocker,
} from '../utils/platformItems.js'

const fmt = (n) => n.toLocaleString('es-CO')

const AS_OPTIONS = [
  { id: 'affiliate', label: 'Afiliado', under: 'de un líder' },
  { id: 'leader', label: 'Líder', under: 'de un coordinador' },
  { id: 'coordinator', label: 'Coordinador', under: 'en un grupo' },
]

const OUTCOME_STYLE = {
  new: 'text-green-700',
  moved: 'text-purple-700',
  already: 'text-gray-500',
  kept: 'text-amber-700',
  notInSource: 'text-red-600',
  self: 'text-red-600',
  roleNotAllowed: 'text-red-600',
}

// Integrar específico: personas puntuales del origen, en el papel y debajo de
// quien diga el Super Admin (un afiliado de Carlos como afiliado de mi líder X,
// un líder de Carlos con sus afiliados debajo de mi coordinador Y...).
function PlatformIntegrateSelected({ source, destination, onIntegrated }) {
  const [picked, setPicked] = useState([]) // [{ cedula, name, role, leaderName }]
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [pasted, setPasted] = useState('')
  const [as, setAs] = useState('affiliate')
  const [target, setTarget] = useState('')
  const [withStructure, setWithStructure] = useState(true)
  const [force, setForce] = useState(false)
  const [structure, setStructure] = useState(null)
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/platform/campaigns/${destination.id}/structure`)
      .then((res) => setStructure(res.data))
      .catch(() => setError(`No se pudo cargar la estructura de ${destination.name}`))
  }, [destination.id, destination.name, done])

  // Buscar en el origen mientras se escribe (con una pausa corta).
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    const timer = setTimeout(() => {
      api
        .get(`/platform/campaigns/${source.id}/people`, { params: { q } })
        .then((res) => setResults(res.data))
        .catch(() => setResults([]))
    }, 300)
    return () => clearTimeout(timer)
  }, [query, source.id])

  function changed() {
    setPreview(null)
    setDone(null)
  }

  function addPeople(people) {
    setPicked((list) => {
      const have = new Set(list.map((p) => p.cedula))
      return [...list, ...people.filter((p) => !have.has(p.cedula))]
    })
    changed()
  }

  function handlePaste() {
    addPeople(parseCedulaList(pasted).map((cedula) => ({ cedula, name: null })))
    setPasted('')
  }

  const groupCode = `INT-${source.id}`
  const targetItems =
    as === 'affiliate'
      ? leaderItems(structure)
      : as === 'leader'
        ? coordinatorItems(structure)
        : [
            ...groupItems(structure),
            ...((structure?.groups ?? []).some((g) => g.code === groupCode)
              ? []
              : [{ value: groupCode, label: `Grupo nuevo «${source.name}»`, sub: 'Se crea al integrar' }]),
          ]

  const body = () => ({
    sourceId: source.id,
    destinationId: destination.id,
    cedulas: picked.map((p) => p.cedula),
    as,
    target,
    withStructure: as !== 'affiliate' && withStructure,
    force,
  })

  async function handlePreview() {
    setBusy(true)
    setError('')
    setDone(null)
    try {
      const res = await api.post('/platform/integrate/selected/preview', body())
      setPreview(res.data)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo calcular la vista previa')
    } finally {
      setBusy(false)
    }
  }

  async function handleIntegrate() {
    const who = picked.length === 1 ? (picked[0].name ?? `CC ${picked[0].cedula}`) : `${fmt(picked.length)} personas`
    if (!window.confirm(`¿Integrar a ${who} en «${destination.name}»? «${source.name}» no cambia.`)) return
    setBusy(true)
    setError('')
    try {
      const res = await api.post('/platform/integrate/selected', body())
      setDone(res.data)
      setPreview(null)
      setPicked([])
      onIntegrated?.()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo integrar')
    } finally {
      setBusy(false)
    }
  }

  const summary = preview ?? done
  const previewBlocker = selectedPreviewBlocker({ picked: picked.length, as, target })
  const integrateBlocker = selectedIntegrateBlocker(preview)
  const items = summary?.items ?? []
  const { visible, remaining, showMore } = useShowMore(items, summary ? `${summary.target.value}|${items.length}|${!!done}` : '', 30)
  const forceLabel =
    as === 'affiliate'
      ? `Moverlo aunque ya sea afiliado de otro líder en «${destination.name}» (el anterior lo pierde y queda en Cruces)`
      : as === 'leader'
        ? `Moverlo aunque ya sea líder de otro coordinador en «${destination.name}» (se lleva a sus afiliados)`
        : `Moverlo aunque ya esté en otro grupo en «${destination.name}» (se lleva a toda su gente)`
  const inputClass = 'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400'
  const step = 'text-sm font-medium text-gray-800 mb-2'

  return (
    <>
      <div className="bg-white rounded-lg shadow p-4 space-y-5">
        {/* 1. A quién */}
        <div>
          <p className={step}>1. ¿A quién traes de «{source.name}»?</p>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value.trim().length < 2) setResults([])
            }}
            placeholder="Buscar por cédula o nombre..."
            aria-label="Buscar en el origen"
            className={inputClass}
          />
          {results.length > 0 && query.trim().length >= 2 && (
            <div className="max-h-56 overflow-y-auto border border-gray-200 rounded mt-1 divide-y divide-gray-100">
              {results.map((p) => {
                const already = picked.some((x) => x.cedula === p.cedula)
                return (
                  <button
                    key={p.cedula}
                    type="button"
                    disabled={already}
                    onClick={() => addPeople([p])}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-purple-50 disabled:opacity-50"
                  >
                    <span className="text-gray-800">{p.name}</span>{' '}
                    <span className="text-xs text-gray-400">
                      CC {p.cedula} · {ROLE_LABEL[p.role]}
                      {p.role === 'affiliate' && p.leaderName ? ` de ${p.leaderName}` : ''}
                      {already ? ' · ya está en la lista' : ''}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {query.trim().length >= 2 && results.length === 0 && (
            <p className="text-xs text-gray-400 mt-1">Nadie coincide en {source.name}.</p>
          )}

          <details className="mt-2">
            <summary className="text-xs text-purple-700 cursor-pointer">O pegar una lista de cédulas</summary>
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={4}
              placeholder={'1234567\n7654321\n...'}
              aria-label="Cédulas pegadas"
              className={`${inputClass} font-mono mt-2`}
            />
            <button
              type="button"
              onClick={handlePaste}
              disabled={!pasted.trim()}
              className="mt-1 text-sm border border-gray-300 text-gray-700 px-3 py-1.5 rounded hover:bg-gray-50 disabled:opacity-50"
            >
              Agregar a la lista
            </button>
          </details>

          {picked.length > 0 && (
            <div className="mt-3">
              <div className="flex justify-between items-center mb-1">
                <p className="text-xs text-gray-500">{fmt(picked.length)} en la lista</p>
                <button
                  type="button"
                  onClick={() => {
                    setPicked([])
                    changed()
                  }}
                  className="text-xs text-gray-500 hover:text-red-600"
                >
                  Vaciar
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {picked.map((p) => (
                  <span
                    key={p.cedula}
                    className="inline-flex items-center gap-1 bg-purple-50 text-purple-800 text-xs rounded-full pl-2.5 pr-1 py-1"
                  >
                    {p.name ?? `CC ${p.cedula}`}
                    <button
                      type="button"
                      onClick={() => {
                        setPicked((list) => list.filter((x) => x.cedula !== p.cedula))
                        changed()
                      }}
                      aria-label={`Quitar ${p.name ?? p.cedula}`}
                      className="w-5 h-5 rounded-full hover:bg-purple-200"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 2. Cómo entra y debajo de quién */}
        <div>
          <p className={step}>2. ¿Cómo entran en «{destination.name}»?</p>
          <div className="grid grid-cols-3 gap-2 mb-3" role="radiogroup" aria-label="Cómo entran">
            {AS_OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={as === o.id}
                onClick={() => {
                  setAs(o.id)
                  setTarget('')
                  changed()
                }}
                className={`rounded-lg border px-2 py-2 text-sm text-center ${
                  as === o.id ? 'border-purple-500 bg-purple-50 text-purple-800' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {o.label}
                <span className="block text-xs text-gray-400">{o.under}</span>
              </button>
            ))}
          </div>
          {!structure ? (
            <p className="text-xs text-gray-400">Cargando...</p>
          ) : (
            <SearchPick
              items={targetItems}
              value={target}
              onChange={(v) => {
                setTarget(v)
                changed()
              }}
              placeholder={
                as === 'affiliate'
                  ? `Buscar el líder de ${destination.name}...`
                  : as === 'leader'
                    ? `Buscar el coordinador de ${destination.name}...`
                    : `Buscar el grupo de ${destination.name}...`
              }
              ariaLabel="Debajo de quién"
            />
          )}

          <div className="mt-3 space-y-2">
            {as !== 'affiliate' && (
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={withStructure}
                  onChange={(e) => {
                    setWithStructure(e.target.checked)
                    changed()
                  }}
                  className="accent-purple-600 mt-0.5"
                />
                <span>
                  {as === 'leader'
                    ? `Traer también sus afiliados (si en «${source.name}» es líder)`
                    : `Traer también sus líderes y los afiliados de ellos (si en «${source.name}» es coordinador)`}
                </span>
              </label>
            )}
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={force}
                onChange={(e) => {
                  setForce(e.target.checked)
                  changed()
                }}
                className="accent-purple-600 mt-0.5"
              />
              <span>
                {forceLabel}
                <span className="block text-xs text-gray-400">
                  Sin marcar, gana quien lo tenía primero. Vale solo para las personas de la lista, no para la gente que traen detrás.
                </span>
              </span>
            </label>
          </div>
        </div>

        <div>
          <button
            onClick={handlePreview}
            disabled={busy || previewBlocker !== null}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {busy && !preview ? 'Calculando...' : 'Ver qué pasaría'}
          </button>
          {previewBlocker && <p className="text-xs text-gray-500 mt-2">{previewBlocker}</p>}
          {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mt-3">{error}</p>}
        </div>
      </div>

      {summary && (
        <div className={`rounded-lg shadow p-4 ${done ? 'bg-green-50 border border-green-200' : 'bg-white'}`}>
          <p className="font-medium text-gray-800 mb-1">
            {done ? 'Listo' : 'Vista previa — todavía no se ha cambiado nada'}: {fmt(summary.selected)}{' '}
            {summary.selected === 1 ? 'persona' : 'personas'} de «{summary.source.name}» como{' '}
            {AS_OPTIONS.find((o) => o.id === summary.as)?.label.toLowerCase()}{' '}
            {summary.as === 'affiliate' ? 'de' : summary.as === 'leader' ? 'del coordinador' : 'en el grupo'} {summary.target.name}
          </p>
          <p className="text-xs text-gray-500 mb-3">
            {[
              summary.new && `${fmt(summary.new)} ${done ? 'entraron' : 'entran'}`,
              summary.moved && `${fmt(summary.moved)} ${done ? 'se movieron' : 'se mueven'}`,
              summary.kept && `${fmt(summary.kept)} se quedan donde estaban`,
              summary.already && `${fmt(summary.already)} ya estaban`,
              summary.invalid && `${fmt(summary.invalid)} no se pueden`,
            ]
              .filter(Boolean)
              .join(' · ')}
            {summary.followers.newLeaders + summary.followers.newAffiliates > 0 &&
              ` · con su gente: ${fmt(summary.followers.newLeaders)} líderes y ${fmt(summary.followers.newAffiliates)} afiliados nuevos`}
            {` · ${fmt(summary.newPersons)} personas nuevas en «${summary.destination.name}»`}
          </p>
          {done?.autoCross && <p className="text-xs text-gray-600 mb-3">Los que no traían el cruce del censo se están cruzando solos.</p>}
          {done && done.notCrossed > 0 && !done.autoCross && (
            <p className="text-xs text-amber-700 mb-3">
              {fmt(done.notCrossed)} entraron sin el cruce del censo: entra a «{summary.destination.name}» como soporte y dale «Cruzar» en
              Censo.
            </p>
          )}
          <div className="space-y-1.5 mb-3">
            {visible.map((i) => (
              <div key={i.cedula} className="border border-gray-100 bg-white rounded px-3 py-2 text-sm">
                <p className="text-gray-800">
                  {i.name ?? '—'} <span className="text-xs text-gray-400">CC {i.cedula}</span>
                </p>
                <p className={`text-xs ${OUTCOME_STYLE[i.outcome] ?? 'text-gray-600'}`}>
                  {selectedOutcomeText(i, summary.as, summary.target.name, summary.source.name, !!done)}
                </p>
                {i.followers && <p className="text-xs text-gray-500">{followersText(i.followers)}</p>}
              </div>
            ))}
          </div>
          <ShowMoreButton remaining={remaining} onClick={showMore} />
          {integrateBlocker && <p className="text-xs text-gray-600 mt-2">{integrateBlocker}</p>}
          {preview && (
            <button
              onClick={handleIntegrate}
              disabled={busy || integrateBlocker !== null}
              className="mt-2 bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50"
            >
              {busy ? 'Integrando...' : 'Integrar'}
            </button>
          )}
        </div>
      )}
    </>
  )
}

export default PlatformIntegrateSelected
