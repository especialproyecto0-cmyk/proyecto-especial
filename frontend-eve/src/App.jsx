import { useState, lazy, Suspense } from 'react'
import Login from './pages/Login.jsx'

// Cada dashboard se carga solo cuando se sabe el rol — así alguien que apenas
// va a hacer login no descarga de una vez el código de los otros dos roles.
const LeaderDashboard = lazy(() => import('./pages/LeaderDashboard.jsx'))
const CoordinatorDashboard = lazy(() => import('./pages/CoordinatorDashboard.jsx'))
const AdminDashboard = lazy(() => import('./pages/AdminDashboard.jsx'))
const ReviewerDashboard = lazy(() => import('./pages/ReviewerDashboard.jsx'))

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

  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />
  }

  return (
    <Suspense fallback={<FullPageSpinner />}>
      {user.role === 'leader' && <LeaderDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'coordinator' && <CoordinatorDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'admin' && <AdminDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'reviewer' && <ReviewerDashboard user={user} onLogout={handleLogout} />}
      {!['leader', 'coordinator', 'admin', 'reviewer'].includes(user.role) && (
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