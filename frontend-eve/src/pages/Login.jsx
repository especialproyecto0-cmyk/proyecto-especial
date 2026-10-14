import { useState } from 'react'
import api, { LOGOUT_REASON_KEY } from '../api/axios.js'

// Si la app acaba de sacar a esta persona (suspendida, contraseña cambiada,
// sesión vencida — ver api/axios.js), se le dice por qué. Se muestra una vez.
function takeLogoutReason() {
  try {
    const reason = sessionStorage.getItem(LOGOUT_REASON_KEY)
    sessionStorage.removeItem(LOGOUT_REASON_KEY)
    return reason ?? ''
  } catch {
    return ''
  }
}

function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState(takeLogoutReason)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault() // evita que el formulario recargue la página (comportamiento normal de HTML)
    setError('')
    setLoading(true)

    try {
      const response = await api.post('/auth/login', { username, password })
      const { access_token, user } = response.data

      // Guardamos el token y los datos del usuario para usarlos en el resto de la app
      localStorage.setItem('token', access_token)
      localStorage.setItem('user', JSON.stringify(user))

      onLoginSuccess(user) // avisamos al componente padre (App) que el login fue exitoso
    } catch (err) {
      // 403 lo mandan el interruptor de cuenta suspendida (ver main.ts) y una
      // cuenta suspendida en Credenciales ("Tu cuenta está suspendida.") —
      // credenciales inválidas siempre dan 401. Se distingue para no dejar a
      // la persona pensando que escribió mal la contraseña.
      if (err.response?.status === 403 && err.response?.data?.message) {
        setError(err.response.data.message)
      } else {
        setError('Usuario o contraseña incorrectos')
      }
    } finally {
      setLoading(false)
    }
  }

  // Estilo Apple: el título manda (grande, apretado), un subtítulo corto,
  // campos y botón de 48px (cómodos para el dedo) y nada que sobre.
  const field =
    'w-full h-12 rounded-card-sm bg-field px-4 text-[17px] text-ink placeholder:text-ink-2/70 focus:outline-none focus:ring-2 focus:ring-accent/40 transition'

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-canvas px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="font-display text-6xl font-bold tracking-title-tight text-ink">EVE</h1>
        </div>

        <form onSubmit={handleSubmit} className="bg-surface rounded-card shadow-card p-6 sm:p-8">
          <label htmlFor="login-user" className="block text-sm font-medium text-ink-2 mb-1.5">
            Usuario
          </label>
          <input
            id="login-user"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={`${field} mb-4`}
            required
          />

          <label htmlFor="login-pass" className="block text-sm font-medium text-ink-2 mb-1.5">
            Contraseña
          </label>
          {/* El ojo deja ver lo que se escribió (en el celular es fácil equivocarse).
              El de Edge se esconde para que no salgan dos. */}
          <div className="relative mb-5">
            <input
              id="login-pass"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${field} pr-14 [&::-ms-reveal]:hidden`}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              // Sin quitarle el foco al campo: en el celular el teclado no se cierra
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Mostrar contraseña"
              aria-pressed={showPassword}
              title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-controls="login-pass"
              className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-full text-ink-2 hover:text-ink"
            >
              <EyeIcon open={!showPassword} />
            </button>
          </div>

          {error && (
            <p role="alert" className="text-sm text-bad mb-4">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 rounded-full bg-accent text-white text-[17px] font-medium hover:bg-accent-hover active:scale-[0.99] transition disabled:opacity-50"
          >
            {loading ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      </div>
    </div>
  )
}

// Ojo abierto: "mostrar"; tachado: "ocultar"
function EyeIcon({ open }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  )
}

export default Login
