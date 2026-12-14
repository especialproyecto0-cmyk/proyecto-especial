import { useState } from 'react'
import { Avatar, LogoutButton } from './AccountControls.jsx'
import { personName } from '../utils/accountName.js'
import { canSwitchRole } from '../utils/roleSwitch.js'
import { useWords } from '../utils/words.js'

// Con las palabras neutras (punto 94), «Gestor» y «Promotor»
const roleLabels = (w) => ({ coordinator: w.coordinator.One, leader: w.leader.One })
const ROLE_ICONS = { coordinator: '👥', leader: '🙋' }

// Encabezado de Líder y Coordinador (no tienen menú lateral): arriba quién
// está adentro y "Salir"; debajo, el título de la pantalla.
// Si la persona tiene doble rol (ej. Adriana es Coordinadora Y Líder con la misma
// cuenta), user.otherRole trae el otro y aparece "Ver como: Coordinador | Líder"
// con los dos a la vista — sin eso, simplemente no se muestra.
function Header({ title, user, onLogout, onSwitchRole }) {
  const canSwitch = canSwitchRole(user, onSwitchRole)
  const labels = roleLabels(useWords())

  return (
    <div className="mb-5">
      <div className="flex items-center gap-3">
        <Avatar user={user} />
        <div className="flex-1 min-w-0 leading-tight">
          <p className="text-[15px] font-semibold text-ink break-words">{personName(user)}</p>
          <p className="text-[13px] text-ink-2 mt-0.5">{labels[user.role]}</p>
        </div>
        <LogoutButton onLogout={onLogout} />
      </div>
      {canSwitch && <RoleSwitch current={user.role} onSwitchRole={onSwitchRole} />}
      <h1 className="font-display text-[28px] leading-tight font-bold tracking-title text-ink mt-4">{title}</h1>
    </div>
  )
}

// Los dos roles siempre a la vista; el de fondo blanco es donde está. Un toque
// cambia de vista sin cerrar sesión (ver handleSwitchRole en App.jsx). También
// lo usan «Digitar» y «Lo que no entró» del Coordinador (CoordinatorHome.jsx).
export function RoleSwitch({ current, onSwitchRole }) {
  const [switching, setSwitching] = useState(null)
  const [error, setError] = useState('')
  const labels = roleLabels(useWords())

  async function choose(role) {
    if (role === current || switching) return
    setSwitching(role)
    setError('')
    try {
      await onSwitchRole(role)
    } catch {
      setError('No se pudo cambiar de vista. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setSwitching(null)
    }
  }

  return (
    <div className="mt-4">
      <p id="ver-como" className="text-xs text-ink-2 mb-1.5">
        Ver como
      </p>
      <div role="group" aria-labelledby="ver-como" className="flex bg-gray-200/80 rounded-xl p-[3px]">
        {['coordinator', 'leader'].map((role) => {
          const active = role === current
          return (
            <button
              key={role}
              type="button"
              aria-pressed={active}
              disabled={Boolean(switching)}
              onClick={() => choose(role)}
              className={`flex-1 h-10 rounded-[10px] text-[15px] inline-flex items-center justify-center gap-1.5 transition ${
                active ? 'bg-surface shadow-sm text-purple-700 font-semibold' : 'text-ink hover:text-purple-700'
              } ${switching && !active ? 'opacity-60' : ''}`}
            >
              <span aria-hidden="true">{ROLE_ICONS[role]}</span>
              {switching === role ? 'Cambiando…' : labels[role]}
            </button>
          )
        })}
      </div>
      {error && (
        <p className="text-[13px] text-bad mt-1.5" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default Header
