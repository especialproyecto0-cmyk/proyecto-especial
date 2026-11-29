import { useState } from 'react'
import { VIA_OPTIONS, OTHER, partsFromText, parseAddress, addressText, addressProblem } from '../utils/addressFormat.js'

// Dirección por partes — la misma en Cargas → Manual, Editar desde la ficha
// y la corrección del Pedagogo, para que todas queden igual:
//   [Calle ▾] [45B] # [23] - [10]   + complemento   → "CALLE 45B #23-10, APTO 301"
// La placa (después del -) es opcional: una esquina queda "CALLE 68 #72" (punto 70).
// "Otra" deja escribir libre lo que no es calle/carrera (manzana, vereda…).
//
// value: el texto guardado; onChange(texto, problema): el texto ('' si está
// vacía o incompleta) y qué le falta (null si está bien o vacía).
// roomy: campos del mismo alto que los demás de Cargas → Manual y del formulario de digitar (más altos), con
// la letra, el borde y el fondo de EVE (punto 79).
function AddressInput({ value, onChange, label = 'Dirección', roomy = false }) {
  const [parts, setParts] = useState(() => partsFromText(value))
  // El último texto que este campo conoce: si llega otro desde afuera (ej.
  // el formulario se limpió después de guardar), se vuelve a armar.
  const [known, setKnown] = useState(value ?? '')
  if ((value ?? '') !== known) {
    setKnown(value ?? '')
    setParts(partsFromText(value))
  }

  function update(patch) {
    const next = { ...parts, ...patch }
    const text = addressText(next)
    setParts(next)
    setKnown(text)
    onChange(text, addressProblem(next))
  }

  function changeVia(via) {
    if (via === OTHER) {
      update({ mode: 'other', other: parts.mode === 'other' ? parts.other : addressText(parts) })
    } else if (parts.mode === 'other') {
      const parsed = parseAddress(parts.other)
      update(parsed ? { ...parsed, mode: 'via', via } : { mode: 'via', via })
    } else {
      update({ via })
    }
  }

  const problem = addressProblem(parts)
  const text = addressText(parts)
  const input = roomy
    ? 'h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40'
    : 'border border-gray-300 rounded px-2 py-1.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400'
  const named = parts.via === 'AVENIDA' || parts.via === 'AUTOPISTA'

  return (
    <div className="mb-3">
      <span className={roomy ? 'text-[13px] font-medium text-ink-2 block mb-1' : 'text-xs text-gray-500 block mb-1'}>{label}</span>
      {/* En el celular: el tipo de vía arriba y "45B # 23 - 10" juntos abajo. Los
          números se encogen (w-0 + flex) para caber aunque el formulario sea angosto. */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
        <select
          value={parts.mode === 'other' ? OTHER : parts.via}
          onChange={(e) => changeVia(e.target.value)}
          className={`${input} ${roomy ? '' : 'bg-white'} w-full sm:w-36 shrink-0`}
          aria-label="Tipo de vía"
        >
          {VIA_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
          <option value={OTHER}>Otra (manzana, vereda…)</option>
        </select>
        {parts.mode === 'via' && (
          <div className="flex items-center gap-1.5 min-w-0 sm:flex-1">
            <input
              value={parts.n1}
              onChange={(e) => update({ n1: e.target.value.toUpperCase() })}
              placeholder={named ? 'Nombre o N°' : '45B'}
              aria-label="N° de la vía"
              className={`${input} w-0 min-w-0 ${named ? 'flex-[2]' : 'flex-[1.3]'}`}
            />
            <span className="text-ink-2 text-sm">#</span>
            <input
              value={parts.n2}
              onChange={(e) => update({ n2: e.target.value.toUpperCase() })}
              placeholder="23"
              aria-label="Número después del #"
              className={`${input} w-0 min-w-0 flex-1`}
            />
            <span className="text-ink-2 text-sm">-</span>
            <input
              value={parts.n3}
              onChange={(e) => update({ n3: e.target.value.toUpperCase() })}
              placeholder="10"
              aria-label="Número de la placa"
              className={`${input} w-0 min-w-0 flex-1`}
            />
          </div>
        )}
      </div>
      {parts.mode === 'via' ? (
        <input
          value={parts.complement}
          onChange={(e) => update({ complement: e.target.value.toUpperCase() })}
          placeholder="Complemento (opcional): Apto 301, Torre 2, Casa 5…"
          aria-label="Complemento de la dirección"
          className={`${input} w-full mt-1.5`}
        />
      ) : (
        <>
          <input
            value={parts.other}
            onChange={(e) => update({ other: e.target.value.toUpperCase() })}
            placeholder="Ej. MANZANA 4 LOTE 12 · VEREDA LA PAZ, FINCA EL ROSAL"
            aria-label="Dirección (texto libre)"
            className={`${input} w-full mt-1.5`}
          />
          <p className="text-xs text-ink-2 mt-1">Solo si no tiene calle, carrera, diagonal…</p>
        </>
      )}
      {problem ? (
        <p className="text-[13px] text-warn mt-1">⚠ {problem}</p>
      ) : (
        text && (
          <p className="text-[13px] text-ink-2 mt-1">
            Queda así: <span className="font-medium text-ink">{text}</span>
          </p>
        )
      )}
    </div>
  )
}

export default AddressInput
