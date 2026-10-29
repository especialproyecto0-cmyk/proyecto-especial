import { useState } from 'react'
import CityField from './CityField.jsx'
import { cityDecision, undecidedCities } from '../utils/municipalities.js'

// En la revisión antes de subir un Excel (Cargas del Admin y el Excel del
// digitador): las ciudades que no son de la lista, agrupadas (una decisión por
// ciudad aunque sean mil filas), para escoger cuál es cada una o dejarla sin
// ciudad. La más parecida ya viene escogida. Así ninguna ciudad mala entra a
// la base: solo el Super Admin agrega ciudades a la lista.
// check: excelMunicipalities(…); choices / onChange: ver cityDecision.
const STEP = 20
const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const rowsText = (count) => `${n(count)} ${count === 1 ? 'fila' : 'filas'}`

export default function ExcelCityChoices({ check, choices, onChange }) {
  const [shown, setShown] = useState(STEP)
  const { listed, unknown, unknownRows } = check
  if (listed + unknownRows === 0) return null
  if (unknownRows === 0) {
    return (
      <p className="text-xs text-green-700 mb-2">✓ Ciudades: {listed === 1 ? 'la de la fila es' : `las ${n(listed)} son`} de la lista.</p>
    )
  }
  const pending = undecidedCities(unknown, choices)
  const set = (key, value) => onChange({ ...choices, [key]: value })
  return (
    <section
      aria-label="Ciudades que no están en la lista"
      className="bg-amber-50 border border-amber-200 rounded p-3 mb-2 text-xs text-amber-900"
    >
      <p>
        <b>Ciudades que no están en la lista:</b> {rowsText(unknownRows)}
        {unknown.length > 1 ? ` (${n(unknown.length)} ciudades)` : ''}. Escoge cuál es cada una o déjala sin ciudad
        {listed ? ` (las otras ${rowsText(listed)} sí son de la lista)` : ''}. Solo el Super Admin agrega ciudades a la lista.
      </p>
      <ul className="mt-2 divide-y divide-amber-200">
        {unknown.slice(0, shown).map((item) => {
          const decision = cityDecision(item, choices)
          const text = item.key in choices ? choices[item.key] : (item.suggestion ?? '')
          return (
            <li key={item.key} className="py-2">
              <p className="text-[13px] text-gray-900">
                <b className="break-words">{item.name}</b> <span className="text-gray-600">· {rowsText(item.count)}</span>
              </p>
              {decision === null ? (
                <p className="mt-1 text-[13px] text-gray-700">
                  {item.count === 1 ? 'Queda' : 'Quedan'} sin ciudad.{' '}
                  <button
                    type="button"
                    onClick={() => set(item.key, item.suggestion ?? '')}
                    className="font-medium text-purple-700 underline"
                  >
                    Escoger una
                  </button>
                </p>
              ) : (
                <div className="mt-1 flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[12rem]">
                    <CityField
                      value={text}
                      onChange={(value) => set(item.key, value)}
                      label={decision ? (item.count === 1 ? 'Queda con' : 'Quedan con') : 'Escoge la ciudad'}
                      labelClassName="text-xs text-gray-600 block"
                      className=""
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => set(item.key, null)}
                    className="h-9 px-3 rounded-full border border-gray-300 bg-white text-[13px] font-medium text-gray-700 hover:bg-gray-50"
                  >
                    Dejar sin ciudad
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {unknown.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + STEP)} className="mt-1 text-[13px] font-medium text-purple-700 underline">
          Ver más ({n(unknown.length - shown)})
        </button>
      )}
      {pending > 0 && (
        <p role="status" className="mt-2 text-[13px] font-semibold">
          Falta decidir {pending === 1 ? '1 ciudad' : `${n(pending)} ciudades`} para poder subir.
        </p>
      )}
    </section>
  )
}
