import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { personProblem } from '../utils/personForm.js'
import { correctionPayload } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { DEFAULT_ALERTS, typingWarnings } from '../utils/coordinatorAlerts.js'

// «Corregir ahora» (el coordinador): lo que le devolvió el verificador, uno
// por uno y con todo ya lleno. Arriba, qué hay que revisar; cambia solo eso y
// «Guardar y siguiente» (vuelve al verificador marcado «Corregido»). La
// cédula no se cambia. Solo con el plazo abierto y con señal. Ver backend
// coordinator-digit.service.ts › correct y myReturned.
// leaderCedula: solo los de ese líder. renderPhoto(draft, onDone): la ventana
// de la foto (la de CoordinatorHome), para cuando lo que falta es la foto.

const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const dataOf = (d) => Object.fromEntries(FIELDS.map((k) => [k, d[k] ?? '']))

function ReturnedFlow({ leaderCedula = null, leaders = [], me, onClose, onDone, renderPhoto }) {
  const [items, setItems] = useState(null)
  const [index, setIndex] = useState(0)
  const [data, setData] = useState(null)
  const [fixed, setFixed] = useState(0)
  const [others, setOthers] = useState({}) // lo enviado a cada líder, para el aviso mientras corrige
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [photoFor, setPhotoFor] = useState(null)

  useEffect(() => {
    api
      .get('/coordinator-digit/returned')
      .then((res) => {
        const list = leaderCedula ? res.data.filter((d) => d.leaderCedula === leaderCedula) : res.data
        setItems(list)
        if (list[0]) setData(dataOf(list[0]))
      })
      .catch((err) => setError(isUnreachable(err) ? 'Sin señal: para corregir necesitas internet.' : err.response?.data?.message || 'No se pudo cargar'))
  }, [leaderCedula])

  const item = items?.[index] ?? null
  const leaderOfItem = item?.leaderCedula
  useEffect(() => {
    if (!leaderOfItem || others[leaderOfItem]) return
    api
      .get(`/coordinator-digit/leaders/${encodeURIComponent(leaderOfItem)}/drafts`)
      .then((res) => setOthers((prev) => ({ ...prev, [leaderOfItem]: res.data.filter((d) => d.state !== 'not-in') })))
      .catch(() => {})
  }, [leaderOfItem, others])

  function go(next) {
    setIndex(next)
    setError('')
    if (items?.[next]) setData(dataOf(items[next]))
  }

  async function save() {
    if (!item || saving) return
    setSaving(true)
    setError('')
    try {
      await api.patch(`/coordinator-digit/drafts/${item.id}`, correctionPayload({ ...data, cedula: item.cedula }, OMIT))
      setFixed((k) => k + 1)
      go(index + 1)
    } catch (err) {
      setError(isUnreachable(err) ? 'Sin señal: para corregir necesitas internet. Inténtalo cuando vuelva.' : err.response?.data?.message || 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  const leader = leaders.find((l) => l.cedula === item?.leaderCedula)
  const warnings = item && data ? typingWarnings(data, { others: others[item.leaderCedula] ?? [], leader, me, settings: me?.alerts ?? DEFAULT_ALERTS, skipId: item.id }) : []
  const canSave = data && data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !saving
  const done = items !== null && index >= items.length

  return (
    <Sheet
      title="Corregir lo devuelto"
      subtitle={items && !done && item ? `Vas en ${n(index + 1)} de ${n(items.length)} · líder ${titleCaseName(item.leaderName)}` : undefined}
      onClose={() => (fixed > 0 ? onDone(fixed) : onClose())}
      wide
    >
      {items === null && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {items !== null && items.length === 0 && <p className="text-[14px] text-ink-2">No tienes nada por corregir.</p>}
      {done && items.length > 0 && (
        <div className="text-center py-2">
          <p className="text-[17px] font-semibold text-ink">
            {fixed === 0 ? 'No corregiste ninguno' : `✓ Corregiste ${fixed === 1 ? '1' : n(fixed)}`}
          </p>
          <p className="text-[14px] text-ink-2 mt-1">
            {fixed > 0 ? 'Le llegan otra vez al verificador, marcados «Corregido».' : 'Los que saltaste siguen por corregir.'}
          </p>
          <button
            type="button"
            onClick={() => (fixed > 0 ? onDone(fixed) : onClose())}
            className="mt-4 w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover"
          >
            Listo
          </button>
        </div>
      )}
      {item && data && !done && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) save()
          }}
          noValidate
        >
          <div role="note" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            <p className="font-semibold">↩ {item.reason}</p>
            <p className="text-[12.5px] mt-0.5">Cambia solo eso. Lo demás ya quedó guardado.</p>
          </div>
          <p className="text-[13px] text-ink-2 mb-2">
            CC <b className="text-ink">{item.cedula}</b>
          </p>
          <PersonFields data={data} onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))} omit={OMIT} cedula={{ readOnly: true, hidden: true }} />
          <PersonProblem data={data} />
          {warnings.length > 0 && (
            <div role="status" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13.5px] text-amber-900 space-y-1">
              {warnings.map((w) => (
                <p key={w.field}>⚠ {w.text}</p>
              ))}
            </div>
          )}
          {item.returnFields.includes('photo') && renderPhoto && (
            <button
              type="button"
              onClick={() => setPhotoFor(item)}
              className="mb-3 w-full h-11 rounded-full border border-accent/40 text-accent text-[15px] font-medium hover:bg-field"
            >
              📷 {item.photo ? 'Cambiar la foto' : 'Agregar la foto'}
            </button>
          )}
          {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={saving}
              className="h-11 px-5 rounded-full border border-hairline text-[15px] font-medium text-ink-2 disabled:opacity-50"
            >
              Saltar
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40"
            >
              {saving ? 'Guardando…' : index + 1 < items.length ? 'Guardar y siguiente' : 'Guardar'}
            </button>
          </div>
        </form>
      )}
      {error && items === null && <p className="text-[14px] text-bad">{error}</p>}
      {photoFor &&
        renderPhoto(photoFor, () => {
          setPhotoFor(null)
          setItems((list) => list.map((d) => (d.id === photoFor.id ? { ...d, photo: d.photo ?? 'nueva' } : d)))
        })}
    </Sheet>
  )
}

export default ReturnedFlow
