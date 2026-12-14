import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useCopyProtection from '../hooks/useCopyProtection.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { uploadAffiliatePhoto } from '../utils/photoUpload.js'
import AuthenticatedPhoto from './AuthenticatedPhoto.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import { matchesWords } from '../utils/search.js'
import NoSignalBanner from './NoSignalBanner.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { useWords } from '../utils/words.js'

// embedded: dentro de la pantalla con pestañas del líder que digita su propia gente (punto 91,
// ver CoordinatorHome): sin su encabezado, y el «sigo aquí» lo manda esa pantalla
function LeaderDashboard({ user, onLogout, onSwitchRole, embedded = false }) {
  useHeartbeat({ enabled: !embedded })
  useCopyProtection()
  // Las palabras de la pantalla: con las palabras neutras, «contactos» (punto 94, utils/words.js)
  const w = useWords()
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')
  // "¿Quitar la foto?" con el diálogo de la app (no el del navegador)
  const [confirm, confirmDialog] = useConfirm()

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

  // Comprime la foto y la sube directo a Amazon (no pasa por nuestro backend).
  // Si falla, el error lo muestra la tarjeta (no un aviso del navegador).
  async function handlePhotoUpload(cedula, file) {
    await uploadAffiliatePhoto(cedula, file)
    await loadAffiliates({ silent: true })
  }

  // La × de la miniatura: primero pregunta, después quita la foto (solo si no
  // está validada; el servidor también lo revisa).
  function confirmRemovePhoto(affiliate) {
    return confirm({
      title: '¿Quitar la foto?',
      message: `${affiliate.person.firstName} ${affiliate.person.lastName} queda sin foto. Puedes subirle otra cuando quieras.`,
      confirmLabel: 'Quitar foto',
      danger: true,
    })
  }

  async function handleRemovePhoto(affiliate) {
    await api.delete(`/affiliates/${affiliate.personCedula}/photo`)
    await loadAffiliates({ silent: true })
  }

  const uploadedCount = affiliates.filter((a) => a.photoStatus !== 'pending').length
  const total = affiliates.length
  const percentage = total > 0 ? Math.round((uploadedCount / total) * 100) : 0

  // Filtro por nombre o cédula — el progreso de arriba sigue siendo sobre TODOS
  // los afiliados (no solo los filtrados), así el Líder ve su avance real aunque
  // esté buscando a alguien puntual
  const searchedAffiliates = affiliates.filter((a) => {
    return matchesWords(search, `${a.person.firstName} ${a.person.lastName}`, a.personCedula)
  })
  // Filtros por estado de la foto ("¿a quién le falta?") y la lista de a 20
  // con "Ver más", para no bajar por 50+ tarjetas.
  const chips = chipOptions(searchedAffiliates, PHOTO_CHIPS, chip)
  const filteredAffiliates = applyChip(searchedAffiliates, PHOTO_CHIPS, chip)
  const { visible: visibleAffiliates, remaining, showMore } = useShowMore(filteredAffiliates, `${search}|${chip}`)

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando {w.affiliate.many}…</div>
  }

  // Color de la barra según qué tan avanzado va el progreso (la cifra va en negro)
  const barColor = percentage >= 100 ? 'bg-ok' : percentage >= 50 ? 'bg-warn' : 'bg-bad'

  return (
    <div className={embedded ? '' : 'min-h-screen bg-canvas px-4 py-5 md:p-8'}>
      <div className={embedded ? '' : 'max-w-2xl mx-auto'}>
        {!embedded && <Header title={`Mis ${w.affiliate.Many}`} user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />}
        {/* El aviso de «Sin señal» lo pone esta pantalla (el líder guarda en el equipo, ver DIGITS_OFFLINE) */}
        {!embedded && <NoSignalBanner inline />}

        {total > 0 && (
          <div className="bg-surface rounded-card shadow-card-sm p-5 mb-5">
            <p className="text-sm font-medium text-ink-2">Fotos subidas</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="font-display text-5xl font-semibold tracking-title-tight text-ink">{percentage}%</span>
              <span className="text-[15px] text-ink-2">
                {uploadedCount} de {total} {w.affiliate.many}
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
              onConfirmRemove={confirmRemovePhoto}
              onRemovePhoto={handleRemovePhoto}
            />
          ))}
        </div>
        <ShowMoreButton remaining={remaining} onClick={showMore} />

        {affiliates.length === 0 && <p className="text-center text-ink-2 mt-8">No tienes {w.affiliate.many} asignados todavía</p>}

        {affiliates.length > 0 && filteredAffiliates.length === 0 && (
          <p className="text-center text-ink-2 mt-8">Nadie coincide con esa búsqueda o filtro</p>
        )}
        {confirmDialog}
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

// Foto del afiliado, según cómo va:
// - sin foto: "📷 Cámara" y "🖼️ Galería" (con un solo botón sin "capture",
//   Android abre solo la galería y no deja tomar la foto);
// - enviada o rechazada: la miniatura con una × para quitarla, qué pasa con
//   ella y un solo botón "Cambiar foto" (que despliega Cámara y Galería);
// - validada: solo la miniatura — ya no se cambia ni se quita (el Admin la aprobó).
function AffiliateCard({ affiliate, onPhotoUpload, onConfirmRemove, onRemovePhoto }) {
  const [previewUrl, setPreviewUrl] = useState(null) // foto abierta en el visor
  const [uploading, setUploading] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [choosing, setChoosing] = useState(false) // tocó "Cambiar foto"
  const [error, setError] = useState('')
  const w = useWords()

  async function handleFileChange(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file || uploading) return // evita que un doble clic dispare dos subidas a la vez

    setUploading(true)
    setError('')
    try {
      await onPhotoUpload(affiliate.personCedula, file)
      setChoosing(false)
    } catch {
      setError('No se pudo subir la foto. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setUploading(false)
    }
  }

  async function handleRemove() {
    if (!(await onConfirmRemove(affiliate))) return
    setRemoving(true)
    setError('')
    try {
      await onRemovePhoto(affiliate)
      setChoosing(false)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo quitar la foto. Inténtalo de nuevo.')
    } finally {
      setRemoving(false)
    }
  }

  const hasPhoto = !!affiliate.photoPath
  const name = `${affiliate.person.firstName} ${affiliate.person.lastName}`
  // Una vez el Admin aprueba, el Líder ya no puede tocarla — evita perder una verificación válida sin que el Admin se entere
  const canChangePhoto = affiliate.photoStatus !== 'approved'
  const rejected = affiliate.photoStatus === 'rejected'
  const sourceButton = `flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 h-11 px-3 rounded-full text-[15px] font-medium whitespace-nowrap transition ${
    uploading ? 'opacity-50 cursor-not-allowed' : 'active:scale-[0.98] cursor-pointer'
  }`
  // Cámara y Galería: sin foto, o después de tocar "Cambiar foto"
  const showSources = canChangePhoto && (!hasPhoto || choosing)

  return (
    <div className="bg-surface rounded-card shadow-card-sm p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[17px] font-semibold leading-snug text-ink">
            {titleCaseName(`${affiliate.person?.firstName ?? ''} ${affiliate.person?.lastName ?? ''}`)}
          </p>
          <p className="text-[15px] text-ink-2">CC {affiliate.personCedula}</p>
        </div>
        <PhotoStatusBadge status={affiliate.photoStatus} />
      </div>

      {/* Con «Los líderes solo ven nombre y cédula» (Configuración del Admin) el
          servidor manda solo eso y lo marca con nameOnly: sin estos datos */}
      {!affiliate.nameOnly && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 mt-3">
          {affiliate.person.phone && <Detail label="Tel">{affiliate.person.phone}</Detail>}
          {affiliate.person.address && <Detail label="Dirección">{affiliate.person.address}</Detail>}
          {affiliate.person.neighborhood && <Detail label="Barrio">{affiliate.person.neighborhood}</Detail>}
          {affiliate.person.municipality && <Detail label="Ciudad">{affiliate.person.municipality}</Detail>}
          {affiliate.votingPlace ? (
            <Detail label={w.votingPlace.Short}>
              {affiliate.votingPlace}
              {affiliate.votingTable && ` · ${w.table.One} ${affiliate.votingTable}`}
            </Detail>
          ) : (
            <Detail label={w.votingPlace.Short} muted>
              Pendiente de cruce
            </Detail>
          )}
        </dl>
      )}

      <div className="mt-4 pt-4 border-t border-hairline">
        <div className="flex items-center gap-3">
          {hasPhoto && (
            <div className="relative shrink-0">
              <AuthenticatedPhoto
                cedula={affiliate.personCedula}
                version={affiliate.uploadedAt}
                alt={`Foto de ${name}`}
                onClick={(url) => setPreviewUrl(url)}
                className="w-14 h-14 rounded-card-sm object-cover cursor-pointer hover:opacity-80"
              />
              {canChangePhoto && !choosing && !uploading && (
                <button
                  type="button"
                  onClick={handleRemove}
                  disabled={removing}
                  aria-label={`Quitar la foto de ${name}`}
                  className="absolute -top-3.5 -right-3.5 w-9 h-9 flex items-center justify-center disabled:opacity-50"
                >
                  <span
                    aria-hidden="true"
                    className="w-[26px] h-[26px] rounded-full bg-gray-800 text-white border-2 border-white flex items-center justify-center text-[15px] leading-none"
                  >
                    ×
                  </span>
                </button>
              )}
            </div>
          )}

          {uploading ? (
            <p className="flex-1 text-[15px] text-accent" role="status">
              Subiendo...
            </p>
          ) : removing ? (
            <p className="flex-1 text-[15px] text-ink-2" role="status">
              Quitando...
            </p>
          ) : showSources ? (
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
          ) : !canChangePhoto ? (
            <div className="flex-1 min-w-0 leading-snug">
              <p className="text-[14px] font-semibold text-ok">✓ Validada</p>
              <p className="text-[13px] text-ink-2">Ya no se cambia</p>
            </div>
          ) : rejected ? (
            <div className="flex-1 min-w-0 leading-snug">
              <p className="text-[14px] font-semibold text-bad">La rechazaron</p>
              <p className="text-[13px] text-ink-2">Toma una nueva</p>
            </div>
          ) : (
            <div className="flex-1 min-w-0 leading-snug">
              <p className="text-[14px] font-semibold text-ink">Foto enviada</p>
              <p className="text-[13px] text-ink-2">Esperando que la revisen</p>
            </div>
          )}
        </div>

        {/* Ya tiene foto: un solo botón para cambiarla; al tocarlo salen Cámara y Galería */}
        {hasPhoto && canChangePhoto && !choosing && !uploading && !removing && (
          <button
            type="button"
            onClick={() => setChoosing(true)}
            className={`mt-3 w-full h-11 rounded-full text-[15px] font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
              rejected ? 'bg-accent text-white hover:bg-accent-hover' : 'border-[1.5px] border-accent text-accent bg-surface hover:bg-accent/5'
            }`}
          >
            <span aria-hidden="true">🔄</span> Cambiar foto
          </button>
        )}
        {hasPhoto && choosing && !uploading && (
          <button type="button" onClick={() => setChoosing(false)} className="mt-1 w-full min-h-9 text-[14px] text-ink-2 hover:underline">
            Cancelar
          </button>
        )}
        {error && (
          <p className="mt-2 text-[13px] text-bad" role="alert">
            {error}
          </p>
        )}
      </div>

      {previewUrl && hasPhoto && (
        <PhotoViewer photos={[{ url: previewUrl, caption: name }]} index={0} onClose={() => setPreviewUrl(null)} />
      )}
    </div>
  )
}

export default LeaderDashboard