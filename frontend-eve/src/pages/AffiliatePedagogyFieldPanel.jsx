import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { uploadAffiliatePedagogyPhoto } from '../utils/cloudinaryUpload.js'
import { fullName } from '../utils/pedagogyUtils.js'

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
  const [selectedAffiliate, setSelectedAffiliate] = useState(null)

  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  function fetchRounds() {
    api
      .get('/affiliate-pedagogy/my-rounds')
      .then((res) => {
        setRounds(res.data)
        if (res.data.length === 1) setRoundId(res.data[0].id)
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
    setSelectedAffiliate(null)
    setLoadingAffiliates(true)
    api
      .get(`/affiliate-pedagogy/leaders/${leader.personCedula}/affiliates`, { params: { roundId } })
      .then((res) => setAffiliates(res.data))
      .finally(() => setLoadingAffiliates(false))
  }

  function closeLeader() {
    setSelectedLeader(null)
    setAffiliates([])
  }

  function openAffiliate(affiliate) {
    setSelectedAffiliate(affiliate)
    setPhotoFile(null)
    setError('')
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoPreview(null)
  }

  function closeAffiliate() {
    setSelectedAffiliate(null)
  }

  function handlePhotoChange(e) {
    const file = e.target.files[0] ?? null
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoFile(file)
    setPhotoPreview(file ? URL.createObjectURL(file) : null)
  }

  async function handleUpload() {
    if (!photoFile || !selectedAffiliate) return
    setUploading(true)
    setError('')
    try {
      await uploadAffiliatePedagogyPhoto(selectedAffiliate.personCedula, roundId, photoFile)
      setAffiliates((prev) =>
        prev.map((a) => (a.personCedula === selectedAffiliate.personCedula ? { ...a, hasPhoto: true, photoUrl: photoPreview } : a)),
      )
      closeAffiliate()
    } catch (err) {
      setError(err.message || 'No se pudo subir la foto')
    } finally {
      setUploading(false)
    }
  }

  const filteredLeaders = leaders.filter((l) => {
    if (search === '') return true
    const name = fullName(l.person).toLowerCase()
    return name.includes(search.toLowerCase()) || l.personCedula.includes(search)
  })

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
          {rounds.map((r) => (
            <button
              key={r.id}
              onClick={() => setRoundId(r.id)}
              className="w-full text-left px-3 py-2 rounded border border-gray-200 hover:bg-gray-50 text-sm text-gray-800"
            >
              {r.name}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const currentRound = rounds.find((r) => r.id === roundId)

  // Detalle de un afiliado: subir/reemplazar su foto de esta ronda
  if (selectedAffiliate) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <button onClick={closeAffiliate} className="text-sm text-purple-600 hover:underline mb-3">
          ← Volver a la lista
        </button>

        <p className="font-medium text-gray-800 mb-1">{fullName(selectedAffiliate.person)}</p>
        <p className="text-xs text-gray-500 mb-4">CC {selectedAffiliate.personCedula} — {currentRound?.name}</p>

        {selectedAffiliate.hasPhoto && !photoPreview && (
          <div className="mb-3">
            <p className="text-xs text-gray-500 mb-1">Ya tiene foto en esta ronda:</p>
            {selectedAffiliate.photoUrl && (
              <img src={selectedAffiliate.photoUrl} alt="Foto actual" className="w-32 h-32 object-cover rounded border border-gray-200" />
            )}
          </div>
        )}

        <label className="text-xs text-gray-500 block mb-1">{selectedAffiliate.hasPhoto ? 'Reemplazar foto' : 'Foto del afiliado'}</label>
        <input type="file" accept="image/*" capture="environment" onChange={handlePhotoChange} className="text-sm text-gray-600 mb-2" />
        {photoPreview && <img src={photoPreview} alt="Vista previa" className="w-32 h-32 object-cover rounded border border-gray-200 mb-2" />}

        {error && <p className="text-sm text-red-600 mb-2">{error}</p>}

        <button
          onClick={handleUpload}
          disabled={!photoFile || uploading}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {uploading ? 'Subiendo...' : 'Guardar foto'}
        </button>
      </div>
    )
  }

  // Detalle de un líder: lista de sus afiliados, cédula + nombre + estado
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
            {affiliates.map((a) => (
              <button
                key={a.personCedula}
                onClick={() => openAffiliate(a)}
                className="w-full flex items-center justify-between text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
              >
                <div>
                  <p className="text-sm text-gray-800">{fullName(a.person)}</p>
                  <p className="text-xs text-gray-400">CC {a.personCedula}</p>
                </div>
                {a.hasPhoto ? (
                  <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-green-100 text-green-800 border-green-300">Con foto</span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Pendiente</span>
                )}
              </button>
            ))}
          </div>
        )}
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

      <input
        type="text"
        placeholder="Buscar líder..."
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
        <div className="space-y-1">
          {filteredLeaders.map((l) => (
            <button
              key={l.personCedula}
              onClick={() => openLeader(l)}
              className="w-full text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
            >
              <p className="text-sm text-gray-800">{fullName(l.person)}</p>
              <p className="text-xs text-gray-400">CC {l.personCedula}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default AffiliatePedagogyFieldPanel
