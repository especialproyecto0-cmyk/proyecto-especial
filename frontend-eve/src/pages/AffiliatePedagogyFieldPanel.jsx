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

  // Subida "de una vez": tocar la fila de un afiliado abre directo la cámara
  // (o el selector de fotos) y, apenas se elige la foto, se sube sola — sin
  // pantalla intermedia ni botón de "Guardar" aparte.
  const [uploadingCedula, setUploadingCedula] = useState(null)
  const [errorByCedula, setErrorByCedula] = useState({})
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
      setAffiliates((prev) => prev.map((a) => (a.personCedula === affiliate.personCedula ? { ...a, hasPhoto: true } : a)))
    } catch (err) {
      setErrorByCedula((prev) => ({ ...prev, [affiliate.personCedula]: err.message || 'No se pudo subir la foto' }))
    } finally {
      setUploadingCedula(null)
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

  // Detalle de un líder: lista de sus afiliados — tocar cualquier fila abre
  // directo la cámara/selector de fotos y sube de una vez (sin pantalla
  // intermedia); tocar una fila que ya tiene foto la reemplaza en esta ronda.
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
            {affiliates.map((a) => {
              const isUploading = uploadingCedula === a.personCedula
              return (
                <label
                  key={a.personCedula}
                  className={`w-full flex items-center justify-between text-left px-3 py-2 rounded border border-gray-100 ${
                    isUploading ? 'opacity-60' : 'hover:bg-gray-50 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {a.hasPhoto && a.photoUrl && (
                      <img src={a.photoUrl} alt="" className="w-9 h-9 object-cover rounded shrink-0 border border-gray-200" />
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
                      Con foto
                    </span>
                  ) : (
                    <span className="text-xs px-2 py-0.5 rounded-full border bg-purple-50 text-purple-700 border-purple-200 shrink-0 ml-2">
                      Tomar foto
                    </span>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={isUploading}
                    onChange={(e) => handleCapture(a, e.target.files[0])}
                    className="hidden"
                  />
                </label>
              )
            })}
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
