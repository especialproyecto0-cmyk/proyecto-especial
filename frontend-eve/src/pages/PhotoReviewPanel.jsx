import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import PersonLink, { FichaLink } from './PersonLink.jsx'

function PhotoReviewPanel({ onCountChange }) {
  const [affiliates, setAffiliates] = useState([])
  const [photoUrls, setPhotoUrls] = useState({}) // { [cedula]: url } — todas pedidas de un solo golpe
  const [loading, setLoading] = useState(true)
  const [previewAffiliate, setPreviewAffiliate] = useState(null)
  const [search, setSearch] = useState('')

  async function loadAffiliates({ silent = false } = {}) {
    // No hace falta poner loading=true aquí: el único llamado no silencioso es
    // el del montaje, que ya arranca en loading=true por su useState inicial.
    try {
      // Traemos TODOS los afiliados (no solo los pendientes), para poder calcular
      // estadísticas de aprobados/rechazados, no solo la cola de pendientes.
      // for-review (no /affiliates) porque este panel también lo usa el rol
      // Revisor — ese endpoint recorta teléfono/dirección/email de cada
      // Líder/Coordinador, que un Revisor no debería poder ver.
      const response = await api.get('/affiliates/for-review')
      setAffiliates(response.data)

      // Pedimos TODAS las URLs de fotos de un solo golpe (una sola petición),
      // en vez de una petición por cada foto — esto es lo que hace que la
      // pantalla cargue rápido aunque haya cientos de fotos.
      const cedulasWithPhoto = response.data.filter((a) => a.photoPath).map((a) => a.personCedula)
      if (cedulasWithPhoto.length > 0) {
        const urlsRes = await api.post('/affiliates/photo-urls', { cedulas: cedulasWithPhoto })
        setPhotoUrls(urlsRes.data.urls)
      } else {
        setPhotoUrls({})
      }
    } catch (err) {
      console.error('Error cargando afiliados', err)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await, no en el cuerpo síncrono del efecto)
    loadAffiliates()

    // Refresco silencioso cada 15s: así si un Líder sube una foto nueva mientras
    // el Admin tiene esta pantalla abierta, aparece sola en la cola sin tener
    // que recargar la página a mano.
    const intervalId = setInterval(() => loadAffiliates({ silent: true }), 15_000)
    return () => clearInterval(intervalId)
  }, [])

  useEffect(() => {
    const pendingCount = affiliates.filter((a) => a.photoStatus === 'uploaded').length
    onCountChange && onCountChange(pendingCount)
  }, [affiliates])

  async function handleDecision(cedula, decision) {
    try {
      const response = await api.patch(`/affiliates/${cedula}/review`, { decision })
      const { photoStatus, reviewedAt, reviewedByPerson } = response.data
      // Actualizamos ese afiliado en el estado local, sin recargar todo — tomamos
      // photoStatus/reviewedAt/reviewedByPerson de la respuesta (no de "decision")
      // para que "Aprobó/Rechazó X" aparezca de una vez, sin esperar el refresco de 15s
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === cedula ? { ...a, photoStatus, reviewedAt, reviewedByPerson } : a)),
      )
      setPreviewAffiliate(null) // si la decisión vino desde el modal, lo cerramos
    } catch {
      alert('Error al procesar la decisión')
    }
  }

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando...</div>
  }

  // ---- Estadísticas globales ----
  const total = affiliates.length
  const approved = affiliates.filter((a) => a.photoStatus === 'approved').length
  const rejected = affiliates.filter((a) => a.photoStatus === 'rejected').length
  const uploaded = affiliates.filter((a) => a.photoStatus === 'uploaded').length
  const noPhoto = affiliates.filter((a) => a.photoStatus === 'pending').length
  const reviewedPct = total > 0 ? Math.round(((approved + rejected) / total) * 100) : 0
  // Con 0 afiliados no hay nada "por revisar" — un 0% en rojo se lee como una
  // alerta que no existe, así que ese caso se muestra en gris neutro aparte.
  const reviewColors = total > 0 ? progressColors(reviewedPct) : { bar: 'bg-gray-300', text: 'text-gray-400' }

  // ---- Agrupamos: Coordinador -> Líder -> TODOS sus afiliados (no solo pendientes) ----
  const groupedByCoordinator = {}
  for (const affiliate of affiliates) {
    const coordinator = affiliate.leader?.coordinator
    const coordCedula = coordinator?.personCedula || 'sin-coordinador'
    const coordName = coordinator?.person
      ? `${coordinator.person.firstName} ${coordinator.person.lastName}`
      : 'Sin coordinador'

    const leaderCedula = affiliate.leader?.personCedula || 'sin-lider'
    const leaderName = affiliate.leader?.person
      ? `${affiliate.leader.person.firstName} ${affiliate.leader.person.lastName}`
      : 'Sin líder'

    if (!groupedByCoordinator[coordCedula]) {
      groupedByCoordinator[coordCedula] = { name: coordName, leaders: {} }
    }
    if (!groupedByCoordinator[coordCedula].leaders[leaderCedula]) {
      groupedByCoordinator[coordCedula].leaders[leaderCedula] = { name: leaderName, affiliates: [] }
    }
    groupedByCoordinator[coordCedula].leaders[leaderCedula].affiliates.push(affiliate)
  }

  // Filtro por nombre de coordinador (clave para cuando hay muchos), y orden
  // alfabético — antes salían en el orden en que llegaban las fotos, que no
  // tiene ninguna lógica para buscar a alguien puntual.
  const filteredEntries = Object.entries(groupedByCoordinator)
    .filter(([, data]) => search === '' || data.name.toLowerCase().includes(search.toLowerCase()))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'es'))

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
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {filteredEntries.length === 0 && (
        <p className="text-center text-gray-400 py-8">
          {total === 0 ? 'Todavía no hay afiliados registrados' : 'No se encontraron coordinadores con ese nombre'}
        </p>
      )}

      <div className="space-y-3">
        {filteredEntries.map(([coordCedula, coordData]) => (
          <CoordinatorGroup
            key={coordCedula}
            cedula={coordCedula}
            name={coordData.name}
            leaders={coordData.leaders}
            photoUrls={photoUrls}
            onDecision={handleDecision}
            onPreview={setPreviewAffiliate}
          />
        ))}
      </div>

      {previewAffiliate && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setPreviewAffiliate(null)}
        >
          <div
            className="bg-white rounded-lg p-4 max-w-lg w-full"
            onClick={(e) => e.stopPropagation()} // evita que clic DENTRO de la tarjeta cierre el modal
          >
            <img
              src={photoUrls[previewAffiliate.personCedula]}
              alt="Vista previa"
              className="max-w-full max-h-[60vh] mx-auto rounded-lg mb-4"
            />

            <p className="font-medium text-gray-800 text-center">
              <PersonLink cedula={previewAffiliate.personCedula}>
                {previewAffiliate.person.firstName} {previewAffiliate.person.lastName}
              </PersonLink>
            </p>
            <p className="text-sm text-gray-500 text-center mb-3">CC {previewAffiliate.personCedula}</p>

            {/* Datos a comparar contra lo que se ve en la foto/volante */}
            <div className="bg-gray-50 rounded-md p-3 mb-4 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Teléfono</span>
                <span className="text-gray-800 font-medium">{previewAffiliate.person.phone || 'No registrado'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Dirección</span>
                <span className="text-gray-800 font-medium">{previewAffiliate.person.address || 'No registrada'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Puesto de votación</span>
                <span className="text-gray-800 font-medium">{previewAffiliate.votingPlace || 'Pendiente de cruce'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Mesa</span>
                <span className="text-gray-800 font-medium">{previewAffiliate.votingTable || 'Pendiente de cruce'}</span>
              </div>
            </div>

            {previewAffiliate.photoStatus === 'uploaded' ? (
              <div className="flex gap-2 justify-center">
                <button
                  onClick={() => handleDecision(previewAffiliate.personCedula, 'approved')}
                  className="bg-green-600 text-white px-6 py-2 rounded hover:bg-green-700"
                >
                  ✓ Aprobar
                </button>
                <button
                  onClick={() => handleDecision(previewAffiliate.personCedula, 'rejected')}
                  className="bg-red-600 text-white px-6 py-2 rounded hover:bg-red-700"
                >
                  ✗ Rechazar
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1">
                <StatusBadge status={previewAffiliate.photoStatus} />
                <ReviewedBy affiliate={previewAffiliate} />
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
      {verb} {affiliate.reviewedByPerson.firstName} {affiliate.reviewedByPerson.lastName}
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

// Calcula el desglose de estados dentro de un conjunto de afiliados
function statsFor(affiliates) {
  const total = affiliates.length
  const approved = affiliates.filter((a) => a.photoStatus === 'approved').length
  const rejected = affiliates.filter((a) => a.photoStatus === 'rejected').length
  const uploaded = affiliates.filter((a) => a.photoStatus === 'uploaded').length
  const noPhoto = affiliates.filter((a) => a.photoStatus === 'pending').length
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

function CoordinatorGroup({ cedula, name, leaders, photoUrls, onDecision, onPreview }) {
  const [expanded, setExpanded] = useState(false) // cerrado por defecto: con muchos coordinadores, evita saturar
  const [leaderSearch, setLeaderSearch] = useState('')
  const [leaderSort, setLeaderSort] = useState('name')

  const allAffiliates = Object.values(leaders).flatMap((l) => l.affiliates)
  const stats = statsFor(allAffiliates)
  const colors = progressColors(stats.reviewedPct)
  const needsAttention = stats.uploaded > 0 // tiene fotos esperando revisión ahora mismo

  // Stats de cada líder calculadas una sola vez acá, para poder buscar y
  // ordenar sin recalcularlas de nuevo en cada criterio.
  const leaderEntries = Object.entries(leaders).map(([cedula, data]) => ({
    cedula,
    name: data.name,
    affiliates: data.affiliates,
    stats: statsFor(data.affiliates),
  }))

  const visibleLeaders = leaderEntries
    .filter((l) => leaderSearch === '' || l.name.toLowerCase().includes(leaderSearch.toLowerCase()))
    .sort((a, b) => {
      if (leaderSort === 'approved_desc') return b.stats.approved - a.stats.approved
      if (leaderSort === 'rejected_desc') return b.stats.rejected - a.stats.rejected
      if (leaderSort === 'uploaded_desc') return b.stats.uploaded - a.stats.uploaded
      return a.name.localeCompare(b.name, 'es')
    })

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
          <div className="flex flex-wrap gap-2 mb-1">
            <input
              type="text"
              placeholder="Buscar líder..."
              value={leaderSearch}
              onChange={(e) => setLeaderSearch(e.target.value)}
              className="flex-1 min-w-40 border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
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

          {visibleLeaders.map((l) => (
            <LeaderGroup
              key={l.cedula}
              cedula={l.cedula}
              name={l.name}
              affiliates={l.affiliates}
              photoUrls={photoUrls}
              onDecision={onDecision}
              onPreview={onPreview}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function LeaderGroup({ cedula, name, affiliates, photoUrls, onDecision, onPreview }) {
  const [expanded, setExpanded] = useState(false)
  const stats = statsFor(affiliates)
  const colors = progressColors(stats.reviewedPct)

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
          {affiliates.map((affiliate) => (
            <AffiliateRow
              key={affiliate.personCedula}
              affiliate={affiliate}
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
          onClick={() => onPreview(affiliate)}
          className="w-12 h-12 rounded object-cover border border-gray-200 cursor-pointer hover:opacity-80 flex-shrink-0"
        />
      ) : (
        <div className="w-12 h-12 rounded bg-gray-100 flex-shrink-0"></div>
      )}

      <div className="flex-1 min-w-0">
        <PersonLink cedula={affiliate.personCedula} className="text-sm font-medium">
          {affiliate.person.firstName} {affiliate.person.lastName}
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
        </div>
      )}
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