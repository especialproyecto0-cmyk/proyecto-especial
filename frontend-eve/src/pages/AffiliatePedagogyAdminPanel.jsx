import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate, AFFILIATE_FLAG_REASON_LABEL } from '../utils/pedagogyUtils.js'
import PedagogoLocationsMap from './PedagogoLocationsMap.jsx'
import PersonLink from './PersonLink.jsx'
import useUrlTab from '../hooks/useUrlTab.js'
import PillTabs from './PillTabs.jsx'
import { AFFILIATE_PEDAGOGY_TABS } from '../utils/pedagogyTabs.js'
import PhotoViewer from './PhotoViewer.jsx'
import PhotoThumb from './PhotoThumb.jsx'
import { shortDate } from '../utils/personPhotos.js'
import RoundPhotosRemover from './RoundPhotosRemover.jsx'
import AffiliateAssignmentsTab from './AffiliateAssignmentsTab.jsx'
import AffiliateSuggestedTab from './AffiliateSuggestedTab.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { fileTooBig } from '../utils/uploadLimit.js'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

const TABS = [
  { id: 'rounds', label: 'Rondas' },
  { id: 'assignments', label: 'Asignaciones' },
  { id: 'suggested', label: 'Sugerido' },
  { id: 'progress', label: 'Progreso' },
  { id: 'map', label: 'Mapa' },
  { id: 'flagged', label: 'Marcados para eliminar' },
  { id: 'history', label: 'Historial' },
]

// Barra de progreso chiquita — "12/40" con una barra al lado, en vez de solo
// el número, para verlo de un vistazo cuando hay muchos líderes a la vez.
function ProgressBar({ value, total }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0
  const complete = total > 0 && value >= total
  return (
    <div className="flex items-center gap-2 min-w-[140px]">
      <div className="flex-1 h-1.5 rounded-full bg-gray-200 overflow-hidden">
        <div className={`h-full rounded-full ${complete ? 'bg-green-500' : 'bg-purple-500'}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-gray-500 shrink-0 tabular-nums">
        {value}/{total}
      </span>
    </div>
  )
}

// Grupo colapsable por Coordinador — con muchos grupos a la vez, una sola
// lista larga es difícil de revisar; acá cada Coordinador se puede cerrar o
// abrir por separado (o forzarse abierto cuando hay una búsqueda activa).
function CollapsibleGroup({ title, subtitle, defaultOpen = false, forceOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  const isOpen = forceOpen || open

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 hover:bg-gray-100 text-left"
      >
        <span className="text-sm font-medium text-gray-800">{title}</span>
        <span className="flex items-center gap-2 shrink-0 ml-2">
          {subtitle && <span className="text-xs text-gray-500">{subtitle}</span>}
          <span className="text-gray-400 text-xs">{isOpen ? '▾' : '▸'}</span>
        </span>
      </button>
      {isOpen && <div className="p-2 space-y-1">{children}</div>}
    </div>
  )
}

// Historial completo de UN afiliado (info registrada + su foto de cada
// ronda, con quién la tomó) — para el chequeo rápido de "¿es la misma
// persona?". Se abre igual desde el buscador de Historial que desde un clic
// en una foto del Progreso, así que vive en un solo lugar.
export function AffiliateHistoryModal({ cedula, onClose }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [viewing, setViewing] = useState(null) // índice de la foto abierta en el visor

  useEffect(() => {
    Promise.resolve().then(() => {
      setLoading(true)
      setData(null)
    })
    api
      .get(`/affiliate-pedagogy/affiliates/${cedula}/history`)
      .then((res) => setData(res.data))
      .finally(() => setLoading(false))
  }, [cedula])

  return (
    <>
      <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
        <div className="bg-white rounded-xl p-5 max-w-2xl w-full max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between mb-4">
            <p className="font-semibold text-gray-800 text-lg">Historial del afiliado</p>
            <button onClick={onClose} className="text-sm text-purple-600 hover:underline shrink-0 ml-2">
              Cerrar
            </button>
          </div>

          {loading ? (
            <p className="text-sm text-gray-500">Cargando...</p>
          ) : !data ? (
            <p className="text-sm text-gray-400">No se pudo cargar.</p>
          ) : (
            <>
              <div className="bg-gray-50 rounded-lg p-4 mb-5 text-sm">
                {data.affiliate ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
                    <p className="text-gray-800 font-semibold text-base sm:col-span-2 mb-1">
                      <PersonLink cedula={data.affiliate.personCedula}>
                        {titleCaseName(`${data.affiliate?.firstName ?? ''} ${data.affiliate?.lastName ?? ''}`)}
                      </PersonLink>
                    </p>
                    <p className="text-gray-600">
                      <span className="text-gray-400">CC:</span> {data.affiliate.personCedula}
                    </p>
                    <p className="text-gray-600">
                      <span className="text-gray-400">Tel:</span> {data.affiliate.phone || 'Sin registrar'}
                    </p>
                    <p className="text-gray-600 sm:col-span-2">
                      <span className="text-gray-400">Dirección:</span> {data.affiliate.address || 'Sin registrar'}
                      {data.affiliate.municipality ? `, ${data.affiliate.municipality}` : ''}
                    </p>
                  </div>
                ) : (
                  <p className="text-gray-400">
                    CC {cedula} — este afiliado ya no está en la base (se debió borrar y aún no se ha vuelto a subir el Excel).
                  </p>
                )}
              </div>

              <p className="text-xs font-medium text-gray-500 mb-2">Foto por ronda (clic para verla en grande):</p>
              {data.history.length === 0 ? (
                <p className="text-sm text-gray-400">Todavía no tiene ninguna foto registrada.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {data.history.map((h, i) => (
                    <div key={h.roundId} className="border border-gray-200 rounded-lg overflow-hidden">
                      <button onClick={() => setViewing(i)} className="block w-full">
                        <PhotoThumb thumbUrl={h.thumbUrl} url={h.url} alt={h.roundName} className="w-full h-32 object-cover hover:opacity-80" />
                      </button>
                      <div className="p-2">
                        <p className="text-sm text-gray-800 font-semibold">{h.roundName}</p>
                        <p className="text-xs text-gray-500 break-words">Pedagogo: {titleCaseName(h.pedagogoName)}</p>
                        <p className="text-xs text-gray-400">{formatDate(h.uploadedAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {viewing !== null && data && (
        <PhotoViewer
          photos={data.history.map((h) => ({ url: h.url, caption: `${h.roundName} · ${shortDate(h.uploadedAt)} · ${h.pedagogoName}` }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  )
}

function RoundsTab({ rounds, onCreated, onDeleted, onRenamed, canDeleteRounds }) {
  // Pregunta y código de seguridad en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [saving, setSaving] = useState(false)
  const [photosRoundId, setPhotosRoundId] = useState(null) // ronda con "Quitar fotos" abierto

  // Cambiarle el nombre a una ronda: no toca sus asignaciones ni sus fotos.
  async function handleRename(round) {
    const next = editName.trim()
    if (!next || next === round.name) {
      setEditingId(null)
      return
    }
    setSaving(true)
    try {
      const res = await api.patch(`/affiliate-pedagogy/rounds/${round.id}`, { name: next })
      onRenamed(res.data)
      setEditingId(null)
    } catch (err) {
      showError('No se pudo cambiar el nombre', err)
    } finally {
      setSaving(false)
    }
  }

  async function handleCreate() {
    if (!name.trim()) return
    setCreating(true)
    setError('')
    try {
      const res = await api.post('/affiliate-pedagogy/rounds', { name: name.trim() })
      onCreated(res.data)
      setName('')
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo crear la ronda')
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(round) {
    // Primero cuánto se perdería (mientras, el botón dice "Borrando...")
    setDeletingId(round.id)
    let preview
    try {
      preview = (await api.get(`/affiliate-pedagogy/rounds/${round.id}/preview-delete`)).data
    } catch (err) {
      showError('No se pudo borrar la ronda', err)
      return
    } finally {
      setDeletingId(null)
    }
    const detail =
      preview.assignments === 0 && preview.photos === 0
        ? 'Está vacía, no tiene asignaciones ni fotos.'
        : `Se perderán ${preview.assignments} asignación(es) y ${preview.photos} foto(s) de esta ronda.`

    const done = await confirm({
      title: `¿Borrar la ronda «${round.name}»?`,
      message: `${detail} Esta acción no se puede deshacer (se guarda un respaldo antes).`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.delete(`/affiliate-pedagogy/rounds/${round.id}`, { data: { specialCode } }),
    })
    if (done) onDeleted(round.id)
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {confirmDialog}
      <p className="font-medium text-gray-800 mb-1">Rondas de Pedagogía de Afiliados</p>
      <p className="text-xs text-gray-500 mb-3">
        Cada ronda es una vuelta completa de visitas — un Pedagogo asignado a una ronda ve a cada afiliado en blanco, sin ver la foto de rondas anteriores.
      </p>

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          placeholder="Nombre de la ronda (ej. Ronda 1)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <button
          onClick={handleCreate}
          disabled={creating || !name.trim()}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Crear
        </button>
      </div>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      {rounds.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no hay ninguna ronda creada.</p>
      ) : (
        <div className="space-y-1">
          {rounds.map((r) =>
            editingId === r.id ? (
              <div key={r.id} className="flex flex-col sm:flex-row gap-2 px-3 py-2 rounded border border-purple-200 bg-purple-50">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRename(r)}
                  aria-label="Nuevo nombre de la ronda"
                  autoFocus
                  className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => handleRename(r)}
                    disabled={saving || !editName.trim()}
                    className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                  >
                    {saving ? 'Guardando...' : 'Guardar'}
                  </button>
                  <button onClick={() => setEditingId(null)} className="text-sm text-gray-500 hover:text-gray-700 px-2">
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div key={r.id} className="px-3 py-2 rounded border border-gray-100 text-sm text-gray-800">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p>{r.name}</p>
                    {r.createdAt && (
                      <p className="text-xs text-gray-400">
                        Creada el {new Date(r.createdAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 shrink-0">
                    <button
                      onClick={() => {
                        setEditingId(r.id)
                        setEditName(r.name)
                      }}
                      className="text-xs text-purple-600 hover:underline"
                    >
                      Editar
                    </button>
                    {canDeleteRounds && (
                      <button
                        onClick={() => setPhotosRoundId(photosRoundId === r.id ? null : r.id)}
                        aria-expanded={photosRoundId === r.id}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Quitar fotos
                      </button>
                    )}
                    {canDeleteRounds && (
                      <button
                        onClick={() => handleDelete(r)}
                        disabled={deletingId === r.id}
                        className="text-xs text-red-600 hover:underline disabled:opacity-50"
                      >
                        {deletingId === r.id ? 'Borrando...' : 'Borrar'}
                      </button>
                    )}
                  </div>
                </div>
                {photosRoundId === r.id && <RoundPhotosRemover round={r} onClose={() => setPhotosRoundId(null)} />}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  )
}

// Agrupa las filas planas de /affiliate-pedagogy/progress por la llave que
// se le pida (Coordinador o Pedagogo) — misma data, dos formas de leerla,
// porque un Pedagogo puede tener líderes de varios Coordinadores a la vez.
function buildGroups(rows, keyOf, labelOf) {
  const groups = new Map()
  rows.forEach((r) => {
    const key = keyOf(r)
    if (!groups.has(key)) groups.set(key, { key, label: labelOf(r), leaders: new Map() })
    const group = groups.get(key)
    if (!group.leaders.has(r.leaderCedula)) {
      group.leaders.set(r.leaderCedula, { leaderCedula: r.leaderCedula, leaderName: r.leaderName, totalAffiliates: r.totalAffiliates, rounds: [] })
    }
    group.leaders.get(r.leaderCedula).rounds.push(r)
  })
  return Array.from(groups.values())
    .map((g) => ({ ...g, leaders: Array.from(g.leaders.values()) }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

// Tarjeta resumen de UNA ronda — separadas por ronda (no una sola barra
// mezclando todo) porque cada ronda es una vuelta completa aparte: mezclarlas
// no diría nada útil si dos grupos están trabajando rondas distintas a la vez.
function RoundSummaryCard({ summary }) {
  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <p className="text-sm font-medium text-gray-800 truncate mb-1">{summary.roundName}</p>
      <p className="text-xs text-gray-400 mb-2">
        {summary.pedagogos} pedagogo(s) · {summary.leaders} líder(es)
      </p>
      <ProgressBar value={summary.withPhoto} total={summary.total} />
    </div>
  )
}

// Fila de una ronda dentro de un líder — al hacer clic despliega la lista de
// SUS afiliados en esa ronda con la foto (o "sin foto"), pidiéndola solo la
// primera vez que se abre. Tocar a un afiliado abre su historial completo
// (onOpenAffiliate), para el chequeo rápido de "¿es la misma persona?".
function RoundProgressRow({ leaderCedula, row, onOpenAffiliate }) {
  const [open, setOpen] = useState(false)
  const [affiliates, setAffiliates] = useState(null)
  const [loading, setLoading] = useState(false)

  function toggle() {
    if (!open && affiliates === null) {
      setLoading(true)
      api
        .get(`/affiliate-pedagogy/leaders/${leaderCedula}/affiliates`, { params: { roundId: row.roundId } })
        .then((res) => setAffiliates(res.data))
        .finally(() => setLoading(false))
    }
    setOpen((v) => !v)
  }

  return (
    <div>
      <button onClick={toggle} className="w-full flex items-center gap-3 text-left px-1 py-1 rounded hover:bg-gray-50">
        <span className="w-24 shrink-0 truncate text-xs text-gray-600">{row.roundName}</span>
        <ProgressBar value={row.withPhoto} total={row.totalAffiliates} />
        <span className="truncate flex-1 text-xs text-gray-400">Pedagogo: {titleCaseName(row.pedagogoName)}</span>
        <span className="text-gray-400 text-xs shrink-0">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mt-1 mb-2 ml-2 pl-3 border-l-2 border-gray-100">
          {loading ? (
            <p className="text-xs text-gray-400 py-1">Cargando afiliados...</p>
          ) : affiliates.length === 0 ? (
            <p className="text-xs text-gray-400 py-1">Este líder no tiene afiliados registrados.</p>
          ) : (
            <div className="flex flex-wrap gap-2 py-1 max-h-64 overflow-y-auto">
              {affiliates.map((a) => (
                <button
                  key={a.personCedula}
                  onClick={() => onOpenAffiliate(a.personCedula)}
                  className="w-16 text-center hover:opacity-80"
                  title={`${fullName(a.person)} — ver historial`}
                >
                  {a.photoUrl ? (
                    <PhotoThumb thumbUrl={a.thumbUrl} url={a.photoUrl} className="w-16 h-16 object-cover rounded border-2 border-green-300" />
                  ) : (
                    <div className="w-16 h-16 rounded bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-300 text-[10px]">
                      Sin foto
                    </div>
                  )}
                  <p className="text-[10px] text-gray-500 truncate mt-0.5">{a.person.firstName}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}


export function ProgressTab() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [expandAll, setExpandAll] = useState(false)
  const [groupBy, setGroupBy] = useState('coordinator') // 'coordinator' | 'pedagogo'
  const [openCedula, setOpenCedula] = useState(null)

  useEffect(() => {
    api
      .get('/affiliate-pedagogy/progress')
      .then((res) => setRows(res.data))
      .finally(() => setLoading(false))
  }, [])

  // Un tile por ronda — cuántos pedagogos/líderes participan y el avance
  // total de afiliados con foto, para mostrar de entrada aunque haya muchos
  // grupos trabajando (ideal para una vista tipo "así van todos" en vivo).
  const roundSummaries = useMemo(() => {
    const map = new Map()
    rows.forEach((r) => {
      if (!map.has(r.roundId)) {
        map.set(r.roundId, { roundId: r.roundId, roundName: r.roundName, pedagogos: new Set(), leaders: 0, total: 0, withPhoto: 0 })
      }
      const s = map.get(r.roundId)
      s.pedagogos.add(r.pedagogoCedula)
      s.leaders += 1
      s.total += r.totalAffiliates
      s.withPhoto += r.withPhoto
    })
    return Array.from(map.values())
      .map((s) => ({ ...s, pedagogos: s.pedagogos.size }))
      .sort((a, b) => a.roundId - b.roundId)
  }, [rows])

  const trimmed = search.trim().toLowerCase()
  const groups = useMemo(() => {
    const built =
      groupBy === 'coordinator'
        ? buildGroups(rows, (r) => r.coordinatorCedula, (r) => r.coordinatorName)
        : buildGroups(rows, (r) => r.pedagogoCedula, (r) => r.pedagogoName)

    if (trimmed === '') return built
    return built
      .map((g) => ({
        ...g,
        leaders: g.leaders.filter((l) => matchesWords(trimmed, l.leaderName, l.leaderCedula) || matchesWords(trimmed, g.label)),
      }))
      .filter((g) => g.leaders.length > 0)
  }, [rows, groupBy, trimmed])

  if (loading) return <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-500">Cargando...</div>

  if (rows.length === 0) {
    return <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-400">Todavía no hay ninguna asignación creada.</div>
  }

  return (
    <div className="space-y-4">
      {roundSummaries.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {roundSummaries.map((s) => (
            <RoundSummaryCard key={s.roundId} summary={s} />
          ))}
        </div>
      )}

      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
          <p className="font-medium text-gray-800">Avance por líder</p>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex text-xs rounded-full border border-gray-300 overflow-hidden">
              <button
                onClick={() => setGroupBy('coordinator')}
                className={`px-3 py-1 ${groupBy === 'coordinator' ? 'bg-purple-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                Por Coordinador
              </button>
              <button
                onClick={() => setGroupBy('pedagogo')}
                className={`px-3 py-1 ${groupBy === 'pedagogo' ? 'bg-purple-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                Por Pedagogo
              </button>
            </div>
            <button onClick={() => setExpandAll((v) => !v)} className="text-xs text-purple-600 hover:underline shrink-0">
              {expandAll ? 'Colapsar todo' : 'Expandir todo'}
            </button>
          </div>
        </div>
        <p className="text-xs text-gray-500 mb-3">Toca la ronda de un líder para ver la foto de cada uno de sus afiliados.</p>

        <input
          type="text"
          placeholder={groupBy === 'coordinator' ? 'Buscar coordinador o líder...' : 'Buscar pedagogo o líder...'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />

        {groups.length === 0 ? (
          <p className="text-sm text-gray-400">Nadie coincide</p>
        ) : (
          <div className="space-y-2">
            {groups.map((g) => (
              <CollapsibleGroup key={g.key} title={g.label} subtitle={`${g.leaders.length} líder(es)`} forceOpen={expandAll || trimmed !== ''}>
                {g.leaders.map((l) => (
                  <div key={l.leaderCedula} className="px-2 py-2 rounded hover:bg-gray-50">
                    <p className="text-sm text-gray-800">
                      {titleCaseName(l.leaderName)} <span className="text-xs text-gray-400">CC {l.leaderCedula}</span>
                    </p>
                    <div className="mt-1">
                      {l.rounds.map((r) => (
                        <RoundProgressRow key={r.roundId} leaderCedula={l.leaderCedula} row={r} onOpenAffiliate={setOpenCedula} />
                      ))}
                    </div>
                  </div>
                ))}
              </CollapsibleGroup>
            ))}
          </div>
        )}
      </div>

      {openCedula && <AffiliateHistoryModal cedula={openCedula} onClose={() => setOpenCedula(null)} />}
    </div>
  )
}

export function HistoryTab() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [openCedula, setOpenCedula] = useState(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === '') {
      Promise.resolve().then(() => setResults([]))
      return
    }
    Promise.resolve().then(() => setSearching(true))
    const timeoutId = setTimeout(() => {
      api
        .get('/affiliate-pedagogy/affiliates/search', { params: { q: trimmed } })
        .then((res) => setResults(res.data))
        .finally(() => setSearching(false))
    }, 300)
    return () => clearTimeout(timeoutId)
  }, [query])

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Historial de un afiliado</p>
      <p className="text-xs text-gray-500 mb-3">Busca a un afiliado para ver su foto de cada ronda y su información registrada.</p>

      <input
        type="text"
        placeholder="Buscar por nombre o cédula..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {query.trim() !== '' && (
        <div className="max-h-56 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100">
          {searching ? (
            <p className="text-sm text-gray-400 px-3 py-2">Buscando...</p>
          ) : results.length === 0 ? (
            <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
          ) : (
            results.map((a) => (
              <button key={a.personCedula} onClick={() => setOpenCedula(a.personCedula)} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                {titleCaseName(fullName(a.person))} — CC {a.personCedula}
              </button>
            ))
          )}
        </div>
      )}

      {openCedula && <AffiliateHistoryModal cedula={openCedula} onClose={() => setOpenCedula(null)} />}
    </div>
  )
}

// "Marcados para eliminar" — el Pedagogo los marca en campo, el Admin los
// filtra y los descarga en Excel. La eliminación de verdad NO pasa por la
// app: Jorge la hace a mano en su Excel de carga de afiliados (por eso no
// hay ningún botón de "eliminar" aquí) — esta lista es solo su referencia
// para saber a quién quitar de ahí.
function FlaggedTab({ rounds, pedagogos, leaders }) {
  // Preguntas y código de seguridad en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [roundId, setRoundId] = useState('')
  const [coordinatorCedula, setCoordinatorCedula] = useState('')
  const [leaderCedula, setLeaderCedula] = useState('')
  const [pedagogoCedula, setPedagogoCedula] = useState('')

  // Confirmar eliminación subiendo el mismo Excel que se descarga abajo —
  // quien sigue en el archivo se borra, a quien se quitó no se le toca nada.
  const [confirmFile, setConfirmFile] = useState(null)
  const [confirmResult, setConfirmResult] = useState(null)

  const coordinators = useMemo(() => {
    const map = new Map()
    leaders.forEach((l) => {
      if (!map.has(l.coordinatorCedula)) map.set(l.coordinatorCedula, fullName(l.coordinator?.person) || 'Sin coordinador')
    })
    return Array.from(map.entries()).map(([cedula, name]) => ({ cedula, name }))
  }, [leaders])

  const leadersForFilter = useMemo(
    () => (coordinatorCedula ? leaders.filter((l) => l.coordinatorCedula === coordinatorCedula) : leaders),
    [leaders, coordinatorCedula],
  )

  function loadRows() {
    setLoading(true)
    const params = {}
    if (roundId) params.roundId = roundId
    if (coordinatorCedula) params.coordinatorCedula = coordinatorCedula
    if (leaderCedula) params.leaderCedula = leaderCedula
    if (pedagogoCedula) params.pedagogoCedula = pedagogoCedula
    api
      .get('/affiliate-pedagogy/flagged', { params })
      .then((res) => setRows(res.data))
      .finally(() => setLoading(false))
  }

  // eslint-disable-next-line react-hooks/set-state-in-effect -- reconsulta al cambiar cualquier filtro, como el resto de paneles con filtros
  useEffect(loadRows, [roundId, coordinatorCedula, leaderCedula, pedagogoCedula])

  async function handleClearFlag(cedula) {
    const done = await confirm({
      title: '¿Quitar la marca de este afiliado?',
      message: 'No se borra nada, solo sale de esta lista.',
      confirmLabel: 'Quitar la marca',
      busyLabel: 'Quitando…',
      action: () => api.delete(`/affiliate-pedagogy/flagged/${cedula}`),
    })
    if (done) setRows((prev) => prev.filter((r) => r.personCedula !== cedula))
  }

  async function handleExport() {
    if (rows.length === 0) return
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const exportRows = rows.map((r) => ({
      CEDULA: r.personCedula,
      Nombre: `${r.firstName} ${r.lastName}`.trim(),
      Líder: r.leaderName,
      Coordinador: r.coordinatorName,
      Motivo: AFFILIATE_FLAG_REASON_LABEL[r.reason] ?? r.reason,
      Comentario: r.comment ?? '',
      'Marcado por': r.flaggedByName,
      Ronda: r.roundName,
      Fecha: formatDate(r.flaggedAt),
    }))

    const pedagogoLabel = pedagogoCedula ? fullName(pedagogos.find((p) => p.personCedula === pedagogoCedula)?.person).replace(/\s+/g, '') : null
    const roundLabel = roundId ? rounds.find((r) => r.id === Number(roundId))?.name.replace(/\s+/g, '') : null
    const parts = ['Eliminacion', roundLabel, pedagogoLabel].filter(Boolean)
    const filename = `${parts.join('_')}_${todayStamp()}.xlsx`

    exportToExcel(exportRows, 'Marcados para eliminar', filename)
  }

  async function handleConfirmDeletions() {
    if (!confirmFile) return

    const formData = new FormData()
    formData.append('file', confirmFile)

    const params = {}
    if (roundId) params.roundId = roundId
    if (coordinatorCedula) params.coordinatorCedula = coordinatorCedula
    if (leaderCedula) params.leaderCedula = leaderCedula
    if (pedagogoCedula) params.pedagogoCedula = pedagogoCedula

    setConfirmResult(null)
    const data = await confirm({
      title: '¿Eliminar de verdad a los afiliados que siguen en el archivo?',
      message: 'Se guarda un respaldo antes.',
      confirmLabel: 'Eliminar',
      danger: true,
      code: true,
      busyLabel: 'Eliminando…',
      action: (specialCode) =>
        api
          .post('/affiliate-pedagogy/flagged/confirm-delete', formData, {
            // Es una subida de archivo: el código va en el encabezado (ver security-code.guard.ts)
            headers: { 'Content-Type': 'multipart/form-data', 'X-Security-Code': specialCode },
            params,
          })
          .then((r) => r.data),
    })
    if (!data) return
    setConfirmResult(data)
    setConfirmFile(null)
    loadRows()
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Marcados para eliminar</p>
        <p className="text-xs text-gray-500 mb-3">
          Los Pedagogos marcan aquí a los afiliados que hay que eliminar (falleció, se mudó, no quiere participar...).
          Descarga el Excel, deja en el archivo a quien SÍ quieres eliminar (quita a quien no) y vuelve a subirlo para
          confirmar — quien siga en el archivo se borra, el resto queda pendiente para la próxima vez.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
          <select value={roundId} onChange={(e) => setRoundId(e.target.value)} className="text-sm border border-gray-300 rounded px-2 py-1.5">
            <option value="">Todas las rondas</option>
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={pedagogoCedula}
            onChange={(e) => setPedagogoCedula(e.target.value)}
            className="text-sm border border-gray-300 rounded px-2 py-1.5"
          >
            <option value="">Todos los pedagogos</option>
            {pedagogos.map((p) => (
              <option key={p.personCedula} value={p.personCedula}>
                {titleCaseName(fullName(p.person))}
              </option>
            ))}
          </select>
          <select
            value={coordinatorCedula}
            onChange={(e) => {
              setCoordinatorCedula(e.target.value)
              setLeaderCedula('')
            }}
            className="text-sm border border-gray-300 rounded px-2 py-1.5"
          >
            <option value="">Todos los coordinadores</option>
            {coordinators.map((c) => (
              <option key={c.cedula} value={c.cedula}>
                {titleCaseName(c.name)}
              </option>
            ))}
          </select>
          <select value={leaderCedula} onChange={(e) => setLeaderCedula(e.target.value)} className="text-sm border border-gray-300 rounded px-2 py-1.5">
            <option value="">Todos los líderes</option>
            {leadersForFilter.map((l) => (
              <option key={l.personCedula} value={l.personCedula}>
                {titleCaseName(fullName(l.person))}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={handleExport}
          disabled={rows.length === 0}
          className="text-sm bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-md px-3 py-1.5 mb-3"
        >
          Ver Excel ({rows.length})
        </button>

        <div className="bg-red-50 border border-red-200 rounded p-3 mb-3">
          <p className="text-sm font-medium text-red-800 mb-1">Confirmar eliminación</p>
          <p className="text-xs text-red-600 mb-2">
            Sube el mismo Excel (editado) para confirmar — esto SÍ elimina de verdad a quien siga en el archivo. Pide el código
            de seguridad y se guarda un respaldo antes.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const selected = e.target.files[0] ?? null
                const tooBig = fileTooBig(selected)
                setConfirmFile(tooBig ? null : selected)
                setConfirmResult(null)
                if (tooBig) {
                  e.target.value = ''
                  showError('No se puede subir ese archivo', undefined, tooBig)
                }
              }}
              className="text-sm text-gray-600"
            />
            <button
              onClick={handleConfirmDeletions}
              disabled={!confirmFile}
              className="text-sm bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white rounded-md px-3 py-1.5"
            >
              Confirmar eliminación
            </button>
          </div>

          {confirmResult && (
            <div className="mt-2 text-sm">
              <p className="text-green-700">✓ Se eliminaron {confirmResult.deleted.length} afiliado(s)</p>
              {confirmResult.stillPending.length > 0 && (
                <p className="text-gray-600">
                  No estaban en el archivo que subiste, así que se quedaron {confirmResult.stillPending.length} como
                  sugerencia pendiente: {confirmResult.stillPending.map((p) => p.name).join(', ')}
                </p>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <p className="text-sm text-gray-500">Cargando...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-gray-400">Nadie marcado con estos filtros.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 text-xs border-b border-gray-200">
                  <th className="pb-1 pr-2 font-medium">Afiliado</th>
                  <th className="pb-1 pr-2 font-medium">Líder</th>
                  <th className="pb-1 pr-2 font-medium">Coordinador</th>
                  <th className="pb-1 pr-2 font-medium">Motivo</th>
                  <th className="pb-1 pr-2 font-medium">Marcado por</th>
                  <th className="pb-1 pr-2 font-medium">Fecha</th>
                  <th className="pb-1"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.personCedula} className="border-b border-gray-100">
                    <td className="py-1.5 pr-2 text-gray-800">
                      <PersonLink cedula={r.personCedula}>
                        {titleCaseName(`${r?.firstName ?? ''} ${r?.lastName ?? ''}`)}
                      </PersonLink>{' '}
                      <span className="text-xs text-gray-400">CC {r.personCedula}</span>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      <PersonLink cedula={r.leaderCedula}>{titleCaseName(r.leaderName)}</PersonLink>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      <PersonLink cedula={r.coordinatorCedula}>{titleCaseName(r.coordinatorName)}</PersonLink>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      {AFFILIATE_FLAG_REASON_LABEL[r.reason] ?? r.reason}
                      {r.comment && <span className="text-xs text-gray-400"> — {r.comment}</span>}
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">{titleCaseName(r.flaggedByName)}</td>
                    <td className="py-1.5 pr-2 text-gray-400 text-xs">{formatDate(r.flaggedAt)}</td>
                    <td className="py-1.5 text-right">
                      <button onClick={() => handleClearFlag(r.personCedula)} className="text-xs text-gray-400 hover:underline">
                        Quitar marca
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// canDeleteRounds=false para Supervisor: borrar una ronda es definitivo (sus
// asignaciones y fotos no sobreviven, a diferencia del resto de "historial"
// de la app) — mismo criterio que ya se usa en el backend (solo Admin). Lo
// mismo para Rondas › Quitar fotos.
function AffiliatePedagogyAdminPanel({ canDeleteRounds = true }) {
  const [tab, setTab] = useUrlTab('vista', AFFILIATE_PEDAGOGY_TABS, 'rounds')
  const [rounds, setRounds] = useState([])
  const [pedagogos, setPedagogos] = useState([])
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([api.get('/affiliate-pedagogy/rounds'), api.get('/affiliate-pedagogy/pedagogos'), api.get('/leaders')])
      .then(([roundsRes, pedagogosRes, leadersRes]) => {
        setRounds(roundsRes.data)
        setPedagogos(pedagogosRes.data)
        setLeaders(leadersRes.data)
      })
      .finally(() => setLoading(false))
  }, [])

  function handleRoundCreated(round) {
    setRounds((prev) => [...prev, round])
  }

  function handleRoundDeleted(roundId) {
    setRounds((prev) => prev.filter((r) => r.id !== roundId))
  }

  function handleRoundRenamed(round) {
    setRounds((prev) => prev.map((r) => (r.id === round.id ? { ...r, name: round.name } : r)))
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <PillTabs tabs={TABS} active={tab} onSelect={setTab} />

      {tab === 'rounds' && (
        <RoundsTab
          rounds={rounds}
          onCreated={handleRoundCreated}
          onDeleted={handleRoundDeleted}
          onRenamed={handleRoundRenamed}
          canDeleteRounds={canDeleteRounds}
        />
      )}
      {tab === 'assignments' && <AffiliateAssignmentsTab rounds={rounds} pedagogos={pedagogos} leaders={leaders} />}
      {tab === 'suggested' && <AffiliateSuggestedTab rounds={rounds} pedagogos={pedagogos} />}
      {tab === 'progress' && <ProgressTab />}
      {tab === 'map' && <PedagogoLocationsMap endpoint="/affiliate-pedagogy/pedagogos-locations" title="Dónde están los Pedagogos de Afiliados ahora" />}
      {tab === 'flagged' && <FlaggedTab rounds={rounds} pedagogos={pedagogos} leaders={leaders} />}
      {tab === 'history' && <HistoryTab />}
    </div>
  )
}

export default AffiliatePedagogyAdminPanel
