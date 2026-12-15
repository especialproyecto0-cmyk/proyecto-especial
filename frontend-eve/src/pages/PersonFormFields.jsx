import { useState } from 'react'
import { cellphoneProblem, cleanPhone } from '../utils/addressFormat.js'
import { personProblem } from '../utils/personForm.js'
import { FIELD_INFO } from '../utils/requiredFields.js'
import AddressInput from './AddressInput.jsx'
import NeighborhoodField from './NeighborhoodField.jsx'
import CityField from './CityField.jsx'

// Campos comunes de persona (Coordinador, Líder, Afiliado): los usan Cargas ›
// Manual y la pantalla del Digitador, así los dos digitan con los mismos
// formatos — la dirección por partes, el barrio y la ciudad de su lista, el
// celular que se limpia solo.
// omit deja fuera campos que no aplican para ese tipo (ej. Afiliado no pide
// teléfono fijo, email, sexo ni fecha de nacimiento).
// cedula: { inputRef, onBlur, notice, readOnly } — para el Digitador, que
// revisa la cédula apenas la escribe y vuelve a ella después de guardar.
// cedula.hidden: la pantalla ya la muestra aparte (ej. el verificador, con «Copiar»)
// Los campos con la letra, el borde y el fondo de EVE (punto 79): los mismos en Cargas › Manual, el
// digitador, el verificador y el coordinador.
export const fieldLabel = 'text-[13px] font-medium text-ink-2 block'
export const fieldInput =
  'mt-1 w-full h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] font-normal text-ink focus:outline-none focus:ring-2 focus:ring-accent/40'

// required: los campos que el Admin pidió como obligatorios (punto 86, ver utils/requiredFields.js): llevan «*».
// missing: los obligatorios vacíos después de tocar «Guardar»: borde rojo y «Falta el barrio» debajo.
export function PersonFields({ data, onChange, omit = [], cedula = {}, required = [], missing = [] }) {
  const show = (key) => !omit.includes(key)
  const star = (key, label) => (required.includes(key) ? `${label} *` : label)
  return (
    <>
      {!cedula.hidden && (
        <Field
          label="Cédula *"
          value={data.cedula}
          onChange={(v) => onChange('cedula', v)}
          inputMode="numeric"
          inputRef={cedula.inputRef}
          onBlur={cedula.onBlur}
          readOnly={cedula.readOnly}
        />
      )}
      {cedula.notice}
      <Field label="Nombres *" value={data.firstName} onChange={(v) => onChange('firstName', v)} />
      <Field label="Apellidos *" value={data.lastName} onChange={(v) => onChange('lastName', v)} />
      <RequiredSlot field="address" missing={missing}>
        <AddressInput
          roomy
          label={star('address', 'Dirección')}
          value={data.address}
          onChange={(text, problem) => {
            onChange('address', text)
            onChange('addressProblem', problem)
          }}
        />
      </RequiredSlot>
      <RequiredSlot field="neighborhood" missing={missing}>
        <NeighborhoodField
          label={star('neighborhood', 'Barrio')}
          value={data.neighborhood}
          onChange={(v) => onChange('neighborhood', v)}
          labelClassName={`${fieldLabel} mb-1`}
          inputClassName={fieldInput}
        />
      </RequiredSlot>
      <RequiredSlot field="municipality" missing={missing}>
        <CityField
          label={star('municipality', 'Ciudad')}
          value={data.municipality}
          onChange={(v) => onChange('municipality', v)}
          labelClassName={`${fieldLabel} mb-1`}
          inputClassName={fieldInput}
        />
      </RequiredSlot>
      <RequiredSlot field="phone" missing={missing}>
        <CellphoneField label={star('phone', 'Teléfono celular')} value={data.phone} onChange={(v) => onChange('phone', v)} />
      </RequiredSlot>
      {show('phone2') && <Field label="Teléfono fijo" value={data.phone2} onChange={(v) => onChange('phone2', v)} inputMode="tel" />}
      {show('email') && <Field label="Email" value={data.email} onChange={(v) => onChange('email', v)} type="email" />}
      {show('sex') && <SexField value={data.sex} onChange={(v) => onChange('sex', v)} />}
      {show('birthDate') && (
        <Field label="Fecha de Nacimiento" value={data.birthDate} onChange={(v) => onChange('birthDate', v)} type="date" />
      )}
    </>
  )
}

// Un campo que el Admin puede volver obligatorio: data-field para llevar ahí el cursor y, si quedó
// vacío al guardar, el borde rojo y el aviso debajo
function RequiredSlot({ field, missing, children }) {
  const isMissing = missing.includes(field)
  return (
    <div data-field={field} className={isMissing ? '[&_input]:border-bad [&_input]:bg-surface [&_select]:border-bad' : undefined}>
      {children}
      {isMissing && <p className="text-[13px] font-medium text-bad -mt-2 mb-3">{FIELD_INFO[field].missing}</p>}
    </div>
  )
}

// Botones rápidos en vez de texto libre — mismo valor ('M'/'F') que ya se usa
// en el resto del sistema (ver Person.sex, formato del Excel de Censo).
function SexField({ value, onChange }) {
  return (
    <div className="mb-3">
      <p className={`${fieldLabel} mb-1`}>Sexo</p>
      <div className="flex gap-2" role="group" aria-label="Sexo">
        {['M', 'F'].map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(value === opt ? '' : opt)}
            aria-pressed={value === opt}
            className={`h-10 px-5 rounded-full border text-[15px] font-medium ${
              value === opt ? 'bg-accent text-white border-accent' : 'bg-surface text-ink border-hairline hover:border-accent/50'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Field({ label, value, onChange, type = 'text', inputMode, inputRef, onBlur, readOnly = false, maxLength }) {
  return (
    <div className="mb-3">
      <label className={`${fieldLabel} mb-1`}>
        {label}
        <input
          ref={inputRef}
          type={type}
          inputMode={inputMode}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          readOnly={readOnly}
          maxLength={maxLength}
          className={readOnly ? fieldInput.replace('bg-field', 'bg-hairline/60').replace('text-ink ', 'text-ink-2 ') : fieldInput}
        />
      </label>
    </div>
  )
}

export function PersonProblem({ data }) {
  const problem = personProblem(data)
  return problem ? <p className="text-[13px] text-warn mb-2">⚠ Antes de crear: {problem}</p> : null
}

// Celular: al salir del campo se limpia solo (espacios, guiones, +57) y avisa
// si no es un celular colombiano (10 números que empiezan por 3).
export function CellphoneField({ value, onChange, label = 'Teléfono celular' }) {
  const [touched, setTouched] = useState(false)
  const problem = touched ? cellphoneProblem(value) : null
  return (
    <div className="mb-3">
      <label className={`${fieldLabel} mb-1`}>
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
          className={fieldInput}
        />
      </label>
      {problem && <p className="text-[13px] text-warn mt-1">⚠ {problem}</p>}
    </div>
  )
}
