import { useState } from 'react'
import api from '../api/axios.js'

function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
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
      // 403 solo lo manda el interruptor de cuenta suspendida (ver main.ts) —
      // credenciales inválidas siempre dan 401. Se distingue para no dejar al
      // cliente pensando que escribió mal la contraseña.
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
          <h1 className="brand-title font-display text-6xl font-bold tracking-title-tight text-ink">EVE</h1>
          <p className="mt-2 text-[17px] text-ink-2">Tu campaña, en orden.</p>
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
          <input
            id="login-pass"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${field} mb-5`}
            required
          />

          {error && (
            <p role="alert" className="text-sm text-bad mb-4">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="brand-button w-full h-12 rounded-full bg-accent text-white text-[17px] font-medium hover:bg-accent-hover active:scale-[0.99] transition disabled:opacity-50"
          >
            {loading ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      </div>
    </div>
  )
}

export default Login