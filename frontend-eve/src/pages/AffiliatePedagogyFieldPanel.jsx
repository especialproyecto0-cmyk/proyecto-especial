import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import { uploadAffiliatePedagogyPhoto } from '../utils/photoUpload.js'
import { fullName, AFFILIATE_FLAG_REASONS, AFFILIATE_FLAG_REASON_LABEL } from '../utils/pedagogyUtils.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import PhotoThumb from './PhotoThumb.jsx'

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

  // Subida "de una vez": tocar la fila de un afiliado abre directo la cámara
  // (o el selector de fotos) y, apenas se elige la foto, se sube sola — sin
  // pantalla intermedia ni botón de "Guardar" aparte.
  const [uploadingCedula, setUploadingCedula] = useState(null)
  const [removingCedula, setRemovingCedula] = useState(null)
  const [errorByCedula, setErrorByCedula] = useState({})
  const [viewingPhoto, setViewingPhoto] = useState(null) // { url, caption } abierta en el visor
  // Fotos recién subidas: se muestran con la copia local (al instante, sin
  // volver a pedirla) — estas direcciones se liberan al salir del líder.
  const localUrls = useRef([])
  const [search, setSearch] = useState('')
  const [affiliateChip, setAffiliateChip] = useState('all')

  // Grupos de Coordinador colapsados/expandidos en la lista de líderes — con
  // una búsqueda activa siempre se muestran todos, sin importar este estado.
  const [expandedCoordinators, setExpandedCoordinators] = useState({})

  // "Marcar para eliminar" — un formulario chiquito que se abre debajo de la
  // fila del afiliado, sin tapar el botón de tomar foto (son acciones
  // independientes). No borra nada: solo deja la marca para que el Admin la
  // revise en su Excel (ver AffiliatePedagogyAdminPanel).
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

  // Se dispara apenas se elige/toma la foto (el <input type=file> queda
  // escondido dentro de un <label> que envuelve toda la fila del afiliado) —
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
      // Ya quedó guardada en el servidor: se ve de una vez en la fila, para
      // que el pedagogo confirme qué subió (tocarla la abre en grande).
      const localUrl = URL.createObjectURL(file)
      localUrls.current.push(localUrl)
      setAffiliates((prev) =>
        prev.map((a) =>
          a.personCedula === affiliate.personCedula
            ? { ...a, hasPhoto: true, photoUrl: localUrl, thumbUrl: localUrl, justUploaded: true, uploadedByOther: false }
            : a,
        ),
      )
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
      setFlaggingCedula(null)
    } catch (err) {
      setFlagError(err.response?.data?.message || 'No se pudo marcar')
    } finally {
      setSavingFlag(false)
    }
  }

  async function handleUnflag(affiliate) {
    setSavingFlag(true)
    setFlagError('')
    try {
      await api.delete(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/flag`)
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === affiliate.personCedula ? { ...a, flagReason: null, flagComment: null } : a)),
      )
    } catch (err) {
      setFlagError(err.response?.data?.message || 'No se pudo desmarcar')
    } finally {
      setSavingFlag(false)
    }
  }

  // Por si se equivocó de persona al tomar la foto — la quita y la fila vuelve
  // a quedar en blanco, lista para tomarla de nuevo. Solo las suyas: la que
  // subió otro Pedagogo solo la quita el Admin.
  async function handleRemovePhoto(affiliate) {
    if (!confirm('¿Quitar esta foto? El afiliado queda sin foto en esta ronda.')) return
    setRemovingCedula(affiliate.personCedula)
    try {
      await api.delete(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/photo`, { params: { roundId } })
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === affiliate.personCedula ? { ...a, hasPhoto: false, photoUrl: null, justUploaded: false } : a)),
      )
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

  const affiliateChips = chipOptions(affiliates, AFFILIATE_CHIPS, affiliateChip)
  const shownAffiliates = applyChip(affiliates, AFFILIATE_CHIPS, affiliateChip)
  const {
    visible: visibleAffiliates,
    remaining: remainingAffiliates,
    showMore: showMoreAffiliates,
  } = useShowMore(shownAffiliates, `${selectedLeader?.personCedula}|${affiliateChip}`)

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

  // Detalle de un líder: lista de sus afiliados — tocar cualquier fila abre
  // directo la cámara/selector de fotos y sube de una vez (sin pantalla
  // intermedia); tocar una fila que ya tiene foto la reemplaza en esta ronda
  // (si la subió él — la de otro Pedagogo queda bloqueada, solo el Admin la quita).
  if (selectedLeader) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <button onClick={closeLeader} className="text-sm text-purple-600 hover:underline mb-3">
          ← Volver a la lista de líderes
        </button>

        <p className="font-medium text-gray-800 mb-1">{fullName(selectedLeader.person)}</p>
        <p className="text-xs text-gray-500 mb-4">CC {selectedLeader.personCedula} — {currentRound?.name}</p>

        {loadingAffiliates ? (
          <p className="text-sm text-gray-500">Cargando afiliados...</p>
        ) : affiliates.length === 0 ? (
          <p className="text-sm text-gray-400">Este líder no tiene afiliados registrados.</p>
        ) : (
          <div className="space-y-1">
            <FilterChips options={affiliateChips} active={affiliateChip} onSelect={setAffiliateChip} className="mb-2" />
            {visibleAffiliates.map((a) => {
              const isUploading = uploadingCedula === a.personCedula
              const isFlagging = flaggingCedula === a.personCedula
              // La subió otro Pedagogo: se ve, pero no se cambia ni se quita (solo el Admin)
              const locked = a.hasPhoto && a.uploadedByOther
              return (
                <div key={a.personCedula} className="rounded border border-gray-100">
                  {a.flagReason ? (
                    // Marcado para eliminar: no tiene sentido tomarle foto, así que
                    // ni se muestra la opción — fila fija, no es un botón de nada.
                    <div className="w-full flex items-center justify-between px-3 py-2 opacity-75">
                      <div className="min-w-0">
                        <p className="text-sm text-gray-800 truncate">{fullName(a.person)}</p>
                        <p className="text-xs text-gray-400">CC {a.personCedula}</p>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-red-100 text-red-700 border-red-300 shrink-0 ml-2">
                        🚩 Para eliminar
                      </span>
                    </div>
                  ) : (
                    // Tocar el renglón abre la cámara directo (tiene a la persona en frente);
                    // el cuadrito 🖼️ de la derecha, la galería. Con un solo botón sin
                    // "capture", Android abre solo la galería y no deja tomar la foto.
                    <div className="flex items-center">
                      <label
                        className={`flex-1 min-w-0 flex items-center justify-between text-left px-3 py-2 ${
                          isUploading ? 'opacity-60' : locked ? '' : 'hover:bg-gray-50 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {a.hasPhoto && a.photoUrl && (
                            // Tocar la miniatura la abre en grande; tocar el resto del renglón sigue
                            // siendo para (re)tomar la foto.
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                setViewingPhoto({ url: a.photoUrl, caption: fullName(a.person) })
                              }}
                              aria-label={`Ver la foto de ${fullName(a.person)}`}
                              className="shrink-0"
                            >
                              <PhotoThumb
                                thumbUrl={a.thumbUrl}
                                url={a.photoUrl}
                                className={`object-cover rounded border ${a.justUploaded ? 'w-12 h-12 border-green-400' : 'w-9 h-9 border-gray-200'}`}
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm text-gray-800 truncate">{fullName(a.person)}</p>
                            <p className="text-xs text-gray-400">CC {a.personCedula}</p>
                            {errorByCedula[a.personCedula] && <p className="text-xs text-red-600 mt-0.5">{errorByCedula[a.personCedula]}</p>}
                          </div>
                        </div>
                        {isUploading ? (
                          <span className="text-xs text-purple-600 shrink-0 ml-2">Subiendo...</span>
                        ) : a.hasPhoto ? (
                          <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-green-100 text-green-800 border-green-300 shrink-0 ml-2">
                            {a.justUploaded ? '✓ Subida' : 'Con foto'}
                          </span>
                        ) : (
                          <span className="text-xs px-2 py-0.5 rounded-full border bg-purple-50 text-purple-700 border-purple-200 shrink-0 ml-2">
                            📷 Tomar foto
                          </span>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          disabled={isUploading || locked}
                          onChange={(e) => {
                            handleCapture(a, e.target.files[0])
                            e.target.value = ''
                          }}
                          className="hidden"
                          aria-label={`Tomar la foto de ${fullName(a.person)} con la cámara`}
                        />
                      </label>
                      {!locked && (
                        <label
                          className={`shrink-0 w-11 h-11 mr-1 rounded-lg border border-gray-300 bg-white flex items-center justify-center text-lg ${
                            isUploading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-gray-50'
                          }`}
                        >
                          <span aria-hidden="true">🖼️</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploading}
                            onChange={(e) => {
                              handleCapture(a, e.target.files[0])
                              e.target.value = ''
                            }}
                            className="hidden"
                            aria-label={`Elegir la foto de ${fullName(a.person)} de la galería`}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {/* Marcar para eliminar — acción aparte, no toca la foto. Si ya
                      tiene foto no tiene sentido marcarlo para eliminar. */}
                  {!isFlagging && a.flagReason && (
                    <div className="flex items-center justify-between px-3 pb-2 -mt-1">
                      <span className="text-xs text-red-600">🚩 Para eliminar: {AFFILIATE_FLAG_REASON_LABEL[a.flagReason] ?? a.flagReason}</span>
                      <button onClick={() => handleUnflag(a)} disabled={savingFlag} className="text-xs text-gray-400 hover:underline shrink-0 ml-2">
                        Quitar marca
                      </button>
                    </div>
                  )}
                  {!isFlagging && !a.flagReason && locked && (
                    <p className="px-3 pb-2 -mt-1 text-xs text-amber-700">
                      🔒 Subida por {a.uploadedByName || 'otro Pedagogo'} — solo el Admin puede quitarla o cambiarla.
                    </p>
                  )}
                  {!isFlagging && !a.flagReason && a.hasPhoto && !locked && (
                    <div className="flex items-center justify-between px-3 pb-2 -mt-1">
                      <span className="text-xs text-gray-400">Ya tiene foto — no se puede marcar para eliminar</span>
                      <button
                        onClick={() => handleRemovePhoto(a)}
                        disabled={removingCedula === a.personCedula}
                        className="text-xs text-gray-500 hover:underline shrink-0 ml-2 disabled:opacity-50"
                      >
                        {removingCedula === a.personCedula ? 'Quitando...' : 'Quitar foto'}
                      </button>
                    </div>
                  )}
                  {!isFlagging && !a.flagReason && !a.hasPhoto && (
                    <div className="px-3 pb-2 -mt-1">
                      <button onClick={() => openFlagForm(a)} className="text-xs text-red-600 hover:underline">
                        Marcar para eliminar
                      </button>
                    </div>
                  )}
                  {isFlagging && (
                    <div className="px-3 pb-3 pt-2 border-t border-gray-100 space-y-2">
                      <select
                        value={flagReason}
                        onChange={(e) => setFlagReason(e.target.value)}
                        className="w-full text-xs border border-gray-300 rounded px-2 py-1.5"
                      >
                        <option value="">Elige un motivo...</option>
                        {AFFILIATE_FLAG_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      {flagReason === 'otro' && (
                        <input
                          type="text"
                          placeholder="Explica brevemente"
                          value={flagComment}
                          onChange={(e) => setFlagComment(e.target.value)}
                          className="w-full text-xs border border-gray-300 rounded px-2 py-1.5"
                        />
                      )}
                      {flagError && <p className="text-xs text-red-600">{flagError}</p>}
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleSaveFlag(a)}
                          disabled={!flagReason || savingFlag}
                          className="text-xs bg-red-600 text-white px-3 py-1 rounded disabled:opacity-50"
                        >
                          {savingFlag ? 'Guardando...' : 'Marcar'}
                        </button>
                        <button onClick={closeFlagForm} className="text-xs text-gray-500">
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            {shownAffiliates.length === 0 && <p className="text-sm text-gray-400">Nadie en este filtro.</p>}
            <ShowMoreButton remaining={remainingAffiliates} onClick={showMoreAffiliates} />
          </div>
        )}
        {viewingPhoto && <PhotoViewer photos={[viewingPhoto]} index={0} onClose={() => setViewingPhoto(null)} />}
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
