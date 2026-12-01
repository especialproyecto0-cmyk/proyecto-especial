import { useEffect, useRef, useState } from 'react'
import useIsPhone from '../hooks/useIsPhone.js'
import { PhotoSources } from './PersonPhotoPicker.jsx'

// «Foto (opcional)» en los formularios para agregar personas: Cargas › Manual
// (coordinador, líder y afiliado), la planilla del digitador y «Digitar» del coordinador. No es
// obligatoria: sin foto se guarda igual. Se sube después de guardar a la
// persona (ver utils/photoUpload.js) y la línea de abajo dice cómo le fue.
// En el celular, «Cámara» y «Galería» (ver PhotoSources); en el computador,
// un solo botón para escoger el archivo.
// required: el Admin la pidió (punto 86, ver utils/requiredFields.js): «Foto *» en vez de «(opcional)».
// missing: se tocó «Guardar» sin ella: «Falta la foto» en rojo. data-field="photo" es para llevar ahí el cursor.
export default function OptionalPhotoField({ file, onChange, who = 'esta persona', disabled = false, required = false, missing = false }) {
  const isPhone = useIsPhone()
  const inputRef = useRef(null)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  // En el celular, «Cambiar» muestra otra vez «Cámara» y «Galería» (con un solo botón, Android abre solo la galería)
  const [changing, setChanging] = useState(false)

  useEffect(() => {
    if (!file) return undefined
    const url = URL.createObjectURL(file)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección existe solo mientras se ve la foto
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function choose(next) {
    setError('')
    setChanging(false)
    onChange(next)
  }

  function pick(e) {
    const next = e.target.files?.[0]
    e.target.value = ''
    if (!next) return
    if (!next.type.startsWith('image/')) return setError('Eso no es una foto. Escoge una imagen.')
    choose(next)
  }

  return (
    <div className="mb-3" data-field="photo">
      <p className="text-[13px] text-ink-2 mb-1.5">{required ? 'Foto *' : 'Foto (opcional)'}</p>
      <input ref={inputRef} type="file" accept="image/*" onChange={pick} className="hidden" aria-label={`Escoger la foto de ${who}`} />
      {file && preview ? (
        <div className="flex flex-wrap items-center gap-3">
          <img src={preview} alt={`Foto escogida de ${who}`} className="w-16 h-16 rounded-card-sm object-cover border border-hairline" />
          {isPhone && changing ? (
            <div className="w-full space-y-1.5">
              <PhotoSources who={who} disabled={disabled} onPick={choose} />
              <button type="button" onClick={() => setChanging(false)} className="text-[13px] font-medium text-ink-2 underline">
                Dejar la que está
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => (isPhone ? setChanging(true) : inputRef.current?.click())}
              disabled={disabled}
              className="h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50"
            >
              Cambiar
            </button>
          )}
          <button
            type="button"
            onClick={() => choose(null)}
            disabled={disabled}
            className="h-9 px-3 rounded-full text-[13px] font-medium text-bad hover:bg-field disabled:opacity-50"
          >
            Quitar
          </button>
        </div>
      ) : isPhone ? (
        <PhotoSources who={who} disabled={disabled} onPick={choose} />
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="w-full h-11 rounded-full border border-dashed border-hairline text-[14px] font-medium text-ink-2 hover:bg-field disabled:opacity-50"
        >
          📷 Escoger una foto
        </button>
      )}
      {error && <p className="text-[13px] text-bad mt-1.5">{error}</p>}
      {missing && !file && <p className="text-[13px] font-medium text-bad mt-1.5">Falta la foto</p>}
    </div>
  )
}

const RESULTS = {
  uploading: { text: '📷 Subiendo la foto…', className: 'text-ink-2' },
  ok: { text: '📷 Con foto.', className: 'text-ink-2' },
  had: { text: '📷 Ya tenía foto: se dejó la que tenía.', className: 'text-ink-2' },
  failed: { text: 'La foto no subió. Puedes ponerla después desde su ficha.', className: 'text-bad font-medium' },
  lost: { text: 'La foto no se guarda sin señal: se guardó la persona sin foto.', className: 'font-medium' },
}

// Cómo le fue a la foto, debajo del «✓ Guardado» (status: una de RESULTS)
export function PhotoResult({ status, failedText }) {
  const result = RESULTS[status]
  if (!result) return null
  return <p className={`mt-0.5 ${result.className}`}>{status === 'failed' && failedText ? failedText : result.text}</p>
}
