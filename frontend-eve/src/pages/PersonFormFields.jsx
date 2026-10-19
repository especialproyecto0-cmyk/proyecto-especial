import { useState } from 'react'
import { allColombianCities } from '../utils/colombiaCities.js'
import { cellphoneProblem, cleanPhone } from '../utils/addressFormat.js'
import { personProblem } from '../utils/personForm.js'
import AddressInput from './AddressInput.jsx'
import NeighborhoodField from './NeighborhoodField.jsx'

// Campos comunes de persona (Coordinador, Líder, Afiliado): los usan Cargas ›
// Manual y la pantalla del Digitador, así los dos digitan con los mismos
// formatos — la dirección por partes, el barrio y la ciudad de su lista, el
// celular que se limpia solo.
// omit deja fuera campos que no aplican para ese tipo (ej. Afiliado no pide
// teléfono fijo, email, sexo ni fecha de nacimiento).
// cedula: { inputRef, onBlur, notice, readOnly } — para el Digitador, que
// revisa la cédula apenas la escribe y vuelve a ella después de guardar.
export function PersonFields({ data, onChange, omit = [], cedula = {} }) {
  const show = (key) => !omit.includes(key)
  return (
    <>
      <Field
        label="Cédula *"
        value={data.cedula}
        onChange={(v) => onChange('cedula', v)}
        inputMode="numeric"
        inputRef={cedula.inputRef}
        onBlur={cedula.onBlur}
        readOnly={cedula.readOnly}
      />
      {cedula.notice}
      <Field label="Nombres *" value={data.firstName} onChange={(v) => onChange('firstName', v)} />
      <Field label="Apellidos *" value={data.lastName} onChange={(v) => onChange('lastName', v)} />
      <AddressInput
        roomy
        value={data.address}
        onChange={(text, problem) => {
          onChange('address', text)
          onChange('addressProblem', problem)
        }}
      />
      <NeighborhoodField value={data.neighborhood} onChange={(v) => onChange('neighborhood', v)} />
      <CiudadField value={data.municipality} onChange={(v) => onChange('municipality', v)} />
      <CellphoneField value={data.phone} onChange={(v) => onChange('phone', v)} />
      {show('phone2') && <Field label="Teléfono fijo" value={data.phone2} onChange={(v) => onChange('phone2', v)} inputMode="tel" />}
      {show('email') && <Field label="Email" value={data.email} onChange={(v) => onChange('email', v)} type="email" />}
      {show('sex') && <SexField value={data.sex} onChange={(v) => onChange('sex', v)} />}
      {show('birthDate') && (
        <Field label="Fecha de Nacimiento" value={data.birthDate} onChange={(v) => onChange('birthDate', v)} type="date" />
      )}
    </>
  )
}

// Botones rápidos en vez de texto libre — mismo valor ('M'/'F') que ya se usa
// en el resto del sistema (ver Person.sex, formato del Excel de Censo).
function SexField({ value, onChange }) {
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">Sexo</label>
      <div className="flex gap-2">
        {['M', 'F'].map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(value === opt ? '' : opt)}
            className={`text-sm px-4 py-1.5 rounded-full border ${
              value === opt
                ? 'bg-purple-600 text-white border-purple-600'
                : 'bg-white text-gray-600 border-gray-300 hover:border-purple-400'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  )
}

// Campo con buscador (datalist) de las 1000+ ciudades de Colombia — evita
// errores de tipeo que romperían las estadísticas por ciudad más adelante
function CiudadField({ value, onChange }) {
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">
        Ciudad
        <input
          type="text"
          list="municipios-colombia"
          value={value || ''}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          placeholder="Escribe para buscar..."
          className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </label>
      <datalist id="municipios-colombia">
        {allColombianCities.map((city) => (
          <option key={city} value={city} />
        ))}
      </datalist>
    </div>
  )
}

export function Field({ label, value, onChange, type = 'text', inputMode, inputRef, onBlur, readOnly = false }) {
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">
        {label}
        <input
          ref={inputRef}
          type={type}
          inputMode={inputMode}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          readOnly={readOnly}
          className={`mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400 ${readOnly ? 'bg-gray-100' : ''}`}
        />
      </label>
    </div>
  )
}

export function PersonProblem({ data }) {
  const problem = personProblem(data)
  return problem ? <p className="text-xs text-amber-700 mb-2">⚠ Antes de crear: {problem}</p> : null
}

// Celular: al salir del campo se limpia solo (espacios, guiones, +57) y avisa
// si no es un celular colombiano (10 números que empiezan por 3).
export function CellphoneField({ value, onChange, label = 'Teléfono celular' }) {
  const [touched, setTouched] = useState(false)
  const problem = touched ? cellphoneProblem(value) : null
  return (
    <div className="mb-3">
      <label className="text-xs text-gray-500 block mb-1">
        {label}
        <input
          type="tel"
          inputMode="tel"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            setTouched(true)
            const cleaned = cleanPhone(value)
            if (cleaned !== (value || '')) onChange(cleaned)
          }}
          placeholder="Ej. 3001234567"
          className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </label>
      {problem && <p className="text-xs text-amber-700 mt-1">⚠ {problem}</p>}
    </div>
  )
}
