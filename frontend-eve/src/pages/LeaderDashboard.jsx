import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useCopyProtection from '../hooks/useCopyProtection.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { uploadAffiliatePhoto } from '../utils/photoUpload.js'
import AuthenticatedPhoto from './AuthenticatedPhoto.jsx'
import PhotoViewer from './PhotoViewer.jsx'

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
      // Comprime la foto y la sube directo a Amazon (no pasa por nuestro backend)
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

  // Color de la barra según qué tan avanzado va el progreso (la cifra va en negro)
  const barColor = percentage >= 100 ? 'bg-ok' : percentage >= 50 ? 'bg-warn' : 'bg-bad'

  return (
    <div className="min-h-screen bg-canvas px-4 py-5 md:p-8">
      <div className="max-w-2xl mx-auto">
        <Header title="Mis Afiliados" user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />

        {total > 0 && (
          <div className="bg-surface rounded-card shadow-card-sm p-5 mb-5">
            <p className="text-sm font-medium text-ink-2">Fotos subidas</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="font-display text-5xl font-semibold tracking-title-tight text-ink">{percentage}%</span>
              <span className="text-[15px] text-ink-2">
                {uploadedCount} de {total} afiliados
              </span>
            </div>
            <div className="w-full bg-field rounded-full h-2 mt-4" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-2 rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${percentage}%` }}></div>
            </div>
          </div>
        )}

        <div className="relative mb-3">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-2" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="9" cy="9" r="6" />
            <path d="m14 14 4 4" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            placeholder="Buscar por nombre o cédula"
            aria-label="Buscar por nombre o cédula"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-11 rounded-card-sm bg-surface shadow-card-sm pl-10 pr-3 text-[15px] text-ink placeholder:text-ink-2/80 focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
        </div>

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

        {affiliates.length === 0 && <p className="text-center text-ink-2 mt-8">No tienes afiliados asignados todavía</p>}

        {affiliates.length > 0 && filteredAffiliates.length === 0 && (
          <p className="text-center text-ink-2 mt-8">Nadie coincide con esa búsqueda o filtro</p>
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

// Etiqueta según la fase de la verificación: un punto de color y el texto
// (el estado se entiende aunque no se distingan los colores)
function PhotoStatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', dot: 'bg-bad' },
    uploaded: { label: 'Por validar', dot: 'bg-warn' },
    approved: { label: 'Validado', dot: 'bg-ok' },
    rejected: { label: 'Rechazado', dot: 'bg-bad' },
  }
  const { label, dot } = config[status] || config.pending

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap rounded-badge bg-field px-2.5 py-1 text-[13px] font-medium text-ink">
      <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true"></span>
      {label}
    </span>
  )
}

// Un dato de la tarjeta: etiqueta a la izquierda, valor a la derecha
function Detail({ label, children, muted = false }) {
  return (
    <>
      <dt className="text-[13px] text-ink-2 pt-px">{label}</dt>
      <dd className={`text-[15px] min-w-0 break-words ${muted ? 'text-ink-2' : 'text-ink'}`}>{children}</dd>
    </>
  )
}

function AffiliateCard({ affiliate, onPhotoUpload }) {
  const [previewUrl, setPreviewUrl] = useState(null) // foto abierta en el visor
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
  const name = `${affiliate.person.firstName} ${affiliate.person.lastName}`
  // Una vez el Admin aprueba, el Líder ya no puede tocarla — evita perder una verificación válida sin que el Admin se entere
  const canChangePhoto = affiliate.photoStatus !== 'approved'
  // Dos botones: con uno solo (sin "capture"), Android abre solo la galería y no deja tomar la foto
  const sourceButton = `flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-full text-[15px] font-medium whitespace-nowrap transition ${
    uploading ? 'opacity-50 cursor-not-allowed' : 'active:scale-[0.98] cursor-pointer'
  }`

  return (
    <div className="bg-surface rounded-card shadow-card-sm p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[17px] font-semibold leading-snug text-ink">
            {affiliate.person.firstName} {affiliate.person.lastName}
          </p>
          <p className="text-[15px] text-ink-2">CC {affiliate.personCedula}</p>
        </div>
        <PhotoStatusBadge status={affiliate.photoStatus} />
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 mt-3">
        {affiliate.person.phone && <Detail label="Tel">{affiliate.person.phone}</Detail>}
        {affiliate.person.address && <Detail label="Dirección">{affiliate.person.address}</Detail>}
        {affiliate.person.neighborhood && <Detail label="Barrio">{affiliate.person.neighborhood}</Detail>}
        {affiliate.person.municipality && <Detail label="Ciudad">{affiliate.person.municipality}</Detail>}
        {affiliate.votingPlace ? (
          <Detail label="Puesto">
            {affiliate.votingPlace}
            {affiliate.votingTable && ` · Mesa ${affiliate.votingTable}`}
          </Detail>
        ) : (
          <Detail label="Puesto" muted>
            Pendiente de cruce
          </Detail>
        )}
      </dl>

      <div className="flex items-center gap-3 mt-4 pt-4 border-t border-hairline">
        {hasPhoto && (
          <AuthenticatedPhoto
            cedula={affiliate.personCedula}
            version={affiliate.uploadedAt}
            alt={`Foto de ${affiliate.person.firstName} ${affiliate.person.lastName}`}
            onClick={(url) => setPreviewUrl(url)}
            className="w-14 h-14 rounded-card-sm object-cover cursor-pointer hover:opacity-80"
          />
        )}

        {canChangePhoto && uploading ? (
          <p className="ml-auto text-[15px] text-accent" role="status">
            Subiendo...
          </p>
        ) : canChangePhoto ? (
          <div className="flex-1 min-w-0 flex gap-2">
            <label className={`${sourceButton} bg-accent text-white hover:bg-accent-hover`}>
              <span aria-hidden="true">📷</span> Cámara
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFileChange}
                disabled={uploading}
                aria-label={`Tomar la foto de ${name} con la cámara`}
              />
            </label>
            <label className={`${sourceButton} border-[1.5px] border-accent text-accent bg-surface hover:bg-accent/5`}>
              <span aria-hidden="true">🖼️</span> Galería
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
                disabled={uploading}
                aria-label={`Elegir la foto de ${name} de la galería`}
              />
            </label>
          </div>
        ) : (
          <p className="ml-auto text-[13px] text-ink-2">Validada: ya no se cambia</p>
        )}
      </div>

      {previewUrl && hasPhoto && (
        <PhotoViewer
          photos={[{ url: previewUrl, caption: `${affiliate.person.firstName} ${affiliate.person.lastName}` }]}
          index={0}
          onClose={() => setPreviewUrl(null)}
        />
      )}
    </div>
  )
}

export default LeaderDashboard