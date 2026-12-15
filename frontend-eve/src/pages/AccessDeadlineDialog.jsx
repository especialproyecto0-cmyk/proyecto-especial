import { useState } from 'react'
import { PLAZO_OPTIONS, bogotaDateInput, deadlineFor, deadlineProblem, untilPhrase } from '../utils/accessDeadline.js'

// Poner o ampliar el plazo de acceso (Credenciales › Plazo / Poner plazo):
// atajos o fecha y hora exactas, y en palabras hasta cuándo pueden entrar.
// many: son varias personas (cambia "puede" por "pueden").
// withVisor: hay un Visor entre ellos (su plazo también deja sin libreta a sus auxiliares).
// onSave(fecha) guarda; onRemove() quita el plazo (solo si alguno tiene).
function AccessDeadlineDialog({ name, many, hasPlazo, withVisor, busy, error, onCancel, onSave, onRemove }) {
  const [option, setOption] = useState('1w')
  const [customDate, setCustomDate] = useState(() => bogotaDateInput())
  const [customTime, setCustomTime] = useState('18:00')
  const now = new Date()
  const until = deadlineFor(option, now, { date: customDate, time: customTime })
  const problem = deadlineProblem(until, now)
  const field =
    'flex-1 min-w-0 h-11 border border-gray-300 rounded-lg px-3 text-[16px] bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={busy ? undefined : onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plazo-title"
        className="bg-white rounded-xl p-5 max-w-sm w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="plazo-title" className="font-semibold text-gray-800">
          Plazo de acceso
        </p>
        <p className="text-sm text-gray-500 mb-3">{name}</p>

        <div className="grid grid-cols-2 gap-2 mb-3" role="radiogroup" aria-label="Plazo">
          {PLAZO_OPTIONS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={option === id}
              onClick={() => setOption(id)}
              className={`h-11 rounded-lg text-sm ${
                option === id
                  ? 'border-2 border-purple-600 bg-purple-50 text-purple-700 font-semibold'
                  : 'border border-gray-300 text-gray-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {option === 'custom' && (
          <div className="flex gap-2 mb-3">
            <input
              type="date"
              value={customDate}
              min={bogotaDateInput()}
              onChange={(e) => setCustomDate(e.target.value)}
              aria-label="Fecha"
              className={field}
            />
            <input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} aria-label="Hora" className={field} />
          </div>
        )}

        {problem ? (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">{problem}</p>
        ) : (
          <p className="text-sm text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2 mb-4">
            {/* La frase termina en "a. m." / "p. m.": ese punto ya cierra la oración */}
            {many ? 'Pueden' : 'Puede'} entrar <b>{untilPhrase(until, now)}</b> Después la app{' '}
            {many ? 'los saca y ya no entran' : 'lo saca y ya no entra'}.
            {/* El auxiliar trabaja en la libreta de su Visor: sin el Visor, tampoco él (hallazgo n.º 105) */}
            {withVisor && (many ? ' Los auxiliares de los Visores tampoco podrán trabajar en su libreta.' : ' Si tiene auxiliares, ellos tampoco podrán trabajar en su libreta.')}
          </p>
        )}
        {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-11 px-4 rounded border border-gray-300 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSave(until)}
            disabled={busy || !!problem}
            className="flex-1 h-11 px-4 rounded bg-purple-600 text-white text-sm font-medium hover:bg-purple-700 disabled:opacity-50"
          >
            {busy ? 'Guardando…' : 'Guardar plazo'}
          </button>
        </div>
        {hasPlazo && (
          <p className="text-center mt-3">
            <button
              type="button"
              onClick={onRemove}
              disabled={busy}
              className="h-9 text-sm text-red-600 hover:underline disabled:opacity-50"
            >
              Quitar plazo
            </button>
            <span className="text-xs text-gray-400"> (acceso sin fecha límite)</span>
          </p>
        )}
      </div>
    </div>
  )
}

export default AccessDeadlineDialog
