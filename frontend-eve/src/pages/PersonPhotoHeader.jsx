import { useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import Sheet from './Sheet.jsx'
import { PhotoConfirm, PhotoSources } from './PersonPhotoPicker.jsx'
import { personPhotoCaption } from '../utils/personPhotos.js'
import { uploadPersonPhoto } from '../utils/photoUpload.js'
import { titleCaseName } from '../utils/homeSummary.js'

// La foto de la persona arriba en la ficha, junto al nombre: una por cédula,
// la misma si es coordinador, líder y afiliado (no es la foto del volante que
// valida el Revisor; esa sigue en «📷 Fotos»). Se ve grande al tocarla. El
// Admin y el Supervisor (canEdit) la ponen, la cambian o la quitan.
// state: lo de usePersonPhoto. Ver backend-eve/src/people/person-photo.service.ts.

function PersonPhotoHeader({ cedula, name, canEdit, state }) {
  const [viewing, setViewing] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  if (!state.enabled) return null
  const { photo } = state

  async function save() {
    setBusy(true)
    setError('')
    try {
      await uploadPersonPhoto(cedula, file)
      setFile(null)
      setChoosing(false)
      state.reload()
    } catch (err) {
      setError(err.serverMessage || err.message || 'No se pudo guardar la foto. Inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const ok = await confirm({
      overFicha: true,
      title: '¿Quitar la foto?',
      message:
        photo.kind === 'registro'
          ? `${titleCaseName(name)} queda sin foto arriba. La del registro sigue en «📷 Fotos», y le puedes poner otra cuando quieras.`
          : `${titleCaseName(name)} queda sin foto de la persona. Puedes ponerle otra cuando quieras.`,
      confirmLabel: 'Quitar foto',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/person-photos/${encodeURIComponent(cedula)}`)
      state.reload()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo quitar la foto. Inténtalo otra vez.')
    }
  }

  return (
    <div className="flex flex-col items-center gap-1 shrink-0 w-20">
      {photo ? (
        <button type="button" onClick={() => setViewing(true)} aria-label={`Ver la foto de ${name}`} className="rounded-full">
          <img
            src={photo.thumbUrl ?? photo.url}
            alt=""
            className="w-[72px] h-[72px] rounded-full object-cover border border-gray-200 bg-gray-100"
          />
        </button>
      ) : (
        <span
          className="w-[72px] h-[72px] rounded-full bg-gray-50 border-2 border-dashed border-gray-300 flex items-center justify-center text-2xl"
          aria-label="Sin foto de la persona"
          role="img"
        >
          📷
        </span>
      )}
      {canEdit && (
        <div className="flex flex-col items-center text-xs leading-tight gap-0.5">
          <button type="button" onClick={() => setChoosing(true)} className="text-purple-700 font-medium hover:underline">
            {photo ? 'Cambiar' : 'Poner foto'}
          </button>
          {photo && (
            <button type="button" onClick={remove} className="text-red-600 hover:underline">
              Quitar
            </button>
          )}
        </div>
      )}
      {error && !file && <p className="text-[11px] text-red-600 text-center">{error}</p>}

      {choosing && !file && (
        <Sheet
          title={photo ? `Cambiar la foto de ${titleCaseName(name)}` : `La foto de ${titleCaseName(name)}`}
          subtitle="Que se le vea la cara."
          onClose={() => setChoosing(false)}
          overFicha
        >
          <PhotoSources who={name} onPick={setFile} />
        </Sheet>
      )}
      {file && (
        <PhotoConfirm
          file={file}
          title={`¿Es la foto de ${titleCaseName(name)}?`}
          note={photo ? 'Reemplaza la que tiene ahora.' : 'Es la misma en todos sus roles: coordinador, líder y afiliado.'}
          busy={busy}
          error={error}
          onSave={save}
          onOther={() => setFile(null)}
          onClose={() => {
            setFile(null)
            setChoosing(false)
          }}
          overFicha
        />
      )}
      {viewing && photo && (
        <PhotoViewer
          photos={[{ url: photo.url, caption: personPhotoCaption(photo) }]}
          index={0}
          onIndex={() => {}}
          onClose={() => setViewing(false)}
        />
      )}
      {confirmDialog}
    </div>
  )
}

export default PersonPhotoHeader
