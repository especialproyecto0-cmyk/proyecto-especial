import { useState } from 'react'
import api from '../api/axios.js'
import { STAFF_ROLES, staffRole } from '../utils/staffRoles.js'

// Crear una cuenta de staff (Revisor, Pedagogo, Supervisor, Visor, Llamador)
// — un solo formulario con selector de rol. Sin cédula a propósito (son
// cuentas sintéticas, ver UsersService): si esa persona también es
// Coordinador o Líder, esta cuenta nueva no choca con la suya.
// onCreated(cuenta): la cuenta recién creada, con usuario y contraseña.
// role / onRoleChange: el rol elegido vive en Credenciales, que recarga su
// contenido después de crear — así no vuelve a "Revisor" entre una cuenta y otra.
function StaffAccountForm({ role, onRoleChange, onCreated }) {
  const [form, setForm] = useState({ firstName: '', lastName: '' })
  const [creating, setCreating] = useState(false)
  const selected = staffRole(role)

  async function handleSubmit(e) {
    e.preventDefault()
    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    if (!firstName || !lastName) return

    setCreating(true)
    try {
      const response = await api.post(selected.endpoint, { firstName, lastName })
      setForm({ firstName: '', lastName: '' })
      onCreated(response.data)
    } catch (err) {
      alert(err.response?.data?.message || `Error al crear el ${selected.label.toLowerCase()}`)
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
        <button
          type="submit"
          disabled={creating}
          className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {creating ? 'Creando...' : `Crear ${selected.label} y generar credenciales`}
        </button>
      </form>
    </div>
  )
}

export default StaffAccountForm
