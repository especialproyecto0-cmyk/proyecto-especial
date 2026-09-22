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

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white p-8 rounded-lg shadow-md w-80"
      >
        <h1 className="text-2xl font-bold text-gray-800 mb-6 text-center">EVE</h1>

        <label className="block text-sm text-gray-600 mb-1">Usuario</label>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
          required
        />

        <label className="block text-sm text-gray-600 mb-1">Contraseña</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
          required
        />

        {error && <p className="text-red-500 text-sm mb-4">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-purple-600 text-white py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {loading ? 'Ingresando...' : 'Ingresar'}
        </button>
      </form>
    </div>
  )
}

export default Login