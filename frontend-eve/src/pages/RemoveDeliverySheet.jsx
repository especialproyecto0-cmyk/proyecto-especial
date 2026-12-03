import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { byText, registeredByText, whenText } from '../utils/activities.js'

const button = 'h-11 px-4 rounded-card-sm text-[14px] font-semibold disabled:opacity-50'
const secondary = `${button} border border-hairline bg-surface text-ink hover:bg-field`

// «¿Borrar esta entrega?» (Actividades, solo el Admin): una equivocada vuelve a «Faltan», la foto se
// borra y en el Historial queda quién y por qué. Sirve para las de líderes y, desde el punto 87, para
// las de coordinadores (row: { id, leaderName, deliveredByName, deliveredByRole, deliveredAt }).
export default function RemoveDeliverySheet({ a, row, onClose, onRemoved }) {
  const coordinators = a.target === 'coordinators'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function remove() {
    if (reason.trim().length < 3) return setError('Escribe por qué la borras.')
    setBusy(true)
    setError('')
    try {
      await api.delete(`/activities/deliveries/${row.id}`, { data: { reason } })
      onRemoved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo borrar. Intenta de nuevo.')
      setBusy(false)
    }
  }
  return (
    <Sheet title={coordinators ? '¿Borrar este registro?' : '¿Borrar esta entrega?'} onClose={busy ? () => {} : onClose}>
      <div className="space-y-3">
        <div className="rounded-card-sm bg-field px-3 py-2.5">
          <p className="text-[15px] font-semibold text-ink">{titleCaseName(row.leaderName ?? '') || 'Sin nombre'}</p>
          <p className="text-[13px] text-ink-2">
            «{a.name}» ·{' '}
            {coordinators
              ? `la registró ${registeredByText(row.deliveredByName, row.deliveredByRole)}`
              : `la entregó ${byText(row.deliveredByName, row.deliveredByRole)}`}{' '}
            {whenText(row.deliveredAt)}
          </p>
        </div>
        <p className="text-[14px] text-ink">
          {coordinators
            ? 'El coordinador vuelve a quedar en «Faltan» y se le puede registrar otra vez. La foto se borra.'
            : 'El líder vuelve a quedar en «Faltan» y se le puede entregar otra vez. La foto se borra.'}{' '}
          En el Historial queda quién la borró y por qué.
        </p>
        <label className="block text-[14px] font-semibold text-ink">
          ¿Por qué la borras? *
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value.slice(0, 200))}
            rows={3}
            placeholder={coordinators ? 'Ej. La foto no es la del coordinador' : 'Ej. Marcaron a otro líder'}
            className="mt-1.5 w-full rounded-card-sm border border-hairline bg-surface px-3 py-2 text-[15px] font-normal"
          />
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={secondary}>
            Cancelar
          </button>
          <button type="button" onClick={remove} disabled={busy} className={`${button} bg-bad text-white`}>
            {busy ? 'Borrando…' : coordinators ? 'Borrar registro' : 'Borrar entrega'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
