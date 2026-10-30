import { useEffect, useState } from 'react'
import Sheet from './Sheet.jsx'

// La foto de la persona: «📷 Cámara» y «🖼️ Galería» (con un solo botón sin
// «capture», Android abre solo la galería y no deja tomar la foto), y antes de
// guardar se ve grande y se confirma. Ver PersonPhotoService en el servidor.

const sourceButton =
  'flex-1 min-w-0 h-12 rounded-card-sm flex items-center justify-center gap-1.5 text-[15px] font-semibold cursor-pointer select-none'

// Los dos botones. selfie: la foto de uno mismo (con la cámara de adelante).
export function PhotoSources({ who, selfie = false, disabled = false, onPick }) {
  const [error, setError] = useState('')
  function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('Eso no es una foto. Escoge una imagen.')
    setError('')
    onPick(file)
  }
  return (
    <div className="w-full">
      <div className="flex gap-2">
        <label className={`${sourceButton} bg-accent text-white hover:bg-accent-hover ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
          <span aria-hidden="true">📷</span> Cámara
          <input
            type="file"
            accept="image/*"
            capture={selfie ? 'user' : 'environment'}
            className="hidden"
            onChange={pick}
            disabled={disabled}
            aria-label={selfie ? 'Tomar tu foto con la cámara' : `Tomar la foto de ${who} con la cámara`}
          />
        </label>
        <label
          className={`${sourceButton} border-[1.5px] border-accent text-accent bg-surface hover:bg-accent/5 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
        >
          <span aria-hidden="true">🖼️</span> Galería
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={pick}
            disabled={disabled}
            aria-label={selfie ? 'Escoger tu foto de la galería' : `Escoger la foto de ${who} de la galería`}
          />
        </label>
      </div>
      {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
    </div>
  )
}

// La foto escogida, grande, para confirmar que es la persona
export function PhotoConfirm({ file, title, note, busy, error, onSave, onOther, onClose, overFicha = false }) {
  // La dirección para verla se crea y se suelta en el mismo efecto (con useMemo,
  // al montar dos veces en desarrollo se soltaba antes de mostrarla)
  const [preview, setPreview] = useState(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección existe solo mientras se ve la foto
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <Sheet title={title} onClose={busy ? () => {} : onClose} overFicha={overFicha}>
      <div className="flex flex-col items-center text-center gap-3">
        {preview ? (
          <img src={preview} alt="La foto escogida" className="w-44 h-44 rounded-full object-cover bg-field border border-hairline" />
        ) : (
          <span className="w-44 h-44 rounded-full bg-field border border-hairline" aria-hidden="true" />
        )}
        {note && <p className="text-[14px] text-ink-2">{note}</p>}
        {error && (
          <p role="alert" className="w-full text-[13px] text-bad bg-red-50 border border-red-200 rounded-card-sm px-3 py-2">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          className="w-full h-12 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Guardando…' : 'Guardar foto'}
        </button>
        <button
          type="button"
          onClick={onOther}
          disabled={busy}
          className="w-full h-11 rounded-card-sm border border-hairline text-accent text-[15px] font-medium disabled:opacity-50"
        >
          Escoger otra
        </button>
      </div>
    </Sheet>
  )
}

// Su foto redonda, o sus iniciales si no tiene (o si sin señal no carga)
export function PersonAvatar({ src, name, size = 'w-10 h-10 text-[13px]' }) {
  const [broken, setBroken] = useState(null)
  const initials = String(name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()
  if (src && broken !== src)
    return <img src={src} alt="" onError={() => setBroken(src)} className={`${size} rounded-full object-cover shrink-0 bg-field`} />
  return (
    <span
      className={`${size} rounded-full bg-accent/10 text-accent font-bold flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  )
}
