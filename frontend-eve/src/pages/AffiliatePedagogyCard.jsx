import { fullName, AFFILIATE_FLAG_COMMENT_MAX, AFFILIATE_FLAG_REASONS, AFFILIATE_FLAG_REASON_LABEL } from '../utils/pedagogyUtils.js'
import { affiliateContact, highlightParts, takenText } from '../utils/affiliateSearch.js'
import PhotoThumb from './PhotoThumb.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// Tarjeta de un afiliado en Pedagogía de Afiliados (ver AffiliatePedagogyFieldPanel).
// El nombre completo siempre (el pedagogo no conoce a la persona: tiene que
// poder leerlo entero), debajo la cédula y el estado, dónde encontrarlo
// (dirección y barrio; el celular se toca para llamar), y botones grandes:
// "📷 Tomar foto" abre la cámara directo y "🖼️ Galería" las fotos guardadas
// (con un solo botón sin "capture", Android abre solo la galería).

// Lo que coincide con la búsqueda, resaltado
export function Highlight({ text, query }) {
  return highlightParts(text, query).map((part, i) =>
    part.hit ? (
      <mark key={i} className="bg-yellow-200 text-inherit rounded-sm">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  )
}

function StatusBadge({ affiliate, locked }) {
  const base = 'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[12.5px] font-medium'
  if (affiliate.flagReason) {
    return (
      <span className={`${base} bg-red-50 text-red-700`}>
        🚩 Para eliminar · {AFFILIATE_FLAG_REASON_LABEL[affiliate.flagReason] ?? affiliate.flagReason}
      </span>
    )
  }
  if (locked) return <span className={`${base} bg-amber-50 text-amber-800`}>🔒 Con foto</span>
  if (affiliate.hasPhoto) {
    return <span className={`${base} bg-green-50 text-green-800`}>{affiliate.justUploaded ? '✓ Subida' : '✓ Con foto'}</span>
  }
  return (
    <span className={`${base} bg-field text-ink`}>
      <span className="w-[7px] h-[7px] rounded-full bg-bad" aria-hidden="true" />
      Sin foto
    </span>
  )
}

// La dirección y el celular, si los tiene (ver affiliateContact)
function Contact({ person, name }) {
  const { place, phone, tel } = affiliateContact(person)
  if (!place && !phone) return null
  return (
    <div className="mt-1 text-[13.5px] leading-snug">
      {place && (
        <p className="text-ink-2 break-words">
          <span aria-hidden="true">📍 </span>
          {place}
        </p>
      )}
      {phone &&
        (tel ? (
          <a
            href={tel}
            aria-label={`Llamar a ${name} al ${phone}`}
            className="inline-flex items-center min-h-9 font-medium text-purple-700 hover:underline break-all"
          >
            <span aria-hidden="true">📞&nbsp;</span>
            {phone}
          </a>
        ) : (
          <p className="text-ink-2 break-words">
            <span aria-hidden="true">📞 </span>
            {phone}
          </p>
        ))}
    </div>
  )
}

// Botón que abre la cámara (capture) o la galería; sube apenas se elige la foto
function SourceButton({ camera, label, ariaLabel, variant, disabled, onPick }) {
  const look = {
    fill: 'bg-purple-600 text-white hover:bg-purple-700',
    line: 'border-[1.5px] border-purple-600 text-purple-700 bg-surface hover:bg-purple-50',
    soft: 'border border-gray-300 text-ink bg-surface hover:bg-field',
  }[variant]
  return (
    <label
      className={`flex-1 min-w-0 h-11 rounded-full inline-flex items-center justify-center gap-1.5 text-[15px] font-medium whitespace-nowrap transition ${look} ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer active:scale-[0.98]'
      }`}
    >
      {label}
      <input
        type="file"
        accept="image/*"
        capture={camera ? 'environment' : undefined}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
        className="hidden"
        aria-label={ariaLabel}
      />
    </label>
  )
}

// "Marcar para eliminar": opciones grandes para el dedo (antes, una lista desplegable chiquita)
function FlagForm({ affiliate, reason, comment, saving, error, onReason, onComment, onSave, onCancel }) {
  const group = `motivo-${affiliate.personCedula}`
  return (
    <fieldset className="mt-3 pt-3 border-t border-hairline">
      <legend className="sr-only">Motivo para eliminar a {titleCaseName(fullName(affiliate.person))}</legend>
      <p className="text-[13.5px] text-ink-2" aria-hidden="true">
        ¿Por qué se marca para eliminar?
      </p>
      <div className="mt-1.5 space-y-1.5">
        {AFFILIATE_FLAG_REASONS.map((r) => {
          const on = reason === r.value
          return (
            <label
              key={r.value}
              className={`flex items-center gap-3 min-h-11 px-3 py-2 rounded-lg border cursor-pointer text-[15px] ${
                on ? 'border-red-600 bg-red-50 text-red-900' : 'border-hairline text-ink hover:bg-field'
              }`}
            >
              <input
                type="radio"
                name={group}
                value={r.value}
                checked={on}
                onChange={() => onReason(r.value)}
                className="w-5 h-5 accent-red-600 shrink-0"
              />
              {r.label}
            </label>
          )
        })}
      </div>
      {reason === 'otro' && (
        <>
          <input
            type="text"
            placeholder="Explica brevemente"
            aria-label="Explica brevemente el motivo"
            value={comment}
            maxLength={AFFILIATE_FLAG_COMMENT_MAX}
            onChange={(e) => onComment(e.target.value)}
            className="mt-2 w-full h-11 border border-gray-300 rounded-lg px-3 text-[16px] focus:outline-none focus:ring-2 focus:ring-red-300"
          />
          {comment.length >= AFFILIATE_FLAG_COMMENT_MAX - 100 && (
            <p className="mt-1 text-right text-[12px] text-ink-2" aria-live="polite">
              {comment.length} de {AFFILIATE_FLAG_COMMENT_MAX} letras
            </p>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      <div className="flex gap-2 mt-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="h-11 px-5 rounded-full border border-gray-300 text-[15px] text-ink-2 hover:bg-field disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={!reason || saving}
          className="flex-1 h-11 rounded-full bg-red-600 text-white text-[15px] font-medium hover:bg-red-700 disabled:opacity-50"
        >
          {saving ? 'Guardando...' : '🚩 Marcar'}
        </button>
      </div>
    </fieldset>
  )
}

function AffiliatePedagogyCard({
  affiliate: a,
  query,
  uploading,
  removing,
  error,
  flag, // { open, reason, comment, saving, error } — el formulario de "Marcar para eliminar"
  onPick,
  onView,
  onRemove,
  onOpenFlag,
  onFlagReason,
  onFlagComment,
  onSaveFlag,
  onCloseFlag,
  onUnflag,
}) {
  const name = titleCaseName(fullName(a.person))
  // La subió otro Pedagogo: se ve, pero no se cambia ni se quita (solo el Admin)
  const locked = a.hasPhoto && a.uploadedByOther
  const mine = a.hasPhoto && !locked

  return (
    <div
      className={`rounded-card-sm p-3.5 ${a.flagReason ? 'bg-gray-50 border border-dashed border-red-200' : 'bg-surface shadow-card-sm'}`}
    >
      <div className="flex items-start gap-3">
        {a.hasPhoto && a.photoUrl && (
          <button type="button" onClick={onView} aria-label={`Ver la foto de ${name}`} className="shrink-0">
            <PhotoThumb
              thumbUrl={a.thumbUrl}
              url={a.photoUrl}
              className={`w-[52px] h-[52px] object-cover rounded-lg border ${a.justUploaded ? 'border-green-400' : 'border-gray-200'}`}
            />
          </button>
        )}
        <div className="flex-1 min-w-0">
          <p className={`text-[15.5px] font-semibold leading-snug break-words ${a.flagReason ? 'text-ink-2' : 'text-ink'}`}>
            <Highlight text={name} query={query} />
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            <span>
              CC <Highlight text={a.personCedula} query={query} />
            </span>
            {!uploading && <StatusBadge affiliate={a} locked={locked} />}
          </div>
          <Contact person={a.person} name={name} />
          {mine && a.uploadedAt && <p className="text-[13px] text-ink-2 mt-0.5">Tomada {takenText(a.uploadedAt)}</p>}
          {error && <p className="text-sm text-red-600 mt-1">{error}</p>}
        </div>
      </div>

      {uploading ? (
        <p role="status" className="mt-3 h-11 rounded-full bg-purple-50 text-purple-700 text-[15px] flex items-center justify-center gap-2">
          <span className="w-4 h-4 border-2 border-purple-300 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
          Subiendo foto…
        </p>
      ) : a.flagReason ? (
        <div className="flex justify-end mt-1">
          <button
            type="button"
            onClick={onUnflag}
            disabled={flag.saving}
            className="min-h-9 text-[13px] text-ink-2 hover:underline disabled:opacity-50"
          >
            Quitar marca
          </button>
        </div>
      ) : locked ? (
        <p className="mt-2 text-[13px] text-amber-800">
          La subió {titleCaseName(a.uploadedByName) || 'otro Pedagogo'}. Solo el Admin puede cambiarla o quitarla.
        </p>
      ) : flag.open ? (
        <FlagForm
          affiliate={a}
          reason={flag.reason}
          comment={flag.comment}
          saving={flag.saving}
          error={flag.error}
          onReason={onFlagReason}
          onComment={onFlagComment}
          onSave={onSaveFlag}
          onCancel={onCloseFlag}
        />
      ) : (
        <>
          <div className="flex gap-2 mt-3">
            <SourceButton
              camera
              variant={mine ? 'soft' : 'fill'}
              label={mine ? '📷 Tomar otra' : '📷 Tomar foto'}
              ariaLabel={`Tomar la foto de ${name} con la cámara`}
              disabled={removing}
              onPick={onPick}
            />
            <SourceButton
              variant={mine ? 'soft' : 'line'}
              label="🖼️ Galería"
              ariaLabel={`Elegir la foto de ${name} de la galería`}
              disabled={removing}
              onPick={onPick}
            />
          </div>
          <div className={`flex mt-1.5 ${mine ? 'justify-end' : 'justify-start'}`}>
            {mine ? (
              <button
                type="button"
                onClick={onRemove}
                disabled={removing}
                className="min-h-9 text-[13px] text-ink-2 hover:underline disabled:opacity-50"
              >
                {removing ? 'Quitando...' : 'Quitar foto'}
              </button>
            ) : (
              // Si tiene foto no se puede marcar para eliminar: ahí simplemente no sale
              <button type="button" onClick={onOpenFlag} className="min-h-9 text-[13px] text-ink-2 hover:text-red-700 hover:underline">
                🚩 Marcar para eliminar
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default AffiliatePedagogyCard
