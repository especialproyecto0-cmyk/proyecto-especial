import { useState } from 'react'
import api from '../api/axios.js'
import { STAFF_ROLES, staffRole } from '../utils/staffRoles.js'
import { PLAZO_OPTIONS, bogotaDateInput, deadlineFor, deadlineProblem, untilPhrase } from '../utils/accessDeadline.js'
import { showError } from '../utils/notice.js'
import { ExistedBeforeSheet } from './RemovedAccounts.jsx'
import { findExisted } from '../api/removedAccounts.js'

// Crear una cuenta de staff (Revisor, Pedagogo, Supervisor, Visor, Llamador)
// — un solo formulario con selector de rol. Sin cédula a propósito (son
// cuentas sintéticas, ver UsersService): si esa persona también es
// Coordinador o Líder, esta cuenta nueva no choca con la suya.
// onCreated(cuenta): la cuenta recién creada, con usuario y contraseña.
// role / onRoleChange: el rol elegido vive en Credenciales, que recarga su
// contenido después de crear — así no vuelve a "Revisor" entre una cuenta y otra.
// Si ya existió alguien con ese nombre y rol (y se eliminó), pregunta antes si es
// la misma persona: recuperarla le devuelve su usuario y su historial (punto 49);
// onRecovered avisa que se recuperó una.
function StaffAccountForm({ role, onRoleChange, onCreated, onRecovered }) {
  const [form, setForm] = useState({ firstName: '', lastName: '' })
  const [creating, setCreating] = useState(false)
  // «Ya existió MARÍA GÓMEZ como Pedagogo de Líderes» (la cuenta eliminada que coincide)
  const [existed, setExisted] = useState(null)
  // "Acceso hasta" (opcional): '' = sin plazo; si no, un atajo de PLAZO_OPTIONS
  const [plazo, setPlazo] = useState('')
  const [customDate, setCustomDate] = useState(() => bogotaDateInput())
  const [customTime, setCustomTime] = useState('18:00')
  const selected = staffRole(role)
  const until = plazo ? deadlineFor(plazo, new Date(), { date: customDate, time: customTime }) : null
  const plazoProblem = plazo ? deadlineProblem(until) : ''

  async function handleSubmit(e) {
    e.preventDefault()
    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    if (!firstName || !lastName || plazoProblem) return
    setCreating(true)
    const [match] = await findExisted('users', { role, firstName, lastName })
    if (match) {
      setCreating(false)
      setExisted(match)
      return
    }
    await create(firstName, lastName)
  }

  async function create(firstName, lastName) {
    setCreating(true)
    try {
      const response = await api.post(selected.endpoint, { firstName, lastName })
      // El plazo va aparte, ya con la cuenta creada (misma regla que en la lista)
      if (until) {
        try {
          await api.post('/users/access-until', { cedulas: [response.data.personCedula], until: until.toISOString() })
        } catch (err) {
          showError('La cuenta se creó, pero no se pudo poner el plazo', err, 'Pónselo con «Plazo» en la lista.')
        }
      }
      setForm({ firstName: '', lastName: '' })
      setPlazo('')
      onCreated(response.data)
    } catch (err) {
      showError(`No se pudo crear el ${selected.label.toLowerCase()}`, err)
    } finally {
      setCreating(false)
    }
  }

  const inputClass = 'border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400'

  return (
    <div className="bg-white rounded-lg shadow p-4 mb-4">
      <p className="text-sm font-medium text-gray-700 mb-1">Crear una cuenta de staff</p>
      <p className="text-xs text-gray-400 mb-3">{selected.description}</p>
      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="staff-role" className="block text-xs text-gray-500 mb-1">
            Rol
          </label>
          <select id="staff-role" value={role} onChange={(e) => onRoleChange(e.target.value)} className={inputClass}>
            {STAFF_ROLES.map((r) => (
              <option key={r.role} value={r.role}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="staff-first" className="block text-xs text-gray-500 mb-1">
            Nombres
          </label>
          <input
            id="staff-first"
            type="text"
            value={form.firstName}
            onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
            className={inputClass}
            required
          />
        </div>
        <div>
          <label htmlFor="staff-last" className="block text-xs text-gray-500 mb-1">
            Apellidos
          </label>
          <input
            id="staff-last"
            type="text"
            value={form.lastName}
            onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
            className={inputClass}
            required
          />
        </div>
        <div>
          <label htmlFor="staff-plazo" className="block text-xs text-gray-500 mb-1">
            Acceso hasta
          </label>
          <select id="staff-plazo" value={plazo} onChange={(e) => setPlazo(e.target.value)} className={inputClass}>
            <option value="">Sin plazo</option>
            {PLAZO_OPTIONS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {plazo === 'custom' && (
          <div className="flex gap-2">
            <input
              type="date"
              value={customDate}
              min={bogotaDateInput()}
              onChange={(e) => setCustomDate(e.target.value)}
              aria-label="Fecha del plazo"
              className={inputClass}
            />
            <input
              type="time"
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
              aria-label="Hora del plazo"
              className={inputClass}
            />
          </div>
        )}
        <button
          type="submit"
          disabled={creating || !!plazoProblem}
          className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {creating ? 'Creando...' : `Crear ${selected.label} y generar credenciales`}
        </button>
      </form>
      {plazo && (
        <p className={`text-xs mt-2 ${plazoProblem ? 'text-red-600' : 'text-gray-500'}`}>
          {plazoProblem || `Podrá entrar ${untilPhrase(until)}`}
        </p>
      )}
      {existed && (
        <ExistedBeforeSheet
          base="users"
          match={existed}
          onClose={() => setExisted(null)}
          onCreateNew={() => {
            setExisted(null)
            create(form.firstName.trim(), form.lastName.trim())
          }}
          onRecovered={() => {
            setForm({ firstName: '', lastName: '' })
            setPlazo('')
            onRecovered?.()
          }}
        />
      )}
    </div>
  )
}

export default StaffAccountForm
