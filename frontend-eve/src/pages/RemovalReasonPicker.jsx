import { REMOVAL_NOTE_MAX, REMOVAL_REASON_OPTIONS } from '../utils/removalReasons.js'

// «¿Por qué se elimina? (opcional)»: un motivo de la lista y una nota corta.
// Queda en el rastro: si esa cédula vuelve a entrar, quien verifique lo ve.
export default function RemovalReasonPicker({ reason, note, onReason, onNote, disabled = false, many = false }) {
  return (
    <div data-testid="removal-reason" className="space-y-2">
      <p className="text-sm text-gray-700">
        ¿Por qué se {many ? 'eliminan' : 'elimina'}? <span className="text-gray-400">(opcional)</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {REMOVAL_REASON_OPTIONS.map((o) => {
          const on = reason === o.value
          return (
            <button
              key={o.value}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() => onReason(on ? '' : o.value)}
              className={`text-xs rounded-full border px-3 py-1.5 disabled:opacity-50 ${
                on ? 'bg-red-50 border-red-400 text-red-700 font-medium' : 'border-gray-300 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {o.label}
            </button>
          )
        })}
      </div>
      <input
        type="text"
        value={note}
        disabled={disabled}
        maxLength={REMOVAL_NOTE_MAX}
        onChange={(e) => onNote(e.target.value)}
        placeholder="Una nota corta (opcional)"
        aria-label="Nota sobre por qué se elimina"
        className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
      />
      <p className="text-xs text-gray-500">
        Si {many ? 'alguna de estas cédulas vuelve' : 'esta cédula vuelve'} a entrar como afiliado, quien verifique verá que se eliminó y
        por qué.
      </p>
    </div>
  )
}
