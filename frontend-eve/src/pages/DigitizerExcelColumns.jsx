import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { COLUMN_GROUPS, COLUMN_HINTS, DEFAULT_COLUMNS, UPLOAD_COLUMNS, insertColumn } from '../utils/digitizerSheets.js'

// Cargas › Digitadores › Planillas › «Columnas del Excel»: el Admin arma el
// Excel de las planillas. Arriba las que salen, en su orden (↑ ↓); abajo las
// que puede agregar, que caen al lado de la que les corresponde. Por defecto,
// cada cédula con su nombre al lado y lo que se digita de un afiliado, con los
// nombres de la carga masiva. Se guarda para la campaña: así lo bajan también
// sus digitadores y todos los archivos salen iguales.

// Sin estas, el archivo ya no se puede subir tal cual por carga masiva
const NEEDED_TO_UPLOAD = ['CEDULA', 'NOMBRES', 'APELLIDOS', 'LIDER']

const same = (a, b) => a.length === b.length && a.every((c, i) => c === b[i])

function ColumnName({ column }) {
  return (
    <span className="flex-1 min-w-0 text-[14px] text-ink break-words">
      {column}
      {COLUMN_HINTS[column] && <span className="text-[12px] text-ink-2"> ({COLUMN_HINTS[column]})</span>}
    </span>
  )
}

function DigitizerExcelColumns({ columns, onClose, onSaved }) {
  const [chosen, setChosen] = useState(columns)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const move = (i, delta) =>
    setChosen((list) => {
      const next = [...list]
      ;[next[i], next[i + delta]] = [next[i + delta], next[i]]
      return next
    })
  const remove = (column) => setChosen((list) => (list.length > 1 ? list.filter((c) => c !== column) : list))
  const add = (column) => setChosen((list) => insertColumn(list, column))

  const missing = NEEDED_TO_UPLOAD.filter((c) => !chosen.includes(c))
  const isDefault = same(chosen, DEFAULT_COLUMNS)
  const extra = chosen.filter((c) => !UPLOAD_COLUMNS.includes(c)).length

  async function save() {
    setSaving(true)
    setError('')
    try {
      const { data } = await api.patch('/digitizers/excel-columns', { columns: isDefault ? null : chosen })
      onSaved(data)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar')
      setSaving(false)
    }
  }

  const arrow = 'w-9 h-9 rounded-full text-ink-2 hover:bg-field disabled:opacity-25'
  return (
    <Sheet title="Columnas del Excel" subtitle="Para las planillas: las bajan así tus digitadores y tú." onClose={onClose} wide>
      <div className="flex items-baseline gap-2 mt-1">
        <p className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Salen, en este orden · {chosen.length}</p>
        {!isDefault && (
          <button type="button" onClick={() => setChosen(DEFAULT_COLUMNS)} className="text-[13px] font-medium text-accent">
            Restablecer
          </button>
        )}
      </div>
      <ol className="mt-1 rounded-card-sm border border-hairline divide-y divide-hairline">
        {chosen.map((c, i) => (
          <li key={c} className="flex items-center gap-2 pl-3 pr-1 min-h-11">
            <input
              type="checkbox"
              checked
              onChange={() => remove(c)}
              disabled={chosen.length === 1}
              aria-label={`Quitar ${c}`}
              className="w-4 h-4 shrink-0 accent-purple-600"
            />
            <ColumnName column={c} />
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${c}`} className={arrow}>
              ↑
            </button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === chosen.length - 1} aria-label={`Bajar ${c}`} className={arrow}>
              ↓
            </button>
          </li>
        ))}
      </ol>

      {COLUMN_GROUPS.map((g) => {
        const available = g.columns.filter((c) => !chosen.includes(c))
        if (available.length === 0) return null
        return (
          <div key={g.title} className="mt-4">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">Agregar · {g.title}</p>
            <ul className="mt-1 rounded-card-sm border border-hairline divide-y divide-hairline">
              {available.map((c) => (
                <li key={c}>
                  <label className="flex items-center gap-2 px-3 min-h-11 cursor-pointer hover:bg-field">
                    <input type="checkbox" checked={false} onChange={() => add(c)} className="w-4 h-4 shrink-0 accent-purple-600" />
                    <ColumnName column={c} />
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )
      })}

      {missing.length > 0 && (
        <p className="mt-4 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          Sin {missing.join(', ')} el archivo ya no se puede subir tal cual por carga masiva.
        </p>
      )}
      <p className="mt-4 text-[13px] text-ink-2">
        {isDefault
          ? 'Las de siempre: cada cédula con su nombre al lado y lo que se digita de un afiliado. Se pega en tu Excel maestro o se sube directo.'
          : `${chosen.length} columnas${extra ? `, ${extra} de más (la carga masiva las ignora)` : ''}.`}
      </p>
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving || same(chosen, columns)}
          className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-40"
        >
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </Sheet>
  )
}

export default DigitizerExcelColumns
