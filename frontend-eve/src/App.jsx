import { useState, lazy, Suspense } from 'react'
import Login from './pages/Login.jsx'
import api from './api/axios.js'
import BackToTop from './pages/BackToTop.jsx'
import ExportPreview from './pages/ExportPreview.jsx'
import SupportBanner from './pages/SupportBanner.jsx'
import AccessDeadlineBanner from './pages/AccessDeadlineBanner.jsx'
import TopBanners from './pages/TopBanners.jsx'
import UpdateBanner from './pages/UpdateBanner.jsx'
import NoticeHost from './pages/NoticeHost.jsx'
import { clearPlatformSession } from './utils/platformSession.js'

// Cada dashboard se carga solo cuando se sabe el rol — así alguien que apenas
// va a hacer login no descarga de una vez el código de los otros dos roles.
const LeaderDashboard = lazy(() => import('./pages/LeaderDashboard.jsx'))
const CoordinatorDashboard = lazy(() => import('./pages/CoordinatorDashboard.jsx'))
// Admin, Supervisor y Visor comparten dashboard (ver StaffDashboard.jsx).
const StaffDashboard = lazy(() => import('./pages/StaffDashboard.jsx'))
const ReviewerDashboard = lazy(() => import('./pages/ReviewerDashboard.jsx'))
const PedagogoDashboard = lazy(() => import('./pages/PedagogoDashboard.jsx'))
const PedagogoAfiliadosDashboard = lazy(() => import('./pages/PedagogoAfiliadosDashboard.jsx'))
const LlamadorDashboard = lazy(() => import('./pages/LlamadorDashboard.jsx'))
// Digitador: solo las planillas que le asignaron (ver DigitizerDashboard.jsx).
const DigitizerDashboard = lazy(() => import('./pages/DigitizerDashboard.jsx'))
// Super Admin: por encima de todas las campañas (ver PlatformDashboard.jsx).
const PlatformDashboard = lazy(() => import('./pages/PlatformDashboard.jsx'))

const KNOWN_ROLES = [
  'superadmin',
  'leader',
  'coordinator',
  'admin',
  'reviewer',
  'pedagogo',
  'pedagogo_afiliados',
  'supervisor',
  'viewer',
  'llamador',
  'digitador',
]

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
    clearPlatformSession()
    setUser(loggedInUser)
  }

  function handleLogout() {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    clearPlatformSession()
    setUser(null)
  }

  // Para quien es Coordinador Y Líder con la misma cuenta (ver Header.jsx): pide
  // un token nuevo para el otro rol, sin cerrar sesión ni pedir otra contraseña.
  // Si falla, el error lo muestra "Ver como" (no un aviso del navegador).
  async function handleSwitchRole(targetRole) {
    const response = await api.post('/auth/switch-role', { role: targetRole })
    const { access_token, user: newUser } = response.data
    localStorage.setItem('token', access_token)
    localStorage.setItem('user', JSON.stringify(newUser))
    setUser(newUser)
  }

  if (!user) {
    return (
      <>
        <Login onLoginSuccess={handleLoginSuccess} />
        <UpdateBanner />
        <NoticeHost />
      </>
    )
  }

  return (
    <Suspense fallback={<FullPageSpinner />}>
      <TopBanners>
        <SupportBanner user={user} />
        <AccessDeadlineBanner />
      </TopBanners>
      {user.role === 'superadmin' && <PlatformDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'leader' && <LeaderDashboard user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
      {user.role === 'coordinator' && <CoordinatorDashboard user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
      {['admin', 'supervisor', 'viewer'].includes(user.role) && <StaffDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'reviewer' && <ReviewerDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'pedagogo' && <PedagogoDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'pedagogo_afiliados' && <PedagogoAfiliadosDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'llamador' && <LlamadorDashboard user={user} onLogout={handleLogout} />}
      {user.role === 'digitador' && <DigitizerDashboard user={user} onLogout={handleLogout} />}
      <BackToTop />
      <ExportPreview />
      <UpdateBanner />
      {/* Los avisos de la app (ver utils/notice.js) */}
      <NoticeHost />
      {!KNOWN_ROLES.includes(user.role) && (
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
