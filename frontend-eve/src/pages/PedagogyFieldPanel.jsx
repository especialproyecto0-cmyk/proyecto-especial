import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { uploadPedagogyPhoto } from '../utils/photoUpload.js'
import { STATUS_OPTIONS, PEDAGOGY_STATUS_CHIPS, fullName, myVisitsText } from '../utils/pedagogyUtils.js'
import { StatusBadge, NoteHistoryList } from './pedagogyShared.jsx'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import PedagogyMap from './PedagogyMap.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import AddressInput from './AddressInput.jsx'
import NeighborhoodField from './NeighborhoodField.jsx'
import { cellphoneProblem, cleanPhone } from '../utils/addressFormat.js'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Panel de campo del Pedagogo: lista los Líderes de sus Coordinadores
// asignados, y por cada uno deja ver el historial de visitas y agregar una
// nota nueva (con fotos opcionales del líder y de su casa).
// Foto opcional de la nota: dos botones cortos en vez de la casilla de archivo
// del celular (su texto, "Seleccionar archivo ningún archivo seleccionado", se
// salía de la pantalla, y seguía mostrando la foto de la nota anterior aunque
// ya no se fuera a subir). "Cámara" abre la cámara directo — en varios Android,
// con un solo botón solo sale la galería. La casilla se vacía después de cada
// elección, así se puede volver a elegir la misma foto.
function PhotoPicker({ label, who, preview, disabled, onPick, onView }) {
  const pick = (e) => {
    const file = e.target.files?.[0] ?? null
    e.target.value = ''
    if (file) onPick(file)
  }
  const button = `flex-1 h-11 rounded-lg border border-purple-200 bg-purple-50 text-purple-700 text-[15px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap ${
    disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-purple-100'
  }`
  return (
    <div>
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      {preview ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={onView} aria-label={`Ver la foto ${who} en grande`} className="shrink-0">
            <img src={preview} alt={`Vista previa ${who}`} className="w-20 h-20 object-cover rounded-lg border border-gray-200" />
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-green-700">✓ Foto lista</p>
            <p className="text-xs text-gray-500">Se sube al guardar la nota. Tócala para verla en grande.</p>
            <button
              type="button"
              onClick={() => onPick(null)}
              disabled={disabled}
              className="h-9 -ml-1 px-1 text-sm text-red-600 hover:underline disabled:opacity-50"
              aria-label={`Quitar la foto ${who}`}
            >
              Quitar
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <label className={button}>
            <span aria-hidden="true">📷</span> Cámara
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={pick}
              disabled={disabled}
              className="hidden"
              aria-label={`Tomar la foto ${who} con la cámara`}
            />
          </label>
          <label className={button}>
            <span aria-hidden="true">🖼️</span> Galería
            <input
              type="file"
              accept="image/*"
              onChange={pick}
              disabled={disabled}
              className="hidden"
              aria-label={`Elegir la foto ${who} de la galería`}
            />
          </label>
        </div>
      )}
    </div>
  )
}

function PedagogyFieldPanel() {
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')
  const [selectedLeader, setSelectedLeader] = useState(null)
  const [showMap, setShowMap] = useState(false)

  const [notes, setNotes] = useState([])
  const [loadingNotes, setLoadingNotes] = useState(false)
  // «Los Pedagogos ven el historial de visitas» (Configuración del Admin). Apagado: en vez del historial,
  // solo cuántas veces lo visitó él mismo (myVisits). null = todavía no se sabe (se toma como apagado).
  const [historyOpen, setHistoryOpen] = useState(null)
  const [myVisits, setMyVisits] = useState(null)
  const [justSaved, setJustSaved] = useState(false)

  const [status, setStatus] = useState('ok')
  const [hasPublicity, setHasPublicity] = useState(null)
  const [addressCorrect, setAddressCorrect] = useState(null)
  // La dirección correcta, por partes (mismo formato que en Cargas y en la
  // ficha, ver AddressInput): "CALLE 45B #23-10, APTO 301".
  const [suggestedAddress, setSuggestedAddress] = useState('')
  const [suggestedAddressProblem, setSuggestedAddressProblem] = useState(null)
  // Si dice que la dirección está mal: 'known' = sabe la correcta (dirección +
  // barrio); 'unknown' = no vive ahí y no sabe la nueva (lo cuenta en la observación).
  const [addressMode, setAddressMode] = useState(null)
  const [suggestedNeighborhood, setSuggestedNeighborhood] = useState('')
  const [phoneCorrect, setPhoneCorrect] = useState(null)
  // Igual que la dirección: 'known' = sabe el número correcto; 'unknown' = no
  // sabe cuál es (o no lo pudo confirmar) y lo cuenta en la observación.
  const [phoneMode, setPhoneMode] = useState(null)
  const [viewingPhoto, setViewingPhoto] = useState(null) // { url, caption } abierta en el visor
  const [suggestedPhone, setSuggestedPhone] = useState('')
  const [observation, setObservation] = useState('')
  const [leaderPhotoFile, setLeaderPhotoFile] = useState(null)
  const [leaderPhotoPreview, setLeaderPhotoPreview] = useState(null)
  const [housePhotoFile, setHousePhotoFile] = useState(null)
  const [housePhotoPreview, setHousePhotoPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveStage, setSaveStage] = useState('idle') // 'idle' | 'saving' | 'photos'
  const [error, setError] = useState('')
  // Antes de guardar, se confirma qué estado quedó elegido — a veces se
  // olvida cambiar de "Seguro (todo bien)" a otra cosa antes de tocar
  // Guardar, y esto da una última oportunidad de darse cuenta.
  const [showConfirm, setShowConfirm] = useState(false)

  // Cuando dice "No" en dirección o teléfono, hace falta la corrección — si no,
  // no habría nada que aplicar después desde "Correcciones" en Admin.
  const addressCorrectionReady =
    addressCorrect !== false ||
    addressMode === 'unknown' ||
    (addressMode === 'known' && suggestedAddress !== '' && !suggestedAddressProblem && suggestedNeighborhood.trim() !== '')
  const phoneCorrectionReady =
    phoneCorrect !== false ||
    phoneMode === 'unknown' ||
    (phoneMode === 'known' && suggestedPhone.trim() !== '' && !cellphoneProblem(suggestedPhone))

  const canSave =
    hasPublicity !== null &&
    addressCorrect !== null &&
    phoneCorrect !== null &&
    observation.trim() !== '' &&
    addressCorrectionReady &&
    phoneCorrectionReady

  function fetchLeaders() {
    api
      .get('/pedagogy/my-leaders')
      .then((res) => {
        setLeaders(res.data)
        setLoading(false)
      })
      .catch(() => {
        setLoadError(true)
        setLoading(false)
      })
  }

  // Para el botón "Reintentar": vuelve a poner loading/loadError en su estado
  // inicial antes de pedir de nuevo (el mount ya arranca en ese estado, así
  // que no hace falta resetearlo ahí — solo aquí, donde sí puede venir de un error).
  function loadLeaders() {
    setLoading(true)
    setLoadError(false)
    fetchLeaders()
  }

  useEffect(() => {
    fetchLeaders()
    // Cómo está el interruptor del historial (para el mapa y el texto de arriba); al abrir un líder se vuelve a mirar
    api
      .get('/system/settings')
      .then((res) => setHistoryOpen(!!res.data?.pedagogosSeeHistory))
      .catch(() => setHistoryOpen(false))
  }, [])

  // Lo de un líder: primero sus propias visitas y cómo está el interruptor; con el historial abierto, las notas.
  // Si el Admin lo apagó mientras tanto, el servidor no da las notas y queda como apagado.
  async function loadVisits(cedula) {
    const mine = await api.get(`/pedagogy/leaders/${cedula}/my-visits`)
    setMyVisits(mine.data)
    setHistoryOpen(!!mine.data.historyOpen)
    if (!mine.data.historyOpen) {
      setNotes([])
      return
    }
    try {
      const res = await api.get(`/pedagogy/leaders/${cedula}/notes`)
      setNotes(res.data)
    } catch (err) {
      if (err?.response?.status !== 403) throw err
      setNotes([])
      setHistoryOpen(false)
    }
  }

  async function openLeader(leader) {
    setSelectedLeader(leader)
    setShowMap(false)
    resetForm()
    setLoadingNotes(true)
    setMyVisits(null)
    setJustSaved(false)
    try {
      await loadVisits(leader.personCedula)
    } catch {
      // Sin señal: se avisa en vez de decir «Todavía no lo has visitado»
      setMyVisits({ error: true })
    } finally {
      setLoadingNotes(false)
    }
  }

  function resetForm() {
    setStatus('ok')
    setHasPublicity(null)
    setAddressCorrect(null)
    setSuggestedAddress('')
    setSuggestedAddressProblem(null)
    setAddressMode(null)
    setSuggestedNeighborhood('')
    setPhoneCorrect(null)
    setPhoneMode(null)
    setSuggestedPhone('')
    setObservation('')
    setLeaderPhotoFile(null)
    setHousePhotoFile(null)
    setError('')
    if (leaderPhotoPreview) URL.revokeObjectURL(leaderPhotoPreview)
    if (housePhotoPreview) URL.revokeObjectURL(housePhotoPreview)
    setLeaderPhotoPreview(null)
    setHousePhotoPreview(null)
    setShowConfirm(false)
  }

  // file = null quita la foto elegida
  function pickPhoto(file, setFile, preview, setPreview) {
    if (preview) URL.revokeObjectURL(preview)
    setFile(file)
    setPreview(file ? URL.createObjectURL(file) : null)
  }

  function closeLeader() {
    setSelectedLeader(null)
    setNotes([])
  }

  // Una vez el POST de abajo responde bien, la nota YA quedó guardada en la
  // base — de ahí en adelante (fotos, refrescar la lista) cualquier falla es
  // solo cosmética. Antes, un error EN ESE TRAMO (típico en campo con mala
  // señal) mostraba el mismo "Error al guardar la nota" de siempre y dejaba
  // el formulario lleno invitando a tocar "Guardar" otra vez — eso creaba una
  // nota DUPLICADA, porque la primera ya se había guardado de verdad.
  async function handleSaveNote() {
    if (!selectedLeader || !canSave) return
    setSaving(true)
    setSaveStage('saving')
    setError('')

    let noteId
    try {
      const res = await api.post('/pedagogy/notes', {
        leaderCedula: selectedLeader.personCedula,
        status,
        hasPublicity,
        addressCorrect,
        addressUnknown: addressCorrect === false && addressMode === 'unknown',
        suggestedAddress: addressCorrect === false && addressMode === 'known' ? suggestedAddress : undefined,
        suggestedNeighborhood: addressCorrect === false && addressMode === 'known' ? suggestedNeighborhood.trim() : undefined,
        phoneCorrect,
        phoneUnknown: phoneCorrect === false && phoneMode === 'unknown',
        suggestedPhone: phoneCorrect === false && phoneMode === 'known' ? cleanPhone(suggestedPhone) : undefined,
        notes: observation.trim(),
      })
      noteId = res.data.id
    } catch (err) {
      setError(err.response?.data?.message || 'Error al guardar la nota')
      setSaving(false)
      setSaveStage('idle')
      return
    }

    // Las 2 fotos se comprimen y suben EN PARALELO (antes iban una tras otra,
    // que en una conexión de campo lenta se sentía como que se quedaba pensando).
    let photoError = false
    const uploads = []
    if (leaderPhotoFile) uploads.push(uploadPedagogyPhoto(noteId, 'leader', leaderPhotoFile))
    if (housePhotoFile) uploads.push(uploadPedagogyPhoto(noteId, 'house', housePhotoFile))
    if (uploads.length > 0) {
      setSaveStage('photos')
      try {
        await Promise.all(uploads)
      } catch {
        photoError = true
      }
    }

    // Refresca el historial (o sus visitas) de este líder, y su badge tanto en el detalle como en la lista
    try {
      await loadVisits(selectedLeader.personCedula)
    } catch {
      // no es grave — se vuelve a cargar solo al reabrir este líder
    }
    setJustSaved(true)
    setSelectedLeader((prev) => ({ ...prev, pedagogyStatus: status }))
    setLeaders((prev) => prev.map((l) => (l.personCedula === selectedLeader.personCedula ? { ...l, pedagogyStatus: status } : l)))
    resetForm()

    if (photoError) {
      setError('La nota se guardó, pero una foto no se pudo subir por la conexión — puedes agregarla en una nota nueva.')
    }

    setSaving(false)
    setSaveStage('idle')
  }

  const searchedLeaders = leaders.filter((l) => {
    return matchesWords(search, fullName(l.person), l.personCedula)
  })
  // Filtros por estado (ej. "Sin visitar") y la lista de a 20 con "Ver más":
  // con 100 líderes ya no hay que bajar 11 pantallas para encontrar a alguien.
  const chips = chipOptions(searchedLeaders, PEDAGOGY_STATUS_CHIPS, chip)
  const filteredLeaders = applyChip(searchedLeaders, PEDAGOGY_STATUS_CHIPS, chip)
  const { visible: visibleLeaders, remaining, showMore } = useShowMore(filteredLeaders, `${search}|${chip}`)

  // Agrupados por Coordinador — cuando hay varios, así se ve claro a cuál
  // coordinador pertenece cada tanda de líderes (con solo uno, no hace
  // falta el encabezado, es ruido de más).
  const groupedByCoordinator = useMemo(() => {
    const groups = new Map()
    visibleLeaders.forEach((l) => {
      const key = l.coordinatorCedula
      if (!groups.has(key)) groups.set(key, { coordinator: l.coordinator, leaders: [] })
      groups.get(key).leaders.push(l)
    })
    return Array.from(groups.values())
  }, [visibleLeaders])
  // Encabezados por coordinador si el Pedagogo tiene más de uno (aunque en la
  // parte que se ve ahora solo aparezca uno).
  const showGroupHeaders = new Set(leaders.map((l) => l.coordinatorCedula)).size > 1

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  if (loadError) {
    return (
      <div className="p-4 text-center text-gray-500">
        <p className="mb-2">No se pudo cargar tu lista de líderes. Revisa tu conexión.</p>
        <button onClick={loadLeaders} className="text-purple-600 underline text-sm">
          Reintentar
        </button>
      </div>
    )
  }

  if (showMap) {
    return (
      <PedagogyMap
        leaders={leaders}
        onOpenLeader={openLeader}
        onBack={() => setShowMap(false)}
        openLabel={historyOpen ? 'Ver historial / agregar nota' : 'Agregar nota'}
      />
    )
  }

  if (selectedLeader) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <button onClick={closeLeader} className="text-sm text-purple-600 hover:underline mb-3">
          ← Volver a la lista
        </button>

        <div className="flex items-center justify-between mb-1">
          <p className="font-medium text-gray-800">{titleCaseName(fullName(selectedLeader.person))}</p>
          <StatusBadge status={selectedLeader.pedagogyStatus} />
        </div>
        <p className="text-xs text-gray-500 mb-1">CC {selectedLeader.personCedula} — Coordinador: {titleCaseName(fullName(selectedLeader.coordinator?.person))}</p>
        <p className="text-xs text-gray-500 mb-4">
          Dirección registrada: {selectedLeader.person?.address || 'Sin registrar'} · Barrio: {selectedLeader.person?.neighborhood || 'Sin registrar'} · Tel:{' '}
          {selectedLeader.person?.phone || 'Sin registrar'}
        </p>

        <div className="border border-gray-200 rounded-lg p-4 mb-4">
          <p className="font-medium text-gray-800 mb-3">Agregar nota de visita</p>

          <div className="flex flex-wrap gap-2 mb-3">
            {STATUS_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border cursor-pointer ${
                  status === opt.value ? opt.color : 'bg-white text-gray-500 border-gray-300'
                }`}
              >
                <input type="radio" name="status" checked={status === opt.value} onChange={() => setStatus(opt.value)} className="accent-purple-600" />
                {opt.label}
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">¿Tenía publicidad? *</label>
              <div className="flex gap-3 text-sm">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="hasPublicity" checked={hasPublicity === true} onChange={() => setHasPublicity(true)} className="accent-purple-600" /> Sí
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="hasPublicity" checked={hasPublicity === false} onChange={() => setHasPublicity(false)} className="accent-purple-600" /> No
                </label>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">¿La dirección registrada es correcta? *</label>
              <div className="flex gap-3 text-sm">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="addressCorrect" checked={addressCorrect === true} onChange={() => setAddressCorrect(true)} className="accent-purple-600" /> Sí
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="addressCorrect" checked={addressCorrect === false} onChange={() => setAddressCorrect(false)} className="accent-purple-600" /> No
                </label>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">¿El número registrado es correcto? *</label>
              <div className="flex gap-3 text-sm">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="phoneCorrect" checked={phoneCorrect === true} onChange={() => setPhoneCorrect(true)} className="accent-purple-600" /> Sí
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="phoneCorrect" checked={phoneCorrect === false} onChange={() => setPhoneCorrect(false)} className="accent-purple-600" /> No
                </label>
              </div>
            </div>
          </div>

          {addressCorrect === false && (
            <div className="border border-orange-200 bg-orange-50 rounded-md p-3 mb-3">
              <p className="text-xs text-orange-700 font-medium mb-2">¿Sabes cuál es la dirección correcta? *</p>
              <div className="flex flex-col gap-1.5 mb-2 text-sm">
                <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                  <input type="radio" name="addressMode" checked={addressMode === 'known'} onChange={() => setAddressMode('known')} className="accent-purple-600" />
                  Sí, sé la dirección correcta
                </label>
                <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                  <input type="radio" name="addressMode" checked={addressMode === 'unknown'} onChange={() => setAddressMode('unknown')} className="accent-purple-600" />
                  No vive aquí / no sé la dirección nueva
                </label>
              </div>
              {addressMode === 'known' && (
                <>
                  <AddressInput
                    label="Dirección"
                    value={suggestedAddress}
                    onChange={(text, problem) => {
                      setSuggestedAddress(text)
                      setSuggestedAddressProblem(problem)
                    }}
                  />
                  <NeighborhoodField
                    label="Barrio *"
                    value={suggestedNeighborhood}
                    onChange={setSuggestedNeighborhood}
                    labelClassName="text-xs text-orange-700 font-medium block mt-2"
                    inputClassName="mt-1 w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </>
              )}
              {addressMode === 'unknown' && (
                <p className="text-xs text-orange-800">
                  Cuenta en la observación qué te dijeron (si se mudó, desde cuándo, a dónde). Si puedes, toma la foto de la casa. Sugerencia:
                  márcalo como «Volver a verlo».
                </p>
              )}
            </div>
          )}

          {phoneCorrect === false && (
            <div className="border border-orange-200 bg-orange-50 rounded-md p-3 mb-3">
              <p className="text-xs text-orange-700 font-medium mb-2">¿Sabes cuál es el número correcto? *</p>
              <div className="flex flex-col gap-1.5 mb-2 text-sm">
                <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                  <input type="radio" name="phoneMode" checked={phoneMode === 'known'} onChange={() => setPhoneMode('known')} className="accent-purple-600" />
                  Sí, sé el número correcto
                </label>
                <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                  <input
                    type="radio"
                    name="phoneMode"
                    checked={phoneMode === 'unknown'}
                    onChange={() => setPhoneMode('unknown')}
                    className="accent-purple-600"
                  />
                  No sé cuál es el correcto
                </label>
              </div>
              {phoneMode === 'known' && (
                <>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={suggestedPhone}
                    onChange={(e) => setSuggestedPhone(e.target.value)}
                    placeholder="Ej. 3001234567"
                    aria-label="Número correcto"
                    className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                  {suggestedPhone.replace(/\D/g, '').length >= 10 && cellphoneProblem(suggestedPhone) && (
                    <p className="text-xs text-amber-700 mt-1">⚠ {cellphoneProblem(suggestedPhone)}</p>
                  )}
                </>
              )}
              {phoneMode === 'unknown' && (
                <p className="text-xs text-orange-800">
                  Cuenta en la observación qué pasó (si el número es de otra persona, si no existe, si no lo pudiste confirmar). Sugerencia:
                  márcalo como «Volver a verlo».
                </p>
              )}
            </div>
          )}

          <label className="text-xs text-gray-500 block mb-1">Observación *</label>
          <textarea
            value={observation}
            onChange={(e) => setObservation(e.target.value)}
            maxLength={2000}
            rows={3}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
            placeholder="Cómo te fue con este líder..."
          />

          <div className="grid grid-cols-1 gap-3 mb-3">
            <PhotoPicker
              label="Foto del líder (opcional)"
              who="del líder"
              preview={leaderPhotoPreview}
              disabled={saving}
              onPick={(file) => pickPhoto(file, setLeaderPhotoFile, leaderPhotoPreview, setLeaderPhotoPreview)}
              onView={() => setViewingPhoto({ url: leaderPhotoPreview, caption: 'Foto del líder (todavía sin subir)' })}
            />
            <PhotoPicker
              label="Foto de la casa (opcional)"
              who="de la casa"
              preview={housePhotoPreview}
              disabled={saving}
              onPick={(file) => pickPhoto(file, setHousePhotoFile, housePhotoPreview, setHousePhotoPreview)}
              onView={() => setViewingPhoto({ url: housePhotoPreview, caption: 'Foto de la casa (todavía sin subir)' })}
            />
            {viewingPhoto && <PhotoViewer photos={[viewingPhoto]} index={0} onClose={() => setViewingPhoto(null)} />}
          </div>

          {error && <p className="text-sm text-red-600 mb-2">{error}</p>}
          {!canSave && !saving && (
            <p className="text-xs text-gray-400 mb-2">
              * Completa publicidad, dirección, teléfono y la observación (y la corrección, si marcaste "No" en dirección o teléfono —
              puedes elegir «No vive aquí» o «No sé cuál es el correcto») para poder guardar.
            </p>
          )}

          <button
            onClick={() => setShowConfirm(true)}
            disabled={saving || !canSave}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saveStage === 'photos' ? 'Optimizando y subiendo fotos...' : saving ? 'Guardando...' : 'Guardar nota'}
          </button>
        </div>

        {historyOpen ? (
          <>
            <p className="font-medium text-gray-800 mb-2">Historial de visitas</p>
            <NoteHistoryList notes={notes} loading={loadingNotes} />
          </>
        ) : (
          <div className="border border-purple-200 bg-purple-50 rounded-lg p-3" data-testid="mis-visitas">
            {justSaved && <p className="text-sm font-medium text-green-700 mb-1">✓ Listo: la nota quedó guardada.</p>}
            {loadingNotes && !myVisits ? (
              <p className="text-sm text-gray-500">Cargando...</p>
            ) : myVisits?.error ? (
              <p className="text-sm text-gray-600">No se pudo cargar cuántas veces lo has visitado. Revisa la conexión y vuelve a abrir el líder.</p>
            ) : (
              <>
                <p className="text-sm font-medium text-gray-800">{myVisitsText(myVisits).title}</p>
                {myVisitsText(myVisits).last && <p className="text-sm text-gray-700">{myVisitsText(myVisits).last}</p>}
                <p className="text-xs text-gray-500 mt-1">Lo que se anotó en las visitas anteriores lo ve el admin.</p>
              </>
            )}
          </div>
        )}

        {showConfirm && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setShowConfirm(false)}>
            <div className="bg-white rounded-xl p-5 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <p className="font-semibold text-gray-800 mb-2">Confirmar nota</p>
              <p className="text-sm text-gray-600 mb-5">
                Este líder quedó marcado como{' '}
                <span className="font-semibold">{STATUS_OPTIONS.find((o) => o.value === status)?.label}</span>. ¿Estás seguro?
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowConfirm(false)}
                  className="flex-1 text-sm px-4 py-2 rounded border border-gray-300 text-gray-600 hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    setShowConfirm(false)
                    handleSaveNote()
                  }}
                  className="flex-1 bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700"
                >
                  Enviar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-start justify-between gap-2 mb-1">
        <p className="font-medium text-gray-800">Pedagogía — Líderes</p>
        {leaders.length > 0 && (
          <button
            onClick={() => setShowMap(true)}
            className="shrink-0 text-xs bg-purple-50 text-purple-700 px-3 py-1.5 rounded-full hover:bg-purple-100"
          >
            Ver mapa
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-3">
        {historyOpen ? 'Elige un líder para ver su historial de visitas o agregar una nota nueva.' : 'Elige un líder para agregar la nota de tu visita.'}{' '}
        {leaders.length} líderes bajo tus coordinadores asignados.
      </p>

      <input
        type="text"
        placeholder="Buscar líder..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-3" />

      {leaders.length === 0 ? (
        <p className="text-sm text-gray-400">
          Todavía no tienes ningún coordinador asignado — pídele al Admin que te asigne uno en el panel de Pedagogía.
        </p>
      ) : (
        <div className="space-y-4">
          {groupedByCoordinator.map((group) => (
            <div key={group.coordinator?.personCedula ?? 'sin-coordinador'}>
              {showGroupHeaders && (
                <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide mb-1.5">
                  {titleCaseName(fullName(group.coordinator?.person)) || 'Sin coordinador'}
                </p>
              )}
              <div className="space-y-1">
                {group.leaders.map((l) => (
                  <button
                    key={l.personCedula}
                    onClick={() => openLeader(l)}
                    className="w-full flex items-center justify-between text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
                  >
                    <div>
                      <p className="text-sm text-gray-800">{titleCaseName(fullName(l.person))}</p>
                      <p className="text-xs text-gray-400">
                        CC {l.personCedula}
                        {l.person?.neighborhood && ` · Barrio ${l.person.neighborhood}`}
                        {!showGroupHeaders && ` — Coordinador: ${fullName(l.coordinator?.person)}`}
                      </p>
                    </div>
                    <StatusBadge status={l.pedagogyStatus} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {filteredLeaders.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      )}
    </div>
  )
}

export default PedagogyFieldPanel
