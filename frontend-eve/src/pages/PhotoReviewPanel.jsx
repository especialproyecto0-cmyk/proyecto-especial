import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'
import PersonLink, { FichaLink } from './PersonLink.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { showError } from '../utils/notice.js'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Filtro rápido de coordinadores: los que tienen fotos esperando revisión.
const COORDINATOR_CHIPS = [
  { id: 'pending', label: 'Con fotos por validar', match: ([, data]) => data.stats.uploaded > 0 },
  { id: 'clear', label: 'Al día', match: ([, data]) => data.stats.uploaded === 0 },
]

// Antes bajaba a TODOS los afiliados (~18 MB con 40 mil) y pedía firmar la URL
// de TODAS las fotos, y lo repetía cada 15 s. Ahora:
// - el avance de cada líder (aprobadas, rechazadas, por validar, sin foto) llega
//   en una consulta liviana (GET /affiliates/review-summary), con lo que se
//   pintan los grupos y los porcentajes igual que antes;
// - las fotos de un líder se piden al desplegarlo (ver LeaderGroup), y solo se
//   firman las URLs de esas fotos.
function PhotoReviewPanel({ onCountChange }) {
  const [summary, setSummary] = useState([])
  const [loading, setLoading] = useState(true)
  const [preview, setPreview] = useState(null) // { affiliate, photoUrl }
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')
  // Decisiones tomadas en esta sesión (cédula → estado nuevo), para que la fila
  // cambie de una vez sin esperar a que se vuelva a pedir la lista del líder.
  const [decisions, setDecisions] = useState({})
  const [refreshTick, setRefreshTick] = useState(0)

  const loadSummary = useCallback(async () => {
    try {
      const response = await api.get('/affiliates/review-summary')
      setSummary(response.data)
    } catch (err) {
      console.error('Error cargando el avance de fotos', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadSummary()
  }, [loadSummary])

  // Refresco cada 15 s (pausado con la pantalla apagada): si un Líder sube una
  // foto nueva, aparece sola. Los líderes desplegados se ponen al día también.
  useVisibleInterval(() => {
    loadSummary()
    setRefreshTick((t) => t + 1)
  }, 15_000)

  const pendingCount = summary.reduce((sum, r) => sum + r.uploaded, 0)
  useEffect(() => {
    onCountChange && onCountChange(pendingCount)
  }, [pendingCount, onCountChange])

  async function handleDecision(cedula, decision) {
    try {
      const response = await api.patch(`/affiliates/${cedula}/review`, { decision })
      const { photoStatus, reviewedAt, reviewedByPerson } = response.data
      // La fila cambia de una vez (photoStatus/reviewedAt/reviewedByPerson de la
      // respuesta, para que "Aprobó/Rechazó X" aparezca sin esperar el refresco)
      setDecisions((prev) => ({ ...prev, [cedula]: { photoStatus, reviewedAt, reviewedByPerson } }))
      setPreview(null) // si la decisión vino desde el modal, lo cerramos
      loadSummary() // y los porcentajes se ponen al día
    } catch (err) {
      showError('No se pudo guardar la decisión', err)
    }
  }

  // ---- Estadísticas globales ----
  const { total, approved, rejected, uploaded, noPhoto, reviewedPct } = sumStats(summary)
  // Con 0 afiliados no hay nada "por revisar" — un 0% en rojo se lee como una
  // alerta que no existe, así que ese caso se muestra en gris neutro aparte.
  const reviewColors = total > 0 ? progressColors(reviewedPct) : { bar: 'bg-gray-300', text: 'text-gray-400' }

  // ---- Agrupamos: Coordinador -> Líder (con su avance) ----
  const groupedByCoordinator = {}
  for (const row of summary) {
    const coordCedula = row.coordinatorCedula || 'sin-coordinador'
    if (!groupedByCoordinator[coordCedula]) groupedByCoordinator[coordCedula] = { name: row.coordinatorName, leaders: {} }
    groupedByCoordinator[coordCedula].leaders[row.leaderCedula] = { name: row.leaderName, stats: sumStats([row]) }
  }

  // Filtro por nombre de coordinador (clave para cuando hay muchos), y orden
  // alfabético — antes salían en el orden en que llegaban las fotos, que no
  // tiene ninguna lógica para buscar a alguien puntual.
  for (const data of Object.values(groupedByCoordinator)) data.stats = sumStats(Object.values(data.leaders).map((l) => l.stats))
  const searchedEntries = Object.entries(groupedByCoordinator)
    .filter(([, data]) => matchesWords(search, data.name))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'es'))
  // Con cientos de coordinadores: filtro "con fotos por validar" y de a 20.
  const chips = chipOptions(searchedEntries, COORDINATOR_CHIPS, chip)
  const filteredEntries = applyChip(searchedEntries, COORDINATOR_CHIPS, chip)
  const { visible: visibleEntries, remaining, showMore } = useShowMore(filteredEntries, `${search}|${chip}`)

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando...</div>
  }

  const previewAffiliateView = preview ? { ...preview.affiliate, ...decisions[preview.affiliate.personCedula] } : null

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Revisar fotos</h2>

      {/* Resumen global */}
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <div className="flex justify-between items-baseline mb-2">
          <span className="text-sm text-gray-600">Revisión general</span>
          <span className={`text-2xl font-bold ${reviewColors.text}`}>{reviewedPct}%</span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2.5 mb-3">
          <div
            className={`h-2.5 rounded-full transition-all duration-500 ${reviewColors.bar}`}
            style={{ width: `${reviewedPct}%` }}
          ></div>
        </div>
        <div className="grid grid-cols-4 gap-2 text-center">
          <MiniStat label="Aprobados" value={approved} color="text-green-600" />
          <MiniStat label="Rechazados" value={rejected} color="text-red-600" />
          <MiniStat label="Por validar" value={uploaded} color="text-yellow-600" />
          <MiniStat label="Sin foto" value={noPhoto} color="text-gray-500" />
        </div>
      </div>

      {/* Buscador de coordinador */}
      <input
        type="text"
        placeholder="Buscar coordinador..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-3" />

      {filteredEntries.length === 0 && (
        <p className="text-center text-gray-400 py-8">
          {total === 0 ? 'Todavía no hay afiliados registrados' : 'No se encontraron coordinadores con ese nombre o filtro'}
        </p>
      )}

      <div className="space-y-3">
        {visibleEntries.map(([coordCedula, coordData]) => (
          <CoordinatorGroup
            key={coordCedula}
            cedula={coordCedula}
            name={coordData.name}
            leaders={coordData.leaders}
            decisions={decisions}
            refreshTick={refreshTick}
            onDecision={handleDecision}
            onPreview={(affiliate, photoUrl) => setPreview({ affiliate, photoUrl })}
          />
        ))}
      </div>
      <ShowMoreButton remaining={remaining} onClick={showMore} />

      {preview && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="bg-white rounded-lg p-4 max-w-lg w-full"
            onClick={(e) => e.stopPropagation()} // evita que clic DENTRO de la tarjeta cierre el modal
          >
            <img
              src={preview.photoUrl}
              alt="Vista previa"
              className="max-w-full max-h-[60vh] mx-auto rounded-lg mb-4"
            />

            <p className="font-medium text-gray-800 text-center">
              <PersonLink cedula={previewAffiliateView.personCedula}>
                {titleCaseName(`${previewAffiliateView.person?.firstName ?? ''} ${previewAffiliateView.person?.lastName ?? ''}`)}
              </PersonLink>
            </p>
            <p className="text-sm text-gray-500 text-center mb-3">CC {previewAffiliateView.personCedula}</p>

            {/* Datos a comparar contra lo que se ve en la foto/volante */}
            <div className="bg-gray-50 rounded-md p-3 mb-4 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Teléfono</span>
                <span className="text-gray-800 font-medium">{previewAffiliateView.person.phone || 'No registrado'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Dirección</span>
                <span className="text-gray-800 font-medium">{previewAffiliateView.person.address || 'No registrada'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Puesto de votación</span>
                <span className="text-gray-800 font-medium">{previewAffiliateView.votingPlace || 'Pendiente de cruce'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Mesa</span>
                <span className="text-gray-800 font-medium">{previewAffiliateView.votingTable || 'Pendiente de cruce'}</span>
              </div>
            </div>

            {previewAffiliateView.photoStatus === 'uploaded' ? (
              <div className="flex gap-2 justify-center">
                <button
                  onClick={() => handleDecision(previewAffiliateView.personCedula, 'approved')}
                  className="bg-green-600 text-white px-6 py-2 rounded hover:bg-green-700"
                >
                  ✓ Aprobar
                </button>
                <button
                  onClick={() => handleDecision(previewAffiliateView.personCedula, 'rejected')}
                  className="bg-red-600 text-white px-6 py-2 rounded hover:bg-red-700"
                >
                  ✗ Rechazar
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1">
                <StatusBadge status={previewAffiliateView.photoStatus} />
                <ReviewedBy affiliate={previewAffiliateView} />
                <ChangeDecision affiliate={previewAffiliateView} onDecision={handleDecision} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function relativeTime(dateStr) {
  const diffMin = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000)
  if (diffMin < 1) return 'hace un momento'
  if (diffMin < 60) return `hace ${diffMin} min`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `hace ${diffHours} h`
  return `hace ${Math.floor(diffHours / 24)} d`
}

// Quién tomó la decisión — solo aparece si el afiliado ya viene con esa relación
// cargada (reviewedByPerson) desde /affiliates, así que en fotos de antes de este
// campo, o mientras no hay decisión tomada, simplemente no muestra nada.
function ReviewedBy({ affiliate }) {
  const verb = affiliate.photoStatus === 'approved' ? 'Aprobó' : affiliate.photoStatus === 'rejected' ? 'Rechazó' : null
  if (!verb || !affiliate.reviewedByPerson) return null
  return (
    <span className="text-[10px] text-gray-400 whitespace-nowrap">
      {verb} {titleCaseName(`${affiliate.reviewedByPerson?.firstName ?? ''} ${affiliate.reviewedByPerson?.lastName ?? ''}`)}
      {affiliate.reviewedAt && ` · ${relativeTime(affiliate.reviewedAt)}`}
    </span>
  )
}

function progressColors(pct) {
  if (pct >= 100) return { bar: 'bg-green-500', text: 'text-green-600' }
  if (pct >= 50) return { bar: 'bg-yellow-500', text: 'text-yellow-600' }
  return { bar: 'bg-red-500', text: 'text-red-600' }
}

function MiniStat({ label, value, color }) {
  return (
    <div>
      <p className={`text-lg font-bold ${color}`}>{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  )
}

// Suma el desglose de estados de varias filas del resumen (un líder, un
// coordinador o todos) — mismos números que antes salían de contar afiliados.
function sumStats(rows) {
  const total = rows.reduce((s, r) => s + r.total, 0)
  const approved = rows.reduce((s, r) => s + r.approved, 0)
  const rejected = rows.reduce((s, r) => s + r.rejected, 0)
  const uploaded = rows.reduce((s, r) => s + r.uploaded, 0)
  const noPhoto = rows.reduce((s, r) => s + r.noPhoto, 0)
  const reviewedPct = total > 0 ? Math.round(((approved + rejected) / total) * 100) : 0
  return { total, approved, rejected, uploaded, noPhoto, reviewedPct }
}

// Mismo orden que los contadores de MiniStat (Aprobados, Rechazados, Por validar) —
// "name" es el orden alfabético de siempre.
const LEADER_SORT_OPTIONS = [
  { value: 'name', label: 'Nombre (A-Z)' },
  { value: 'approved_desc', label: 'Más aprobados primero' },
  { value: 'rejected_desc', label: 'Más rechazados primero' },
  { value: 'uploaded_desc', label: 'Más por validar primero' },
]

function CoordinatorGroup({ cedula, name, leaders, decisions, refreshTick, onDecision, onPreview }) {
  const [expanded, setExpanded] = useState(false) // cerrado por defecto: con muchos coordinadores, evita saturar
  const [leaderSearch, setLeaderSearch] = useState('')
  const [leaderSort, setLeaderSort] = useState('name')

  const stats = sumStats(Object.values(leaders).map((l) => l.stats))
  const colors = progressColors(stats.reviewedPct)
  const needsAttention = stats.uploaded > 0 // tiene fotos esperando revisión ahora mismo

  // Stats de cada líder calculadas una sola vez acá, para poder buscar y
  // ordenar sin recalcularlas de nuevo en cada criterio.
  const leaderEntries = Object.entries(leaders).map(([cedula, data]) => ({
    cedula,
    name: data.name,
    stats: data.stats,
  }))

  const visibleLeaders = leaderEntries
    .filter((l) => matchesWords(leaderSearch, l.name))
    .sort((a, b) => {
      if (leaderSort === 'approved_desc') return b.stats.approved - a.stats.approved
      if (leaderSort === 'rejected_desc') return b.stats.rejected - a.stats.rejected
      if (leaderSort === 'uploaded_desc') return b.stats.uploaded - a.stats.uploaded
      return a.name.localeCompare(b.name, 'es')
    })
  const { visible: shownLeaders, remaining, showMore } = useShowMore(visibleLeaders, `${leaderSearch}|${leaderSort}`)

  return (
    <div className="bg-white rounded-lg shadow overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex justify-between items-center px-4 py-3 hover:bg-gray-50"
      >
        <div className="flex items-center gap-2">
          <span className={`text-gray-400 transition-transform ${expanded ? 'rotate-90' : ''}`}>▸</span>
          <div className="text-left">
            <span className="font-semibold text-gray-800">Coordinador: {name}</span>
            <div className="flex items-center gap-2 mt-1">
              <div className="w-24 bg-gray-200 rounded-full h-1.5">
                <div className={`h-1.5 rounded-full ${colors.bar}`} style={{ width: `${stats.reviewedPct}%` }}></div>
              </div>
              <span className="text-xs text-gray-500">{stats.reviewedPct}% revisado</span>
            </div>
          </div>
        </div>

        {needsAttention && (
          <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded font-medium">
            {stats.uploaded} por validar
          </span>
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-3 space-y-2">
          <div className="flex">
            <FichaLink cedula={cedula === 'sin-coordinador' ? null : cedula}>ficha del coordinador ›</FichaLink>
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 mb-1">
            <input
              type="text"
              placeholder="Buscar líder..."
              value={leaderSearch}
              onChange={(e) => setLeaderSearch(e.target.value)}
              className="sm:flex-1 sm:min-w-40 border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
            <select
              value={leaderSort}
              onChange={(e) => setLeaderSort(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              {LEADER_SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {visibleLeaders.length === 0 && <p className="text-sm text-gray-400 py-2">Ningún líder coincide con esa búsqueda</p>}

          {shownLeaders.map((l) => (
            <LeaderGroup
              key={l.cedula}
              cedula={l.cedula}
              name={l.name}
              stats={l.stats}
              decisions={decisions}
              refreshTick={refreshTick}
              onDecision={onDecision}
              onPreview={onPreview}
            />
          ))}
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      )}
    </div>
  )
}

// Las fotos de un líder se piden al desplegarlo (y se ponen al día con cada
// refresco mientras siga desplegado); solo se firman las URLs de sus fotos.
function LeaderGroup({ cedula, name, stats, decisions, refreshTick, onDecision, onPreview }) {
  const [expanded, setExpanded] = useState(false)
  const [affiliates, setAffiliates] = useState(null)
  const [photoUrls, setPhotoUrls] = useState({})
  const colors = progressColors(stats.reviewedPct)

  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    api
      .get(`/affiliates/for-review/by-leader/${cedula}`)
      .then(async (res) => {
        if (cancelled) return
        setAffiliates(res.data)
        const withPhoto = res.data.filter((a) => a.photoPath).map((a) => a.personCedula)
        if (withPhoto.length === 0) return
        const urls = await api.post('/affiliates/photo-urls', { cedulas: withPhoto })
        if (!cancelled) setPhotoUrls(urls.data.urls)
      })
      .catch(() => !cancelled && setAffiliates((prev) => prev ?? []))
    return () => {
      cancelled = true
    }
  }, [expanded, refreshTick, cedula])

  return (
    <div className="border border-gray-100 rounded-md">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex justify-between items-center px-3 py-2 bg-gray-50 hover:bg-gray-100 rounded-t-md"
      >
        <div className="flex items-center gap-2 text-left">
          <span className={`text-gray-400 text-xs transition-transform ${expanded ? 'rotate-90' : ''}`}>▸</span>
          <div>
            <span className="text-sm font-medium text-gray-700">Líder: {name}</span>
            <p className="text-xs text-gray-500">
              {stats.total} afiliados · <span className="text-green-600">{stats.approved} aprobados</span> ·{' '}
              <span className="text-red-600">{stats.rejected} rechazados</span> ·{' '}
              <span className="text-yellow-600">{stats.uploaded} por validar</span> ·{' '}
              <span className="text-gray-500">{stats.noPhoto} sin foto</span>
            </p>
          </div>
        </div>
        <span className={`text-xs font-medium ${colors.text}`}>{stats.reviewedPct}%</span>
      </button>

      {expanded && (
        <div className="p-2 space-y-2">
          <div className="flex">
            <FichaLink cedula={cedula === 'sin-lider' ? null : cedula}>ficha del líder ›</FichaLink>
          </div>
          {affiliates === null && <p className="text-sm text-gray-400 px-1">Cargando fotos...</p>}
          {affiliates?.map((affiliate) => (
            <AffiliateRow
              key={affiliate.personCedula}
              affiliate={{ ...affiliate, ...decisions[affiliate.personCedula] }}
              photoUrl={photoUrls[affiliate.personCedula]}
              onDecision={onDecision}
              onPreview={onPreview}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function AffiliateRow({ affiliate, photoUrl, onDecision, onPreview }) {
  return (
    <div className="flex items-center gap-3 bg-white rounded p-2 border border-gray-100">
      {photoUrl ? (
        <img
          src={photoUrl}
          alt="Foto"
          onClick={() => onPreview(affiliate, photoUrl)}
          className="w-12 h-12 rounded object-cover border border-gray-200 cursor-pointer hover:opacity-80 flex-shrink-0"
        />
      ) : (
        <div className="w-12 h-12 rounded bg-gray-100 flex-shrink-0"></div>
      )}

      <div className="flex-1 min-w-0">
        <PersonLink cedula={affiliate.personCedula} className="text-sm font-medium">
          {titleCaseName(`${affiliate.person?.firstName ?? ''} ${affiliate.person?.lastName ?? ''}`)}
        </PersonLink>
        <p className="text-xs text-gray-500">CC {affiliate.personCedula}</p>
      </div>

      {affiliate.photoStatus === 'uploaded' ? (
        <div className="flex gap-1.5 flex-shrink-0">
          <button
            onClick={() => onDecision(affiliate.personCedula, 'approved')}
            className="bg-green-600 text-white text-xs px-2.5 py-1.5 rounded hover:bg-green-700"
          >
            Aprobar
          </button>
          <button
            onClick={() => onDecision(affiliate.personCedula, 'rejected')}
            className="bg-red-600 text-white text-xs px-2.5 py-1.5 rounded hover:bg-red-700"
          >
            Rechazar
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-end gap-0.5 flex-shrink-0">
          <StatusBadge status={affiliate.photoStatus} />
          <ReviewedBy affiliate={affiliate} />
          <ChangeDecision affiliate={affiliate} onDecision={onDecision} />
        </div>
      )}
    </div>
  )
}

// Para corregir una decisión tomada por error (ej. rechazada sin querer): la
// decisión contraria, o devolverla a "por validar". Queda quién la cambió.
function ChangeDecision({ affiliate, onDecision }) {
  const [open, setOpen] = useState(false)
  const status = affiliate.photoStatus
  if (status !== 'approved' && status !== 'rejected') return null
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-xs text-purple-600 hover:underline">
        Cambiar
      </button>
    )
  }
  const decide = (decision) => {
    setOpen(false)
    onDecision(affiliate.personCedula, decision)
  }
  return (
    // En columna, para no aplastar el nombre en el celular
    <div className="flex flex-col items-end gap-1 mt-0.5">
      {status === 'rejected' ? (
        <button onClick={() => decide('approved')} className="bg-green-600 text-white text-xs px-2.5 py-1.5 rounded hover:bg-green-700">
          Aprobar
        </button>
      ) : (
        <button onClick={() => decide('rejected')} className="bg-red-600 text-white text-xs px-2.5 py-1.5 rounded hover:bg-red-700">
          Rechazar
        </button>
      )}
      <button onClick={() => decide('uploaded')} className="text-xs px-2.5 py-1.5 rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
        Por validar
      </button>
      <button onClick={() => setOpen(false)} className="text-xs px-1.5 py-1.5 text-gray-400 hover:underline">
        Cancelar
      </button>
    </div>
  )
}

function StatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', style: 'bg-gray-100 text-gray-600' },
    approved: { label: '✓ Aprobado', style: 'bg-green-100 text-green-700' },
    rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
  }
  const { label, style } = config[status] || config.pending
  return <span className={`text-xs px-2 py-1 rounded font-medium flex-shrink-0 ${style}`}>{label}</span>
}

export default PhotoReviewPanel