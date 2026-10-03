import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useCopyProtection from '../hooks/useCopyProtection.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { uploadAffiliatePhoto } from '../utils/cloudinaryUpload.js'
import AuthenticatedPhoto from './AuthenticatedPhoto.jsx'

function LeaderDashboard({ user, onLogout, onSwitchRole }) {
  useHeartbeat()
  useCopyProtection()
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')

  useEffect(() => {
    loadAffiliates()
  }, [])

  // Refresco silencioso cada 15s: así si el Admin aprueba/rechaza una foto
  // mientras el Líder tiene esta pantalla abierta, se entera solo, sin tener
  // que recargar la página a mano (antes se quedaba con datos viejos).
  // Se pausa con el celular bloqueado y se pone al día al volver.
  useVisibleInterval(() => loadAffiliates({ silent: true }), 15_000)

  async function loadAffiliates({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const response = await api.get(`/affiliates/by-leader/${user.personCedula}`)
      setAffiliates(response.data)
    } catch (err) {
      console.error('Error cargando afiliados', err)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  async function handlePhotoUpload(cedula, file) {
    try {
      // Comprime la foto y la sube directo a Cloudinary (no pasa por nuestro backend)
      await uploadAffiliatePhoto(cedula, file)
      loadAffiliates({ silent: true })
    } catch {
      alert('Error al subir la foto')
    }
  }

  const uploadedCount = affiliates.filter((a) => a.photoStatus !== 'pending').length
  const total = affiliates.length
  const percentage = total > 0 ? Math.round((uploadedCount / total) * 100) : 0

  // Filtro por nombre o cédula — el progreso de arriba sigue siendo sobre TODOS
  // los afiliados (no solo los filtrados), así el Líder ve su avance real aunque
  // esté buscando a alguien puntual
  const searchedAffiliates = affiliates.filter((a) => {
    if (search === '') return true
    const fullName = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || a.personCedula.includes(search)
  })
  // Filtros por estado de la foto ("¿a quién le falta?") y la lista de a 20
  // con "Ver más", para no bajar por 50+ tarjetas.
  const chips = chipOptions(searchedAffiliates, PHOTO_CHIPS, chip)
  const filteredAffiliates = applyChip(searchedAffiliates, PHOTO_CHIPS, chip)
  const { visible: visibleAffiliates, remaining, showMore } = useShowMore(filteredAffiliates, `${search}|${chip}`)

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando afiliados...</div>
  }

  // Colores según qué tan avanzado va el progreso
  function progressColors(pct) {
    if (pct >= 100) return { bar: 'bg-green-500', text: 'text-green-600' }
    if (pct >= 50) return { bar: 'bg-yellow-500', text: 'text-yellow-600' }
    return { bar: 'bg-red-500', text: 'text-red-600' }
  }
  const colors = progressColors(percentage)

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <div className="max-w-2xl mx-auto">
        <Header title="Mis Afiliados" user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />

        {total > 0 && (
          <div className="bg-white rounded-lg shadow p-4 mb-4">
            <div className="flex justify-between items-baseline mb-2">
              <span className="text-sm text-gray-600">Fotos subidas</span>
              <span className={`text-2xl font-bold ${colors.text}`}>{percentage}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2.5">
              <div
                className={`h-2.5 rounded-full transition-all duration-500 ${colors.bar}`}
                style={{ width: `${percentage}%` }}
              ></div>
            </div>
            <p className="text-xs text-gray-500 mt-1">{uploadedCount} de {total} afiliados</p>
          </div>
        )}

        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />

        <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-3" />

        <div className="space-y-3">
          {visibleAffiliates.map((affiliate) => (
            <AffiliateCard
              key={affiliate.personCedula}
              affiliate={affiliate}
              onPhotoUpload={handlePhotoUpload}
            />
          ))}
        </div>
        <ShowMoreButton remaining={remaining} onClick={showMore} />

        {affiliates.length === 0 && (
          <p className="text-center text-gray-500 mt-8">No tienes afiliados asignados todavía</p>
        )}

        {affiliates.length > 0 && filteredAffiliates.length === 0 && (
          <p className="text-center text-gray-400 mt-8">Nadie coincide con esa búsqueda o filtro</p>
        )}
      </div>
    </div>
  )
}

const PHOTO_CHIPS = [
  { id: 'pending', label: 'Sin foto', match: (a) => a.photoStatus === 'pending' },
  { id: 'uploaded', label: 'Por validar', match: (a) => a.photoStatus === 'uploaded' },
  { id: 'rejected', label: 'Rechazados', match: (a) => a.photoStatus === 'rejected' },
  { id: 'approved', label: 'Validados', match: (a) => a.photoStatus === 'approved' },
]

// Etiqueta visual según la fase del proceso de verificación
function PhotoStatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', style: 'bg-red-100 text-red-700' },
    uploaded: { label: 'Por validar', style: 'bg-yellow-100 text-yellow-700' },
    approved: { label: '✓ Validado', style: 'bg-green-100 text-green-700' },
    rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
  }
  const { label, style } = config[status] || config.pending

  return <span className={`text-xs px-2 py-1 rounded font-medium ${style}`}>{label}</span>
}

// Color de fondo sutil de toda la tarjeta según el estado, para verlo de un vistazo
function cardBackground(status) {
  const backgrounds = {
    pending: 'bg-red-50/50 border-red-100',
    uploaded: 'bg-yellow-50/50 border-yellow-100',
    approved: 'bg-green-50/50 border-green-100',
    rejected: 'bg-red-50/50 border-red-100',
  }
  return backgrounds[status] || backgrounds.pending
}

function AffiliateCard({ affiliate, onPhotoUpload }) {
  const [showPreview, setShowPreview] = useState(false)
  const [uploading, setUploading] = useState(false)

  async function handleFileChange(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file || uploading) return // evita que un doble clic dispare dos subidas a la vez

    setUploading(true)
    try {
      await onPhotoUpload(affiliate.personCedula, file)
    } finally {
      setUploading(false)
    }
  }

  const hasPhoto = !!affiliate.photoPath
  const buttonLabel = uploading ? 'Subiendo...' : affiliate.photoStatus === 'pending' ? 'Subir foto' : 'Cambiar foto'
  // Una vez el Admin aprueba, el Líder ya no puede tocarla — evita perder una verificación válida sin que el Admin se entere
  const canChangePhoto = affiliate.photoStatus !== 'approved'

  return (
    <div
      className={`rounded-lg shadow p-4 flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center border ${cardBackground(affiliate.photoStatus)}`}
    >
      <div className="min-w-0">
        <p className="font-medium text-gray-800">
          {affiliate.person.firstName} {affiliate.person.lastName}
        </p>
        <p className="text-sm text-gray-500">CC {affiliate.personCedula}</p>
        {affiliate.person.phone && (
          <p className="text-sm text-gray-500">Tel: {affiliate.person.phone}</p>
        )}
        {affiliate.person.address && (
          <p className="text-sm text-gray-500">Dirección: {affiliate.person.address}</p>
        )}
        {affiliate.person.neighborhood && (
          <p className="text-sm text-gray-500">Barrio: {affiliate.person.neighborhood}</p>
        )}
        {affiliate.person.municipality && (
          <p className="text-sm text-gray-500">Ciudad: {affiliate.person.municipality}</p>
        )}
        {affiliate.votingPlace ? (
          <p className="text-sm text-gray-500">
            Puesto: {affiliate.votingPlace}
            {affiliate.votingTable && ` · Mesa: ${affiliate.votingTable}`}
          </p>
        ) : (
          <p className="text-sm text-gray-400">Puesto de votación: pendiente de cruce</p>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {hasPhoto && (
          <AuthenticatedPhoto
            cedula={affiliate.personCedula}
            alt="Foto de verificación"
            onClick={() => setShowPreview(true)}
            className="w-12 h-12 rounded object-cover border border-gray-200 cursor-pointer hover:opacity-80"
          />
        )}

        <PhotoStatusBadge status={affiliate.photoStatus} />

        {canChangePhoto && (
          <label
            className={`text-white text-sm px-3 py-2 rounded ${
              uploading
                ? 'bg-purple-400 cursor-not-allowed'
                : 'bg-purple-600 hover:bg-purple-700 cursor-pointer'
            }`}
          >
            {buttonLabel}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
              disabled={uploading}
            />
          </label>
        )}
      </div>

      {showPreview && hasPhoto && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setShowPreview(false)}
        >
          <AuthenticatedPhoto
            cedula={affiliate.personCedula}
            alt="Foto de verificación en grande"
            className="max-w-full max-h-full rounded-lg"
          />
        </div>
      )}
    </div>
  )
}

export default LeaderDashboard