import { useState } from 'react'
import { initials } from '../utils/accountName.js'
import ConfirmDialog from './ConfirmDialog.jsx'

// Piezas de "quién está adentro" y "salir", iguales en todas las pantallas:
// encabezado de Líder/Coordinador, menú lateral, Super Admin y la pantalla de
// ubicación. Antes "Cerrar sesión" era un texto gris chiquito que casi no se veía.

export function Avatar({ user, className = 'w-10 h-10 text-sm' }) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 rounded-full bg-purple-100 text-purple-700 font-semibold flex items-center justify-center ${className}`}
    >
      {initials(user)}
    </span>
  )
}

function LogoutIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-[18px] h-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 17l-5-5 5-5" />
      <path d="M5 12h11" />
    </svg>
  )
}

// Botón de salir con borde e ícono. Antes de salir pregunta: en campo, quien
// sale sin querer y no se sabe la contraseña se queda sin poder entrar.
// label: "Salir" donde hay poco espacio (arriba) o "Cerrar sesión" (menú lateral).
export function LogoutButton({ onLogout, label = 'Salir', className = '', message = 'Para volver a entrar vas a necesitar tu usuario y tu contraseña.' }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={`h-10 px-3.5 rounded-full border border-gray-300 bg-surface text-ink text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-field active:scale-[0.98] transition whitespace-nowrap ${className}`}
      >
        <LogoutIcon />
        {label}
      </button>
      {asking && (
        <ConfirmDialog
          title="¿Cerrar sesión?"
          message={message}
          confirmLabel="Cerrar sesión"
          onConfirm={onLogout}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}
