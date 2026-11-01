import { useState } from 'react'
import { RETURN_OPTIONS } from '../utils/coordinatorDigit.js'

// «Devolver para corregir» (ver backend coordinator-digit.service.ts › returnDrafts):
// qué dato está mal, y una nota si hace falta. Sirve para uno (en la tarjeta)
// o para varios (desde la tabla). El coordinador lo corrige sin volver a
// digitar todo; vuelve marcado «Corregido».
// Al verificar una campaña entera (CampaignVerify): options, intro y to
// cambian qué se puede marcar y a quién le llega.
function ReturnForm({ count = 1, busy, error, onCancel, onSubmit, options = RETURN_OPTIONS, intro, to = 'el coordinador', title = '¿Qué dato está mal?' }) {
  const [fields, setFields] = useState([])
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState('')
  const toggle = (id) => setFields((list) => (list.includes(id) ? list.filter((f) => f !== id) : [...list, id]))

  function submit() {
    if (fields.length === 0) return setProblem('Marca qué dato está mal')
    if (fields.includes('other') && !note.trim()) return setProblem('Escribe qué otro dato está mal')
    setProblem('')
    onSubmit({ fields, note: note.trim() || undefined })
  }

  return (
    <div className="rounded-card-sm border border-amber-300 bg-amber-50/60 p-3">
      <p className="text-[14px] font-semibold text-ink">{title}</p>
      <p className="text-[12.5px] text-ink-2 mt-0.5">
        {intro ?? (
          <>
            {count === 1 ? 'Vuelve' : `Vuelven los ${count.toLocaleString('es-CO')}`} al coordinador con lo que marques, para que lo corrija sin
            volver a digitar todo. Cuando lo corrija, te llega otra vez marcado «Corregido».
          </>
        )}
      </p>
      <div className="mt-2 space-y-1" role="group" aria-label={title}>
        {options.map(([id, label, help]) => (
          <label key={id} className="flex items-start gap-3 py-1.5 text-[15px] text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={fields.includes(id)}
              onChange={() => {
                toggle(id)
                setProblem('')
              }}
              className="w-5 h-5 mt-0.5 accent-amber-600 shrink-0"
            />
            <span>
              {label} <span className="text-[13px] text-ink-2">· {help}</span>
            </span>
          </label>
        ))}
      </div>
      <input
        value={note}
        onChange={(e) => {
          setNote(e.target.value)
          setProblem('')
        }}
        maxLength={200}
        placeholder={fields.includes('other') ? 'Escribe qué otro dato está mal' : `Nota para ${to} (opcional)`}
        aria-label={`Nota para ${to}`}
        className="mt-2 h-11 w-full rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
      />
      {(problem || error) && <p className="text-[13px] text-bad mt-2">{problem || error}</p>}
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={onCancel} className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink">
          Cancelar
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="flex-1 h-11 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Devolviendo…' : count === 1 ? '↩ Devolver' : `↩ Devolver ${count.toLocaleString('es-CO')}`}
        </button>
      </div>
    </div>
  )
}

export default ReturnForm
