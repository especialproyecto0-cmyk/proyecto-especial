import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import { uploadAffiliatePedagogyPhoto } from '../utils/photoUpload.js'
import { fullName } from '../utils/pedagogyUtils.js'
import useShowMore from '../hooks/useShowMore.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { chipOptions } from '../utils/showMore.js'
import { matchesAffiliate, photoProgress } from '../utils/affiliateSearch.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import AffiliatePedagogyCard from './AffiliatePedagogyCard.jsx'

// Filtros de los afiliados de un líder: a quién le falta la foto en esta ronda.
const AFFILIATE_CHIPS = [
  { id: 'missing', label: 'Sin foto', match: (a) => !a.hasPhoto && !a.flagReason },
  { id: 'done', label: 'Con foto', match: (a) => a.hasPhoto && !a.flagReason },
  { id: 'flagged', label: 'Para eliminar', match: (a) => !!a.flagReason },
]

// Una ronda queda cerrada para un líder cuando el Admin lo pasa a una ronda
// más nueva (ver getMaxRoundIdByLeader en el servidor). Si todos los líderes
// de este pedagogo en esa ronda ya pasaron, la ronda entera queda cerrada.
const isOpen = (round) => round.openLeaders !== 0
const closedNote = (n) =>
  `${n === 1 ? '1 líder de esta ronda ya pasó' : `${n} líderes de esta ronda ya pasaron`} a una ronda más nueva — por eso no ${n === 1 ? 'sale' : 'salen'} aquí.`

// Panel de campo de Pedagogía de Afiliados — completamente separado del de
// Líderes. Acá no hay notas ni preguntas: por cada afiliado del líder que le
// tocó, el Pedagogo solo sube UNA foto. La ronda define qué tan "en blanco"
// ve cada afiliado (una ronda nueva nunca muestra la foto de una ronda anterior).
function AffiliatePedagogyFieldPanel() {
  const [rounds, setRounds] = useState([])
  const [loadingRounds, setLoadingRounds] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [roundId, setRoundId] = useState(null)

  const [leaders, setLeaders] = useState([])
  const [loadingLeaders, setLoadingLeaders] = useState(false)
  const [selectedLeader, setSelectedLeader] = useState(null)

  const [affiliates, setAffiliates] = useState([])
  const [loadingAffiliates, setLoadingAffiliates] = useState(false)

  // Subida "de una vez": "Tomar foto" abre la cámara (o "Galería" las fotos
  // guardadas) y, apenas se elige la foto, se sube sola — sin pantalla
  // intermedia ni botón de "Guardar" aparte.
  const [uploadingCedula, setUploadingCedula] = useState(null)
  const [removingCedula, setRemovingCedula] = useState(null)
  const [errorByCedula, setErrorByCedula] = useState({})
  const [viewingPhoto, setViewingPhoto] = useState(null) // { url, caption } abierta en el visor
  // Fotos recién subidas: se muestran con la copia local (al instante, sin
  // volver a pedirla) — estas direcciones se liberan al salir del líder.
  const localUrls = useRef([])
  // "¿Quitar esta foto?" con el diálogo de la app (no el del navegador)
  const [confirm, confirmDialog] = useConfirm()
  const [search, setSearch] = useState('')
  const [affiliateChip, setAffiliateChip] = useState('all')
  // Buscador de afiliados del líder abierto (nombre o cédula, sin tildes)
  const [affiliateSearch, setAffiliateSearch] = useState('')
  // A quién se le acaba de hacer algo (foto, marca): sigue a la vista aunque ya
  // no sea del filtro (ej. en "Sin foto", recién tomada), para que se vea que
  // quedó. Se olvida al cambiar de filtro, de búsqueda o de líder.
  const [keptCedulas, setKeptCedulas] = useState(() => new Set())
  const keep = (cedula) => setKeptCedulas((prev) => new Set(prev).add(cedula))

  // Grupos de Coordinador colapsados/expandidos en la lista de líderes — con
  // una búsqueda activa siempre se muestran todos, sin importar este estado.
  const [expandedCoordinators, setExpandedCoordinators] = useState({})

  // "Marcar para eliminar" — se abre dentro de la tarjeta del afiliado, con
  // opciones grandes, en lugar de los botones de la foto. No borra nada: solo
  // deja la marca para que el Admin la revise en su Excel (ver
  // AffiliatePedagogyAdminPanel).
  const [flaggingCedula, setFlaggingCedula] = useState(null)
  const [flagReason, setFlagReason] = useState('')
  const [flagComment, setFlagComment] = useState('')
  const [savingFlag, setSavingFlag] = useState(false)
  const [flagError, setFlagError] = useState('')

  function fetchRounds() {
    api
      .get('/affiliate-pedagogy/my-rounds')
      .then((res) => {
        setRounds(res.data)
        // Entra directo si hay una sola ronda en la que puede trabajar
        const open = res.data.filter(isOpen)
        if (open.length === 1) setRoundId(open[0].id)
        setLoadingRounds(false)
      })
      .catch(() => {
        setLoadError(true)
        setLoadingRounds(false)
      })
  }

  // Para el botón "Reintentar" — el mount ya arranca en loading/sin error.
  function loadRounds() {
    setLoadingRounds(true)
    setLoadError(false)
    fetchRounds()
  }

  useEffect(fetchRounds, [])

  function releaseLocalUrls() {
    localUrls.current.forEach((url) => URL.revokeObjectURL(url))
    localUrls.current = []
  }
  useEffect(() => releaseLocalUrls, [])

  useEffect(() => {
    if (!roundId) return
    Promise.resolve().then(() => {
      setLoadingLeaders(true)
      setSelectedLeader(null)
    })
    api
      .get('/affiliate-pedagogy/my-leaders', { params: { roundId } })
      .then((res) => setLeaders(res.data))
      .finally(() => setLoadingLeaders(false))
  }, [roundId])

  function openLeader(leader) {
    setSelectedLeader(leader)
    setAffiliateChip('all')
    setAffiliateSearch('')
    setKeptCedulas(new Set())
    setLoadingAffiliates(true)
    api
      .get(`/affiliate-pedagogy/leaders/${leader.personCedula}/affiliates`, { params: { roundId } })
      .then((res) => setAffiliates(res.data))
      .catch(() => setAffiliates([]))
      .finally(() => setLoadingAffiliates(false))
  }

  function closeLeader() {
    setSelectedLeader(null)
    setAffiliates([])
    setViewingPhoto(null)
    releaseLocalUrls()
  }

  // Se dispara apenas se toma/elige la foto (los <input type=file> van
  // escondidos dentro de los botones "Tomar foto" y "Galería" de la tarjeta) —
  // sin pantalla intermedia ni confirmación aparte.
  async function handleCapture(affiliate, file) {
    if (!file) return
    setUploadingCedula(affiliate.personCedula)
    setErrorByCedula((prev) => {
      const next = { ...prev }
      delete next[affiliate.personCedula]
      return next
    })
    try {
      await uploadAffiliatePedagogyPhoto(affiliate.personCedula, roundId, file)
      // Ya quedó guardada en el servidor: se ve de una vez en la tarjeta, para
      // que el pedagogo confirme qué subió (tocarla la abre en grande).
      const localUrl = URL.createObjectURL(file)
      localUrls.current.push(localUrl)
      setAffiliates((prev) =>
        prev.map((a) =>
          a.personCedula === affiliate.personCedula
            ? {
                ...a,
                hasPhoto: true,
                photoUrl: localUrl,
                thumbUrl: localUrl,
                justUploaded: true,
                uploadedByOther: false,
                uploadedAt: new Date().toISOString(),
              }
            : a,
        ),
      )
      keep(affiliate.personCedula)
    } catch (err) {
      setErrorByCedula((prev) => ({ ...prev, [affiliate.personCedula]: err.message || 'No se pudo subir la foto' }))
    } finally {
      setUploadingCedula(null)
    }
  }

  function openFlagForm(affiliate) {
    setFlaggingCedula(affiliate.personCedula)
    setFlagReason(affiliate.flagReason || '')
    setFlagComment(affiliate.flagComment || '')
    setFlagError('')
  }

  function closeFlagForm() {
    setFlaggingCedula(null)
  }

  async function handleSaveFlag(affiliate) {
    if (!flagReason) return
    setSavingFlag(true)
    setFlagError('')
    try {
      await api.patch(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/flag`, {
        roundId,
        reason: flagReason,
        comment: flagComment,
      })
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === affiliate.personCedula ? { ...a, flagReason, flagComment: flagComment.trim() || null } : a)),
      )
      keep(affiliate.personCedula)
      setFlaggingCedula(null)
    } catch (err) {
      setFlagError(err.response?.data?.message || 'No se pudo marcar')
    } finally {
      setSavingFlag(false)
    }
  }

  async function handleUnflag(affiliate) {
    setSavingFlag(true)
    setErrorByCedula((prev) => {
      const next = { ...prev }
      delete next[affiliate.personCedula]
      return next
    })
    try {
      await api.delete(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/flag`)
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === affiliate.personCedula ? { ...a, flagReason: null, flagComment: null } : a)),
      )
      keep(affiliate.personCedula)
    } catch (err) {
      setErrorByCedula((prev) => ({ ...prev, [affiliate.personCedula]: err.response?.data?.message || 'No se pudo quitar la marca' }))
    } finally {
      setSavingFlag(false)
    }
  }

  // Por si se equivocó de persona al tomar la foto — la quita y la tarjeta vuelve
  // a quedar en blanco, lista para tomarla de nuevo. Solo las suyas: la que
  // subió otro Pedagogo solo la quita el Admin.
  async function handleRemovePhoto(affiliate) {
    const ok = await confirm({
      title: '¿Quitar esta foto?',
      message: `${fullName(affiliate.person)} queda sin foto en esta ronda.`,
      confirmLabel: 'Quitar foto',
      danger: true,
    })
    if (!ok) return
    setRemovingCedula(affiliate.personCedula)
    try {
      await api.delete(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/photo`, { params: { roundId } })
      setAffiliates((prev) =>
        prev.map((a) =>
          a.personCedula === affiliate.personCedula ? { ...a, hasPhoto: false, photoUrl: null, thumbUrl: null, uploadedAt: null, justUploaded: false } : a,
        ),
      )
      keep(affiliate.personCedula)
    } catch (err) {
      setErrorByCedula((prev) => ({ ...prev, [affiliate.personCedula]: err.response?.data?.message || 'No se pudo quitar la foto' }))
    } finally {
      setRemovingCedula(null)
    }
  }

  function toggleCoordinator(coordinatorCedula) {
    setExpandedCoordinators((prev) => ({ ...prev, [coordinatorCedula]: !prev[coordinatorCedula] }))
  }

  const filteredLeaders = leaders.filter((l) => {
    if (search === '') return true
    const q = search.toLowerCase()
    const leaderName = fullName(l.person).toLowerCase()
    const coordinatorName = fullName(l.coordinator?.person).toLowerCase()
    return (
      leaderName.includes(q) || l.personCedula.includes(search) || coordinatorName.includes(q) || l.coordinatorCedula.includes(search)
    )
  })

  // Agrupados por Coordinador — ya vienen ordenados así desde el backend
  // (getMyLeaders ordena por nombre de coordinador y luego de líder).
  const leaderGroups = []
  for (const l of filteredLeaders) {
    const last = leaderGroups[leaderGroups.length - 1]
    if (last && last.coordinatorCedula === l.coordinatorCedula) {
      last.leaders.push(l)
    } else {
      leaderGroups.push({ coordinatorCedula: l.coordinatorCedula, coordinator: l.coordinator, leaders: [l] })
    }
  }

  function changeAffiliateChip(id) {
    setAffiliateChip(id)
    setKeptCedulas(new Set())
  }
  function changeAffiliateSearch(value) {
    setAffiliateSearch(value)
    setKeptCedulas(new Set())
  }

  // Búsqueda primero (los filtros cuentan solo lo encontrado), luego el filtro
  const searchedAffiliates = affiliates.filter((a) => matchesAffiliate(a, affiliateSearch))
  const affiliateChips = chipOptions(searchedAffiliates, AFFILIATE_CHIPS, affiliateChip)
  const activeChip = AFFILIATE_CHIPS.find((d) => d.id === affiliateChip)
  const shownAffiliates = searchedAffiliates.filter((a) => !activeChip || activeChip.match(a) || keptCedulas.has(a.personCedula))
  const {
    visible: visibleAffiliates,
    remaining: remainingAffiliates,
    showMore: showMoreAffiliates,
  } = useShowMore(shownAffiliates, `${selectedLeader?.personCedula}|${affiliateChip}|${affiliateSearch}`)

  if (loadingRounds) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  if (loadError) {
    return (
      <div className="p-4 text-center text-gray-500">
        <p className="mb-2">No se pudo cargar tu ronda asignada. Revisa tu conexión.</p>
        <button onClick={loadRounds} className="text-purple-600 underline text-sm">
          Reintentar
        </button>
      </div>
    )
  }

  if (rounds.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Pedagogía de Afiliados</p>
        <p className="text-sm text-gray-400">Todavía no tienes ningún líder asignado — pídele al Admin que te asigne uno.</p>
      </div>
    )
  }

  if (!roundId) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-3">Elige una ronda</p>
        <div className="space-y-2">
          {rounds.map((r) =>
            isOpen(r) ? (
              <button
                key={r.id}
                onClick={() => setRoundId(r.id)}
                className="w-full text-left px-3 py-2 rounded border border-gray-200 hover:bg-gray-50 text-sm text-gray-800"
              >
                {r.name}
                {r.openLeaders != null && <span className="block text-xs text-gray-400">{r.openLeaders} líder(es)</span>}
              </button>
            ) : (
              <div key={r.id} className="px-3 py-2 rounded border border-gray-100 bg-gray-50 text-sm text-gray-400">
                {r.name} — cerrada
                <span className="block text-xs">Tus líderes de esta ronda ya pasaron a una ronda más nueva.</span>
              </div>
            ),
          )}
        </div>
      </div>
    )
  }

  const currentRound = rounds.find((r) => r.id === roundId)

  // Detalle de un líder: arriba quién es y cuánto lleva; el buscador y los
  // filtros quedan pegados arriba al bajar; una tarjeta por afiliado con el
  // nombre completo y botones grandes (ver AffiliatePedagogyCard).
  if (selectedLeader) {
    const progress = photoProgress(affiliates)
    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-surface rounded-card shadow-card-sm p-4">
          <button onClick={closeLeader} className="min-h-9 text-sm text-purple-600 hover:underline">
            ← Volver a la lista de líderes
          </button>
          <p className="text-xs uppercase tracking-wide text-ink-2 mt-1">Líder</p>
          <p className="text-[17px] font-semibold leading-snug text-ink break-words">{fullName(selectedLeader.person)}</p>
          <p className="text-[13px] text-ink-2 mt-0.5">
            CC {selectedLeader.personCedula} · {currentRound?.name}
          </p>
          {affiliates.length > 0 && (
            <div className="mt-3">
              <div className="flex justify-between text-[13px] text-ink-2">
                <span>
                  <b className="text-ink">{progress.done}</b> de {progress.target} con foto
                  {progress.flagged > 0 && ` · ${progress.flagged} para eliminar`}
                </span>
                <span>{progress.percent}%</span>
              </div>
              <div
                className="h-1.5 rounded-full bg-field mt-1.5 overflow-hidden"
                role="progressbar"
                aria-label="Afiliados con foto"
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-ok transition-all duration-500" style={{ width: `${progress.percent}%` }} />
              </div>
            </div>
          )}
        </div>

        {loadingAffiliates ? (
          <p className="text-sm text-ink-2 mt-4">Cargando afiliados...</p>
        ) : affiliates.length === 0 ? (
          <p className="text-sm text-ink-2 mt-4">Este líder no tiene afiliados registrados.</p>
        ) : (
          <>
            {/* Buscador y filtros pegados arriba al bajar (debajo de los avisos de arriba, si hay) */}
            <div
              className="sticky z-20 -mx-4 md:-mx-6 px-4 md:px-6 pt-3 pb-2 bg-canvas/95 backdrop-blur border-b border-hairline"
              style={{ top: 'var(--top-banners-h, 0px)' }}
            >
              <div className="relative">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="9" cy="9" r="6" />
                  <path d="m14 14 4 4" strokeLinecap="round" />
                </svg>
                <input
                  type="search"
                  enterKeyHint="search"
                  placeholder="Buscar por nombre o cédula"
                  aria-label="Buscar afiliado por nombre o cédula"
                  value={affiliateSearch}
                  onChange={(e) => changeAffiliateSearch(e.target.value)}
                  className="w-full h-11 rounded-card-sm bg-surface shadow-card-sm pl-10 pr-11 text-[16px] text-ink placeholder:text-ink-2/80 focus:outline-none focus:ring-2 focus:ring-purple-300 [&::-webkit-search-cancel-button]:appearance-none"
                />
                {affiliateSearch && (
                  <button
                    type="button"
                    onClick={() => changeAffiliateSearch('')}
                    aria-label="Borrar la búsqueda"
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-ink-2 hover:text-ink"
                  >
                    <span className="w-6 h-6 rounded-full bg-field flex items-center justify-center text-sm" aria-hidden="true">
                      ×
                    </span>
                  </button>
                )}
              </div>
              <FilterChips options={affiliateChips} active={affiliateChip} onSelect={changeAffiliateChip} className="mt-2" />
              {affiliateSearch.trim() && (
                <p className="text-xs text-ink-2 mt-1" role="status">
                  {searchedAffiliates.length.toLocaleString('es-CO')} de {affiliates.length.toLocaleString('es-CO')} afiliados
                </p>
              )}
            </div>

            <div className="space-y-2 mt-2">
              {visibleAffiliates.map((a) => (
                <AffiliatePedagogyCard
                  key={a.personCedula}
                  affiliate={a}
                  query={affiliateSearch}
                  uploading={uploadingCedula === a.personCedula}
                  removing={removingCedula === a.personCedula}
                  error={errorByCedula[a.personCedula]}
                  flag={{
                    open: flaggingCedula === a.personCedula,
                    reason: flagReason,
                    comment: flagComment,
                    saving: savingFlag,
                    error: flaggingCedula === a.personCedula ? flagError : '',
                  }}
                  onPick={(file) => handleCapture(a, file)}
                  onView={() => setViewingPhoto({ url: a.photoUrl, caption: fullName(a.person) })}
                  onRemove={() => handleRemovePhoto(a)}
                  onOpenFlag={() => openFlagForm(a)}
                  onFlagReason={setFlagReason}
                  onFlagComment={setFlagComment}
                  onSaveFlag={() => handleSaveFlag(a)}
                  onCloseFlag={closeFlagForm}
                  onUnflag={() => handleUnflag(a)}
                />
              ))}
              {shownAffiliates.length === 0 && (
                <p className="text-sm text-ink-2 py-4 text-center">
                  {affiliateSearch.trim() ? `Nadie con «${affiliateSearch.trim()}» en este líder.` : 'Nadie en este filtro.'}
                </p>
              )}
              <ShowMoreButton remaining={remainingAffiliates} onClick={showMoreAffiliates} />
            </div>
          </>
        )}
        {viewingPhoto && <PhotoViewer photos={[viewingPhoto]} index={0} onClose={() => setViewingPhoto(null)} />}
        {confirmDialog}
      </div>
    )
  }

  // Lista de líderes asignados en esta ronda
  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center justify-between mb-1">
        <p className="font-medium text-gray-800">Pedagogía de Afiliados</p>
        {rounds.length > 1 && (
          <button onClick={() => setRoundId(null)} className="text-xs text-purple-600 hover:underline shrink-0">
            Cambiar ronda
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-3">{currentRound?.name} — {leaders.length} líder(es) asignados a ti.</p>
      {currentRound?.closedLeaders > 0 && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2 mb-3">{closedNote(currentRound.closedLeaders)}</p>
      )}

      <input
        type="text"
        placeholder="Buscar líder o coordinador..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {loadingLeaders ? (
        <p className="text-sm text-gray-500">Cargando...</p>
      ) : leaders.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no tienes ningún líder asignado en esta ronda.</p>
      ) : filteredLeaders.length === 0 ? (
        <p className="text-sm text-gray-400">Nadie coincide</p>
      ) : (
        <div className="space-y-2">
          {leaderGroups.map((group) => {
            const isExpanded = search !== '' || !!expandedCoordinators[group.coordinatorCedula]
            return (
              <div key={group.coordinatorCedula} className="border border-gray-100 rounded">
                <button
                  onClick={() => toggleCoordinator(group.coordinatorCedula)}
                  className="w-full text-left px-3 py-2 bg-purple-50 rounded flex items-center justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide truncate">
                      Coordinador: {fullName(group.coordinator?.person) || '—'} — CC {group.coordinatorCedula}
                    </p>
                    {group.coordinator?.person?.phone && <p className="text-xs text-purple-500">Tel: {group.coordinator.person.phone}</p>}
                  </div>
                  <span className="text-xs text-purple-600 shrink-0 ml-2">
                    {group.leaders.length} líder(es) {isExpanded ? '▾' : '▸'}
                  </span>
                </button>
                {isExpanded && (
                  <div className="space-y-1 p-1">
                    {group.leaders.map((l) => (
                      <button
                        key={l.personCedula}
                        onClick={() => openLeader(l)}
                        className="w-full text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
                      >
                        <p className="text-sm text-gray-800">{fullName(l.person)}</p>
                        <p className="text-xs text-gray-400">CC {l.personCedula}</p>
                        {l.person?.phone && <p className="text-xs text-gray-400">Tel: {l.person.phone}</p>}
                        {l.person?.address && <p className="text-xs text-gray-400">Dir: {l.person.address}</p>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default AffiliatePedagogyFieldPanel
