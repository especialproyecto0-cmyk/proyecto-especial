import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { PhotoConfirm, PhotoSources } from './PersonPhotoPicker.jsx'
import { PersonPhotoThumb } from './PersonPhotoThumb.jsx'
import { uploadPersonPhoto } from '../utils/photoUpload.js'
import { titleCaseName } from '../utils/homeSummary.js'

// «Verificación» de la campaña de origen: la otra campaña devolvió a alguien por la foto (o dijo que
// es falsa o repetida) y aquí se le pone una nueva: la foto de registro de la persona, la misma de su
// ficha (no la del volante). photo: { thumb, full } (ver backend campaign-verify/verify-photos.ts).
// changed: ya tiene una nueva desde que se la devolvieron. onChanged(photo): se guardó la nueva.

function ReplacePersonPhoto({ cedula, name, photo, changed, required = false, onChanged }) {
  const [choosing, setChoosing] = useState(false)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    try {
      await uploadPersonPhoto(cedula, file)
      const res = await api.get(`/person-photos/${encodeURIComponent(cedula)}`)
      const view = res.data?.photo
      setFile(null)
      setChoosing(false)
      onChanged(view ? { thumb: view.thumbUrl ?? view.url ?? null, full: view.url ?? null } : photo)
    } catch (err) {
      setError(err.serverMessage || err.response?.data?.message || err.message || 'No se pudo guardar la foto. Inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="flex items-center gap-3 rounded-card-sm border border-hairline bg-surface px-3 py-2"
      aria-label={`La foto de ${name}`}
      role="group"
    >
      <PersonPhotoThumb key={photo?.thumb || photo?.full || 'sin'} photo={photo} name={name} size="w-16 h-16" />
      <div className="min-w-0 flex-1">
        {changed ? (
          <p className="text-[14px] text-ok font-medium">✓ Ya tiene la foto nueva.</p>
        ) : (
          <p className="text-[14px] text-ink">
            {required ? <b>Ponle una foto nueva</b> : 'Si hace falta, ponle otra'}: que se le vea la cara.
          </p>
        )}
        <button
          type="button"
          onClick={() => setChoosing(true)}
          className="mt-1 min-h-10 text-[14px] font-semibold text-accent hover:underline"
        >
          {changed ? 'Cambiarla otra vez' : 'Cambiar la foto'}
        </button>
        {error && !file && <p className="text-[14px] text-bad">{error}</p>}
      </div>
      {choosing && !file && (
        <Sheet title={`La foto de ${titleCaseName(name)}`} subtitle="Que se le vea la cara." onClose={() => setChoosing(false)}>
          <PhotoSources who={name} onPick={setFile} />
        </Sheet>
      )}
      {file && (
        <PhotoConfirm
          file={file}
          title={`¿Es la foto de ${titleCaseName(name)}?`}
          note="Reemplaza la que tiene ahora, también en su ficha."
          busy={busy}
          error={error}
          onSave={save}
          onOther={() => setFile(null)}
          onClose={() => {
            setFile(null)
            setChoosing(false)
          }}
        />
      )}
    </div>
  )
}

export default ReplacePersonPhoto
