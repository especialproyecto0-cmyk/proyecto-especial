import { useState } from 'react'
import api from '../api/axios.js'
import AddressInput from './AddressInput.jsx'
import CityField from './CityField.jsx'
import { cellphoneProblem, cleanPhone } from '../utils/addressFormat.js'
import { municipalityProblem } from '../utils/municipalities.js'
import { removalBody } from '../utils/removalReasons.js'
import RemovalReasonPicker from './RemovalReasonPicker.jsx'

// Modal genérico de "ver/editar/transferir/eliminar" para Grupos, Coordinadores,
// Líderes y Afiliados — los 4 comparten la misma forma (una Persona + a quién
// pertenecen), así que un solo componente sirve para los 4 en vez de repetir
// el mismo formulario 4 veces.
//
// fields: [{ key, label, type? }] — type: 'text' (por defecto) | 'date' | 'tel' |
//   'cellphone' (se limpia y se revisa) | 'address' (por partes, ver AddressInput) |
//   'city' (de la lista de municipios, ver CityField)
// parent: { label, field, value, options: [{value, label}], moveHint? } — opcional;
//   si viene, se muestra el selector de "transferir a otro X". moveHint explica qué
//   se mueve junto (ej. "con todos sus líderes y afiliados")
// extra: nodo React opcional (ej. los reportes de cruce) que se muestra debajo del formulario
// askDeleteReason: al eliminar, pide el motivo (opcional) — solo afiliados: queda
//   en el rastro de eliminados (ver RemovalReasonPicker)
// zIndexClass: por defecto queda debajo de la ficha (así un nombre dentro del
// modal abre la ficha encima); desde la ficha se abre por encima de ella.
function EntityDetailModal({
  title,
  cedula,
  cedulaLabel = 'Cédula',
  initial,
  fields,
  parent,
  endpoint,
  onClose,
  onSaved,
  onDeleted,
  extra,
  askDeleteReason = false,
  zIndexClass = 'z-50',
}) {
  const [data, setData] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleteReason, setDeleteReason] = useState('')
  const [deleteNote, setDeleteNote] = useState('')
  const [addressProblem, setAddressProblem] = useState(null)

  // Lo que impide guardar: la dirección a medias, un celular mal escrito o una
  // ciudad que no es de la lista (estos dos, solo si se cambiaron — uno viejo
  // mal escrito no traba editar lo demás).
  const cellphoneKey = fields.find((f) => f.type === 'cellphone')?.key
  const phoneChanged = cellphoneKey && (data[cellphoneKey] ?? '') !== (initial[cellphoneKey] ?? '')
  const cityKey = fields.find((f) => f.type === 'city')?.key
  const cityChanged = cityKey && (data[cityKey] ?? '') !== (initial[cityKey] ?? '')
  const problem =
    addressProblem || (phoneChanged ? cellphoneProblem(data[cellphoneKey]) : null) || (cityChanged ? municipalityProblem(data[cityKey]) : null)

  function updateField(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSave() {
    setSaving(true)
    setError('')
    try {
      const payload = { ...data }
      for (const f of fields) {
        if ((f.type === 'cellphone' || f.type === 'tel') && payload[f.key]) payload[f.key] = cleanPhone(payload[f.key])
      }
      await api.patch(`${endpoint}/${cedula}`, payload)
      onSaved?.()
    } catch (err) {
      setError(err.response?.data?.message || 'Error al guardar los cambios')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    setError('')
    try {
      await api.delete(`${endpoint}/${cedula}`, askDeleteReason ? { data: removalBody(deleteReason, deleteNote) } : undefined)
      onDeleted?.()
    } catch (err) {
      setError(err.response?.data?.message || 'Error al eliminar')
      setConfirmingDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  function cancelDelete() {
    setConfirmingDelete(false)
    setDeleteReason('')
    setDeleteNote('')
  }

  return (
    <div
      data-modal="entity-edit"
      className={`fixed inset-0 bg-black/40 flex items-start justify-center ${zIndexClass} overflow-y-auto py-8 px-4`}
    >
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <div>
            <h3 className="font-bold text-gray-800">{title}</h3>
            <p className="text-xs text-gray-500">
              {cedulaLabel}: {cedula}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
            ×
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}

          <div className="grid grid-cols-2 gap-3">
            {fields.map((f) =>
              f.type === 'address' ? (
                <div key={f.key} className="col-span-2">
                  <AddressInput
                    label={f.label}
                    value={data[f.key]}
                    onChange={(text, p) => {
                      updateField(f.key, text)
                      setAddressProblem(p)
                    }}
                  />
                </div>
              ) : f.type === 'city' ? (
                <CityField
                  key={f.key}
                  label={f.label}
                  value={data[f.key]}
                  onChange={(v) => updateField(f.key, v)}
                  className=""
                  labelClassName="text-xs text-gray-500"
                  inputClassName="mt-1 w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              ) : (
                <label key={f.key} className="text-xs text-gray-500">
                  {f.label}
                  <input
                    type={f.type === 'cellphone' ? 'tel' : f.type || 'text'}
                    inputMode={f.type === 'cellphone' || f.type === 'tel' ? 'tel' : undefined}
                    value={data[f.key] ?? ''}
                    onChange={(e) => updateField(f.key, e.target.value)}
                    maxLength={f.maxLength}
                    className="mt-1 w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                  {f.type === 'cellphone' && phoneChanged && cellphoneProblem(data[f.key]) && (
                    <span className="block text-amber-700 mt-1">⚠ {cellphoneProblem(data[f.key])}</span>
                  )}
                </label>
              ),
            )}
          </div>

          {parent && (
            <label className="block text-xs text-gray-500">
              Transferir — {parent.label}
              <select
                value={data[parent.field] ?? parent.value ?? ''}
                onChange={(e) => updateField(parent.field, e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
              >
                {/* Sin esto, alguien sin grupo/coordinador asignado se veía como si
                    estuviera en la primera opción de la lista, sin estarlo. */}
                {!parent.value && (
                  <option value="" disabled>
                    — Sin {parent.label.toLowerCase()} asignado —
                  </option>
                )}
                {parent.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {data[parent.field] && data[parent.field] !== parent.value && (
                <span className="text-amber-600">Se moverá al guardar{parent.moveHint ? ` ${parent.moveHint}` : ''}</span>
              )}
            </label>
          )}

          {confirmingDelete && askDeleteReason && (
            <div data-testid="delete-confirm" className="rounded-md border border-red-200 bg-red-50/40 p-3 space-y-3">
              <p className="text-sm font-medium text-gray-800">¿Eliminar a este afiliado?</p>
              <RemovalReasonPicker
                reason={deleteReason}
                note={deleteNote}
                onReason={setDeleteReason}
                onNote={setDeleteNote}
                disabled={deleting}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="text-sm bg-red-600 text-white px-3 py-1.5 rounded hover:bg-red-700 disabled:opacity-50"
                >
                  {deleting ? 'Eliminando...' : 'Sí, eliminar'}
                </button>
                <button onClick={cancelDelete} disabled={deleting} className="text-sm text-gray-500 px-2 py-1.5">
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-gray-100">
            {!confirmingDelete ? (
              <button onClick={() => setConfirmingDelete(true)} className="text-sm text-red-600 hover:text-red-700">
                Eliminar
              </button>
            ) : askDeleteReason ? (
              <span />
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-600">¿Seguro?</span>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="text-sm bg-red-600 text-white px-3 py-1 rounded hover:bg-red-700 disabled:opacity-50"
                >
                  {deleting ? 'Eliminando...' : 'Sí, eliminar'}
                </button>
                <button onClick={() => setConfirmingDelete(false)} className="text-sm text-gray-500">
                  Cancelar
                </button>
              </div>
            )}

            <button
              onClick={handleSave}
              disabled={saving || !!problem}
              title={problem ?? undefined}
              className="bg-purple-600 text-white px-4 py-1.5 rounded-md text-sm font-medium hover:bg-purple-700 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </div>

        {extra && <div className="border-t border-gray-100 p-5">{extra}</div>}
      </div>
    </div>
  )
}

export default EntityDetailModal
