import { useState } from 'react'
import { CAMPAIGN_REJECT_OPTIONS } from '../utils/campaignVerify.js'

// «No entra» para una o varias personas (la tabla de verificar otra campaña y «Ver los N»): el motivo y, si es «Otro», cuál.
// options: los motivos (al verificar lo de los coordinadores, los de siempre, sin el de la foto falsa).

function RejectForm({ count = 1, busy, onCancel, onSubmit, options = CAMPAIGN_REJECT_OPTIONS }) {
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState('')
  function submit() {
    if (!reason) return setProblem('Escoge el motivo')
    if (reason === 'other' && !note.trim()) return setProblem('Escribe el motivo')
    setProblem('')
    onSubmit({ reason, note: note.trim() || undefined })
  }
  return (
    <div className="rounded-card-sm border border-bad/30 bg-bad/5 p-3">
      <p className="text-[14px] font-semibold text-ink">
        ¿Por qué no {count === 1 ? 'entra' : `entran los ${count.toLocaleString('es-CO')}`}?
      </p>
      <div className="mt-2 grid gap-1 sm:grid-cols-2" role="radiogroup" aria-label="Motivo">
        {options.map(([id, label]) => (
          <label key={id} className="flex items-start gap-3 py-1.5 text-[15px] text-ink cursor-pointer">
            <input
              type="radio"
              name="reject-reason"
              checked={reason === id}
              onChange={() => {
                setReason(id)
                setProblem('')
              }}
              className="w-5 h-5 mt-0.5 accent-[var(--apple-accent)]"
            />
            {label}
          </label>
        ))}
      </div>
      {reason === 'other' && (
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder="Escribe el motivo"
          aria-label="Motivo"
          className="mt-2 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
        />
      )}
      {problem && (
        <p role="alert" className="mt-2 text-[14px] text-bad">
          {problem}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 px-4 rounded-full border border-hairline bg-surface text-[15px] text-ink"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="min-h-11 px-5 rounded-full bg-bad text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Guardando…' : count === 1 ? '✗ No entra' : `✗ No entran (${count.toLocaleString('es-CO')})`}
        </button>
      </div>
    </div>
  )
}

export default RejectForm
