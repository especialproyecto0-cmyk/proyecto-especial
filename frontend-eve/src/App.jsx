import { useState, lazy, Suspense } from 'react'
import Login from './pages/Login.jsx'
import api from './api/axios.js'

// Cada dashboard se carga solo cuando se sabe el rol — así alguien que apenas
// va a hacer login no descarga de una vez el código de los otros dos roles.
const LeaderDashboard = lazy(() => import('./pages/LeaderDashboard.jsx'))
const CoordinatorDashboard = lazy(() => import('./pages/CoordinatorDashboard.jsx'))
const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'))
const ReviewerDashboard = lazy(() => import('./pages/ReviewerDashboard.jsx'))
const PedagogoDashboard = lazy(() => import('./pages/PedagogoDashboard.jsx'))
const PedagogoAfiliadosDashboard = lazy(() => import('./pages/PedagogoAfiliadosDashboard.jsx'))
const SupervisorDashboard = lazy(() => import('./pages/SupervisorDashboard.jsx'))
const ViewerDashboard = lazy(() => import('./pages/ViewerDashboard.jsx'))
const LlamadorDashboard = lazy(() => import('./pages/LlamadorDashboard.jsx'))

function FullPageSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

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

  // Para quien es Coordinador Y Líder con la misma cuenta (ver Header.jsx): pide
  // un token nuevo para el otro rol, sin cerrar sesión ni pedir otra contraseña.
  async function handleSwitchRole(targetRole) {
    try {
      const response = await api.post('/auth/switch-role', { role: targetRole })
      const { access_token, user: newUser } = response.data
      localStorage.setItem('token', access_token)
      localStorage.setItem('user', JSON.stringify(newUser))
      setUser(newUser)
    } catch {
      alert('No se pudo cambiar de vista')
    }
  }

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />
  }

  return (
    <Suspense fallback={<FullPageSpinner />}>
      {user.role === 'leader' && <LeaderDashboard user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
      {user.role === 'coordinator' && <CoordinatorDashboard user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
      {user.role === 'admin' && <AdminDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'reviewer' && <ReviewerDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'pedagogo' && <PedagogoDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'pedagogo_afiliados' && <PedagogoAfiliadosDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'supervisor' && <SupervisorDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'viewer' && <ViewerDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'llamador' && <LlamadorDashboard user={user} onLogout={handleLogout} />}
      {!['leader', 'coordinator', 'admin', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'llamador'].includes(
        user.role,
      ) && (
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <div className="text-center">
            <p className="text-gray-600">Rol no reconocido: {user.role}</p>
            <button onClick={handleLogout} className="mt-4 text-sm text-gray-500 underline">
              Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </Suspense>
  )
}

export default App