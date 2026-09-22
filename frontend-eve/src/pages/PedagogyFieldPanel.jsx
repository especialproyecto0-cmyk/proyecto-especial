import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { uploadPedagogyPhoto } from '../utils/cloudinaryUpload.js'

const STATUS_OPTIONS = [
  { value: 'ok', label: 'Seguro (todo bien)', color: 'bg-green-100 text-green-800 border-green-300' },
  { value: 'revisit', label: 'Volver a verlo', color: 'bg-yellow-100 text-yellow-800 border-yellow-300' },
  { value: 'flagged', label: 'Marcar para eliminar', color: 'bg-red-100 text-red-800 border-red-300' },
]

const STATUS_LABELS = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label]))
const STATUS_BADGE_CLASSES = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.color]))

function fullName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

function StatusBadge({ status }) {
  if (!status) {
    return <span className="text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Sin visitar</span>
  }
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STATUS_BADGE_CLASSES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

function formatDate(dateString) {
  return new Date(dateString).toLocaleString('es-CO')
}

// Panel de campo del Pedagogo: lista los Líderes de sus Coordinadores
// asignados, y por cada uno deja ver el historial de visitas y agregar una
// nota nueva (con fotos opcionales del líder y de su casa).
function PedagogyFieldPanel() {
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedLeader, setSelectedLeader] = useState(null)

  const [notes, setNotes] = useState([])
  const [loadingNotes, setLoadingNotes] = useState(false)
  const [photoUrls, setPhotoUrls] = useState({}) // `${noteId}-${type}` -> url

  const [status, setStatus] = useState('ok')
  const [hasPublicity, setHasPublicity] = useState(null)
  const [addressCorrect, setAddressCorrect] = useState(null)
  const [phoneCorrect, setPhoneCorrect] = useState(null)
  const [observation, setObservation] = useState('')
  const [leaderPhotoFile, setLeaderPhotoFile] = useState(null)
  const [leaderPhotoPreview, setLeaderPhotoPreview] = useState(null)
  const [housePhotoFile, setHousePhotoFile] = useState(null)
  const [housePhotoPreview, setHousePhotoPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveStage, setSaveStage] = useState('idle') // 'idle' | 'saving' | 'photos'
  const [error, setError] = useState('')

  const canSave = hasPublicity !== null && addressCorrect !== null && phoneCorrect !== null && observation.trim() !== ''

  useEffect(() => {
    api.get('/pedagogy/my-leaders').then((res) => {
      setLeaders(res.data)
      setLoading(false)
    })
  }, [])

  async function openLeader(leader) {
    setSelectedLeader(leader)
    resetForm()
    setLoadingNotes(true)
    try {
      const res = await api.get(`/pedagogy/leaders/${leader.personCedula}/notes`)
      setNotes(res.data)
    } finally {
      setLoadingNotes(false)
    }
  }

  function resetForm() {
    setStatus('ok')
    setHasPublicity(null)
    setAddressCorrect(null)
    setPhoneCorrect(null)
    setObservation('')
    setLeaderPhotoFile(null)
    setHousePhotoFile(null)
    setError('')
    if (leaderPhotoPreview) URL.revokeObjectURL(leaderPhotoPreview)
    if (housePhotoPreview) URL.revokeObjectURL(housePhotoPreview)
    setLeaderPhotoPreview(null)
    setHousePhotoPreview(null)
  }

  function handlePhotoChange(e, setFile, preview, setPreview) {
    const file = e.target.files[0] ?? null
    if (preview) URL.revokeObjectURL(preview)
    setFile(file)
    setPreview(file ? URL.createObjectURL(file) : null)
  }

  function closeLeader() {
    setSelectedLeader(null)
    setNotes([])
  }

  async function handleViewPhoto(noteId, type) {
    const key = `${noteId}-${type}`
    if (photoUrls[key]) return
    const res = await api.get(`/pedagogy/notes/${noteId}/photo-url`, { params: { type } })
    setPhotoUrls((prev) => ({ ...prev, [key]: res.data.url }))
  }

  async function handleSaveNote() {
    if (!selectedLeader || !canSave) return
    setSaving(true)
    setSaveStage('saving')
    setError('')

    try {
      const res = await api.post('/pedagogy/notes', {
        leaderCedula: selectedLeader.personCedula,
        status,
        hasPublicity,
        addressCorrect,
        phoneCorrect,
        notes: observation.trim(),
      })
      const noteId = res.data.id

      // Las 2 fotos se comprimen y suben EN PARALELO (antes iban una tras otra,
      // que en una conexión de campo lenta se sentía como que se quedaba pensando).
      const uploads = []
      if (leaderPhotoFile) uploads.push(uploadPedagogyPhoto(noteId, 'leader', leaderPhotoFile))
      if (housePhotoFile) uploads.push(uploadPedagogyPhoto(noteId, 'house', housePhotoFile))
      if (uploads.length > 0) {
        setSaveStage('photos')
        await Promise.all(uploads)
      }

      // Refresca el historial de este líder, y su badge tanto en el detalle como en la lista
      const notesRes = await api.get(`/pedagogy/leaders/${selectedLeader.personCedula}/notes`)
      setNotes(notesRes.data)
      setSelectedLeader((prev) => ({ ...prev, pedagogyStatus: status }))
      setLeaders((prev) => prev.map((l) => (l.personCedula === selectedLeader.personCedula ? { ...l, pedagogyStatus: status } : l)))
      resetForm()
    } catch (err) {
      setError(err.response?.data?.message || 'Error al guardar la nota')
    } finally {
      setSaving(false)
      setSaveStage('idle')
    }
  }

  const filteredLeaders = leaders.filter((l) => {
    if (search === '') return true
    const name = fullName(l.person).toLowerCase()
    return name.includes(search.toLowerCase()) || l.personCedula.includes(search)
  })

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  if (selectedLeader) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <button onClick={closeLeader} className="text-sm text-purple-600 hover:underline mb-3">
          ← Volver a la lista
        </button>

        <div className="flex items-center justify-between mb-1">
          <p className="font-medium text-gray-800">{fullName(selectedLeader.person)}</p>
          <StatusBadge status={selectedLeader.pedagogyStatus} />
        </div>
        <p className="text-xs text-gray-500 mb-1">CC {selectedLeader.personCedula} — Coordinador: {fullName(selectedLeader.coordinator?.person)}</p>
        <p className="text-xs text-gray-500 mb-4">
          Dirección registrada: {selectedLeader.person?.address || 'Sin registrar'} · Tel: {selectedLeader.person?.phone || 'Sin registrar'}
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

          <label className="text-xs text-gray-500 block mb-1">Observación *</label>
          <textarea
            value={observation}
            onChange={(e) => setObservation(e.target.value)}
            rows={3}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
            placeholder="Cómo te fue con este líder..."
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Foto del líder (opcional)</label>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => handlePhotoChange(e, setLeaderPhotoFile, leaderPhotoPreview, setLeaderPhotoPreview)}
                className="text-sm text-gray-600"
              />
              {leaderPhotoPreview && (
                <img src={leaderPhotoPreview} alt="Vista previa del líder" className="w-24 h-24 object-cover rounded border border-gray-200 mt-2" />
              )}
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Foto de la casa (opcional)</label>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => handlePhotoChange(e, setHousePhotoFile, housePhotoPreview, setHousePhotoPreview)}
                className="text-sm text-gray-600"
              />
              {housePhotoPreview && (
                <img src={housePhotoPreview} alt="Vista previa de la casa" className="w-24 h-24 object-cover rounded border border-gray-200 mt-2" />
              )}
            </div>
          </div>

          {error && <p className="text-sm text-red-600 mb-2">{error}</p>}
          {!canSave && !saving && <p className="text-xs text-gray-400 mb-2">* Completa publicidad, dirección, teléfono y la observación para poder guardar.</p>}

          <button
            onClick={handleSaveNote}
            disabled={saving || !canSave}
            className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saveStage === 'photos' ? 'Optimizando y subiendo fotos...' : saving ? 'Guardando...' : 'Guardar nota'}
          </button>
        </div>

        <p className="font-medium text-gray-800 mb-2">Historial de visitas</p>
        {loadingNotes ? (
          <p className="text-sm text-gray-500">Cargando...</p>
        ) : notes.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía no hay visitas registradas a este líder.</p>
        ) : (
          <div className="space-y-3">
            {notes.map((note) => (
              <div key={note.id} className="border border-gray-200 rounded p-3">
                <div className="flex items-center justify-between mb-1">
                  <StatusBadge status={note.status} />
                  <span className="text-xs text-gray-400">{formatDate(note.createdAt)}</span>
                </div>
                <p className="text-xs text-gray-500 mb-1">Visitado por: {fullName(note.reviewedByPerson)}</p>
                <p className="text-xs text-gray-500 mb-1">
                  Publicidad: {note.hasPublicity === null ? 'No registrado' : note.hasPublicity ? 'Sí' : 'No'} · Dirección correcta:{' '}
                  {note.addressCorrect === null ? 'No registrado' : note.addressCorrect ? 'Sí' : 'No'} · Teléfono correcto:{' '}
                  {note.phoneCorrect === null ? 'No registrado' : note.phoneCorrect ? 'Sí' : 'No'}
                </p>
                {note.notes && <p className="text-sm text-gray-700 mb-2">{note.notes}</p>}
                <div className="flex gap-2">
                  {note.leaderPhotoPath && (
                    <button onClick={() => handleViewPhoto(note.id, 'leader')} className="text-xs text-purple-600 hover:underline">
                      Ver foto del líder
                    </button>
                  )}
                  {note.housePhotoPath && (
                    <button onClick={() => handleViewPhoto(note.id, 'house')} className="text-xs text-purple-600 hover:underline">
                      Ver foto de la casa
                    </button>
                  )}
                </div>
                <div className="flex gap-2 mt-2">
                  {photoUrls[`${note.id}-leader`] && (
                    <img src={photoUrls[`${note.id}-leader`]} alt="Líder" className="w-24 h-24 object-cover rounded border border-gray-200" />
                  )}
                  {photoUrls[`${note.id}-house`] && (
                    <img src={photoUrls[`${note.id}-house`]} alt="Casa" className="w-24 h-24 object-cover rounded border border-gray-200" />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Pedagogía — Líderes</p>
      <p className="text-xs text-gray-500 mb-3">
        Elige un líder para ver su historial de visitas o agregar una nota nueva. {leaders.length} líderes bajo tus coordinadores asignados.
      </p>

      <input
        type="text"
        placeholder="Buscar líder..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {leaders.length === 0 ? (
        <p className="text-sm text-gray-400">
          Todavía no tienes ningún coordinador asignado — pídele al Admin que te asigne uno en el panel de Pedagogía.
        </p>
      ) : (
        <div className="space-y-1">
          {filteredLeaders.map((l) => (
            <button
              key={l.personCedula}
              onClick={() => openLeader(l)}
              className="w-full flex items-center justify-between text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
            >
              <div>
                <p className="text-sm text-gray-800">{fullName(l.person)}</p>
                <p className="text-xs text-gray-400">CC {l.personCedula} — Coordinador: {fullName(l.coordinator?.person)}</p>
              </div>
              <StatusBadge status={l.pedagogyStatus} />
            </button>
          ))}
          {filteredLeaders.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
        </div>
      )}
    </div>
  )
}

export default PedagogyFieldPanel
