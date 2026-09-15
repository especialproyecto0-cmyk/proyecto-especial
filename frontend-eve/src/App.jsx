import { useState } from 'react'
import Login from './pages/Login.jsx'
import LeaderDashboard from './pages/LeaderDashboard.jsx'
import CoordinatorDashboard from './pages/CoordinatorDashboard.jsx'
import AdminDashboard from './pages/AdminDashboard.jsx'

function App() {
  const [user, setUser] = useState(() => {
    // Al cargar la app, revisamos si ya había un usuario guardado de una sesión anterior
    const saved = localStorage.getItem('user')
    return saved ? JSON.parse(saved) : null
  })

  function handleLoginSuccess(loggedInUser) {
    setUser(loggedInUser)
  }

  function handleLogout() {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    setUser(null)
  }

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />
  }

  if (user.role === 'leader') {
    return <LeaderDashboard user={user} onLogout={handleLogout} />
  }

  if (user.role === 'coordinator') {
    return <CoordinatorDashboard user={user} onLogout={handleLogout} />
  }

  if (user.role === 'admin') {
    return <AdminDashboard user={user} onLogout={handleLogout} />
  }

  // Ya no debería llegar aquí, pero lo dejamos como red de seguridad
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <p className="text-gray-600">Rol no reconocido: {user.role}</p>
        <button onClick={handleLogout} className="mt-4 text-sm text-gray-500 underline">
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}

export default App