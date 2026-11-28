import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { PhotoSources } from './PersonPhotoPicker.jsx'
import { uploadContactPhoto } from '../utils/photoUpload.js'
import { newClientId } from '../utils/notebook.js'
import { isNetworkError } from '../utils/offlineQueue.js'
import {
  canSend,
  contactBadge,
  contactLine,
  contactName,
  inEveLabel,
  queueContact,
  readPendingContacts,
  writePendingContacts,
} from '../utils/contacts.js'
import { ContactBadge } from './ContactBits.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

const FIELDS = ['firstName', 'lastName', 'phone', 'cedula', 'place', 'note']
const inputClass = 'w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink'

// Un contacto de «Mi libreta» (nuevo o uno que ya está): sus datos, la foto, «Pasar a afiliado» y cómo va.
// Sin señal, uno nuevo queda en el equipo y se sube solo (ver notebookSync.js). onSend: abre «Mandar al admin».
export default function ContactSheet({ contact = null, owner, onClose, onSaved, onSend }) {
  const { openPerson } = usePersonDetail()
  const [confirm, confirmDialog] = useConfirm()
  const [current, setCurrent] = useState(contact)
  const [data, setData] = useState(() => Object.fromEntries(FIELDS.map((k) => [k, contact?.[k] ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [checked, setChecked] = useState(null)
  const [photo, setPhoto] = useState(contact?.thumbUrl ?? null)
  // Uno nuevo: la foto se escoge en el mismo formulario y se sube al guardar; la ventana se cierra (A2 del plan entre sesiones)
  const [newPhoto, setNewPhoto] = useState(null)
  const [newPhotoUrl, setNewPhotoUrl] = useState(null)
  useEffect(() => {
    if (!newPhoto) return undefined
    const url = URL.createObjectURL(newPhoto)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección existe solo mientras se ve la foto
    setNewPhotoUrl(url)
    return () => {
      URL.revokeObjectURL(url)
      setNewPhotoUrl(null)
    }
  }, [newPhoto])
  const waiting = current?.status === 'pending'
  // El Auxiliar del Visor ve todos los contactos de la libreta, pero cambia y borra solo los que agregó
  // él (canChange lo dice el servidor); igual los puede pasar a afiliado
  const locked = !!current && current.canChange === false
  const isNew = !current?.id

  // Al escribir la cédula: si ya está en EVE, se dice (igual se puede guardar con la nota)
  useEffect(() => {
    const cedula = String(data.cedula ?? '').replace(/[\s.]/g, '')
    if (!/^\d{5,10}$/.test(cedula)) return
    let alive = true
    const timer = setTimeout(() => {
      api
        .get('/notebook/contacts/check', { params: { cedula } })
        .then((res) => alive && setChecked(res.data))
        .catch(() => {})
    }, 400)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [data.cedula])
  const cedulaNow = String(data.cedula ?? '').replace(/[\s.]/g, '')
  const inEve = checked?.cedula === cedulaNow ? checked.inEve : null

  const set = (k) => (e) => setData((d) => ({ ...d, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    if (!data.firstName.trim()) return setError('Escribe el nombre.')
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (isNew) {
        const body = { clientId: newClientId(), ...data }
        let created
        try {
          created = (await api.post('/notebook/contacts', body)).data
        } catch (err) {
          if (!isNetworkError(err)) throw err
          // Sin señal: queda en el equipo y se sube sola (la foto no: se pone cuando vuelva la señal)
          const ok = writePendingContacts(owner, queueContact(readPendingContacts(owner), { ...body, at: new Date().toISOString() }))
          if (!ok) throw new Error('No hay espacio en este equipo para guardarlo.', { cause: err })
          onSaved?.({
            message: newPhoto
              ? 'Sin señal: el contacto quedó en este equipo y se sube solo. La foto no se guarda sin señal: pónsela cuando vuelva.'
              : 'Sin señal: el contacto quedó en este equipo y se sube solo cuando vuelva la señal.',
          })
          onClose()
          return
        }
        if (newPhoto) {
          try {
            await uploadContactPhoto(created.id, newPhoto)
          } catch (err) {
            // El contacto ya quedó: la ventana sigue abierta con él, para volver a intentar la foto
            setCurrent(created)
            setNewPhoto(null)
            setError(
              `El contacto quedó guardado, pero la foto no se pudo subir${err.serverMessage ? ` (${err.serverMessage})` : ''}. Vuelve a ponerla aquí abajo.`,
            )
            onSaved?.()
            return
          }
        }
        onSaved?.({ message: newPhoto ? 'Contacto guardado, con su foto.' : 'Contacto guardado.' })
        onClose()
        return
      } else {
        const res = await api.patch(`/notebook/contacts/${current.id}`, data)
        setCurrent(res.data)
        setNotice('Cambios guardados.')
      }
      onSaved?.()
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'No se pudo guardar. Intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function addPhoto(file) {
    setBusy(true)
    setError('')
    try {
      await uploadContactPhoto(current.id, file)
      setPhoto(URL.createObjectURL(file))
      onSaved?.()
    } catch (err) {
      setError(err.serverMessage || 'No se pudo guardar la foto. Revisa la señal e inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  async function withdraw() {
    setBusy(true)
    try {
      await api.post('/notebook/contacts/withdraw', { ids: [current.id] })
      setCurrent((c) => ({ ...c, status: null, sentAt: null, leaderName: null }))
      setNotice('Lo retiraste: el admin ya no lo ve.')
      onSaved?.()
    } catch {
      setError('No se pudo retirar. Intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `¿Borrar a ${contactName(current)} de tus contactos?`,
      message: waiting ? 'Está esperando al admin: también se retira.' : 'Se borra de tu libreta. No toca a nadie de la campaña.',
      confirmLabel: 'Borrar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/notebook/contacts/${current.id}`)
      onSaved?.()
      onClose()
    } catch {
      setError('No se pudo borrar. Intenta de nuevo.')
    }
  }

  const badge = current?.id ? contactBadge(current) : null
  return (
    <Sheet
      title={isNew ? 'Nuevo contacto' : contactName(current)}
      subtitle={isNew ? 'Alguien que conociste y no quieres olvidar.' : null}
      onClose={onClose}
    >
      {!isNew && (
        <div className="mb-4 flex items-start gap-3">
          {photo ? (
            <img src={photo} alt={`Foto con ${contactName(current)}`} className="w-16 h-16 rounded-full object-cover shrink-0" />
          ) : null}
          <div className="min-w-0 flex-1">
            <ContactBadge badge={badge} />
            <p className="mt-1 text-[14px] text-ink">{contactLine(current)}</p>
          </div>
        </div>
      )}

      <form onSubmit={save} className="space-y-3">
        <fieldset disabled={busy || waiting || locked} className="space-y-3 disabled:opacity-90">
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1">
              Nombres <span className="font-normal text-ink-2">(obligatorio)</span>
            </span>
            <input value={data.firstName} onChange={set('firstName')} autoFocus={isNew} className={inputClass} />
          </label>
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1">
              Apellidos <span className="font-normal text-ink-2">(para pasarlo a afiliado)</span>
            </span>
            <input value={data.lastName} onChange={set('lastName')} className={inputClass} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[14px] font-medium text-ink mb-1">Celular</span>
              <input type="tel" inputMode="tel" value={data.phone} onChange={set('phone')} className={inputClass} />
            </label>
            <label className="block">
              <span className="block text-[14px] font-medium text-ink mb-1">
                Cédula <span className="font-normal text-ink-2">(si te la dio)</span>
              </span>
              <input inputMode="numeric" value={data.cedula} onChange={set('cedula')} className={inputClass} />
            </label>
          </div>
          {inEve && (
            <p role="status" className="rounded-card-sm bg-accent/10 px-3 py-2 text-[13px] text-ink">
              Ya está en la campaña: {inEveLabel(inEve)}.{' '}
              <button type="button" onClick={() => openPerson(cedulaNow)} className="font-semibold text-accent hover:underline">
                Ver su ficha
              </button>
              <br />
              <span className="text-ink-2">Igual lo puedes guardar aquí con tu nota.</span>
            </p>
          )}
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1">¿Dónde lo conociste?</span>
            <input value={data.place} onChange={set('place')} className={inputClass} />
          </label>
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1">Nota</span>
            <textarea
              rows={2}
              value={data.note}
              onChange={set('note')}
              className="w-full rounded-card-sm border border-hairline bg-field px-3 py-2 text-[16px] text-ink"
            />
          </label>
          {isNew && (
            <div>
              <p className="text-[14px] font-medium text-ink mb-2">
                Foto con la persona <span className="font-normal text-ink-2">(opcional)</span>
              </p>
              {newPhoto ? (
                <div className="flex items-center gap-3">
                  {newPhotoUrl && <img src={newPhotoUrl} alt="La foto que escogiste" className="w-16 h-16 rounded-full object-cover shrink-0" />}
                  <button
                    type="button"
                    onClick={() => setNewPhoto(null)}
                    className="min-h-11 rounded-full border border-hairline px-4 text-[14px] font-semibold text-ink"
                  >
                    Quitar la foto
                  </button>
                </div>
              ) : (
                <PhotoSources who={data.firstName.trim() || 'la persona'} disabled={busy} onPick={setNewPhoto} />
              )}
            </div>
          )}
        </fieldset>

        {waiting && !locked && <p className="text-[13px] text-ink-2">Está esperando al admin: para cambiarlo, retíralo primero.</p>}
        {locked && (
          <p className="text-[13px] text-ink-2">
            {current.by ? `Lo agregó ${titleCaseName(current.by)}: ` : ''}solo quien lo agregó o el Visor lo pueden cambiar o borrar.
          </p>
        )}
        {error && <p className="text-[14px] text-bad">{error}</p>}
        {notice && (
          <p role="status" className="text-[14px] text-ok">
            {notice}
          </p>
        )}

        {!waiting && !locked && (
          <button
            type="submit"
            disabled={busy}
            className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold disabled:opacity-50"
          >
            {busy ? 'Guardando…' : isNew ? 'Guardar contacto' : 'Guardar cambios'}
          </button>
        )}
      </form>

      {!isNew && (
        <div className="mt-5 pt-4 border-t border-hairline space-y-3">
          {!waiting && !locked && current.status !== 'added' && (
            <div>
              <p className="text-[14px] font-medium text-ink mb-2">Foto con la persona</p>
              <PhotoSources who={contactName(current)} disabled={busy} onPick={addPhoto} />
            </div>
          )}
          {canSend(current) && (
            <button
              type="button"
              onClick={() => onSend([current])}
              className="w-full h-12 rounded-full border-[1.5px] border-accent text-accent text-[15px] font-semibold hover:bg-accent/5"
            >
              Pasar a afiliado…
            </button>
          )}
          {waiting && (
            <button
              type="button"
              onClick={withdraw}
              disabled={busy}
              className="w-full h-11 rounded-full border border-hairline text-[15px] font-semibold text-ink disabled:opacity-50"
            >
              Retirar (que el admin ya no lo vea)
            </button>
          )}
          {!locked && (
            <button type="button" onClick={remove} className="w-full h-11 rounded-full text-[15px] font-medium text-bad hover:bg-bad/5">
              Borrar contacto
            </button>
          )}
        </div>
      )}
      {confirmDialog}
    </Sheet>
  )
}
