import { useEffect, useLayoutEffect, useState, lazy, Suspense } from 'react'
import Login from './pages/Login.jsx'
import api, { LOGOUT_REASON_KEY, invalidateApiCache } from './api/axios.js'
import BackToTop from './pages/BackToTop.jsx'
import ExportPreview from './pages/ExportPreview.jsx'
import SupportBanner from './pages/SupportBanner.jsx'
import AccessDeadlineBanner from './pages/AccessDeadlineBanner.jsx'
import TopBanners from './pages/TopBanners.jsx'
import NoSignalBanner from './pages/NoSignalBanner.jsx'
import ScreenBoundary from './pages/ScreenBoundary.jsx'
import UpdateBanner from './pages/UpdateBanner.jsx'
import NoticeHost from './pages/NoticeHost.jsx'
import { LogoutConfirmHost } from './pages/AccountControls.jsx'
import { clearPlatformSession, platformSession } from './utils/platformSession.js'
import { DIGITS_OFFLINE, forgetDrafts, forgetKept } from './utils/offlineData.js'
import { clearDone, ownerOf, readQueue, writeQueue } from './utils/offlineQueue.js'
import { setWords } from './utils/words.js'
import { CAMPAIGN_EVENT, applyLook, checkLook, lookBeforeLogin, lookForUser, rememberLook, sameCampaignLook, trustKnownLook } from './utils/look.js'
import { forgetPushOnLogout, releasePushForOtherOwner } from './utils/webPush.js'
import { LOGGED_OUT_ELSEWHERE, OTHER_TAB_KEY, OTHER_TAB_TEXT, OTHER_TAB_TITLE, watchAccount } from './utils/accountWatch.js'
import { showInfo } from './utils/notice.js'

// Cada dashboard se carga solo cuando se sabe el rol — así alguien que apenas
// va a hacer login no descarga de una vez el código de los otros dos roles.
// El líder: su panel de siempre, o con «Digitar» si el Admin se lo prendió (punto 91)
const LeaderHome = lazy(() => import('./pages/LeaderHome.jsx'))
// Coordinador: Mis Líderes y/o digitar los afiliados de sus líderes (lo decide el Admin)
const CoordinatorHome = lazy(() => import('./pages/CoordinatorHome.jsx'))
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
// El Encargado de un punto de transporte el día de elecciones (ver TransportPointHome.jsx)
const TransportPointHome = lazy(() => import('./pages/TransportPointHome.jsx'))
const VisorAuxHome = lazy(() => import('./pages/VisorAuxHome.jsx'))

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
  'ayudante',
  'visor_aux',
  'encargado_punto',
]

// «Cerrar sesión»: le avisa al servidor para que este equipo salga de la lista
// «Dónde tienes tu sesión abierta» (ver OpenSessions.jsx). También la del Super
// Admin guardada mientras da soporte. Sin señal no pasa nada: se vence sola.
// Antes, con el pase todavía abierto, se quitan los avisos al celular de este
// equipo (hallazgo n.º 20, ver forgetPushOnLogout).
function closeOnServer() {
  const tokens = [localStorage.getItem('token'), platformSession()?.token].filter(Boolean)
  const close = () => {
    for (const token of tokens) {
      api.post('/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {})
    }
  }
  forgetPushOnLogout(tokens[0]).finally(close)
}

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

  // Lo guardado en el equipo para digitar sin internet (ver utils/offlineData.js):
  // al entrar otra persona se borra lo de los demás; al salir, todo, y la
  // lista de lo que ya se subió. Lo digitado sin subir (y lo que no entró) no
  // se borra: se sube cuando entre quien lo digitó.
  function handleLoginSuccess(loggedInUser) {
    // Las listas que la app guarda 30 s eran de la cuenta de antes (hallazgo n.º 6)
    invalidateApiCache()
    clearPlatformSession()
    forgetKept(localStorage, DIGITS_OFFLINE.includes(loggedInUser?.role) ? ownerOf(loggedInUser) : '')
    // Lo que escribía otra cuenta en esta pestaña no le sale a quien entra; la misma persona sí lo recupera (n.º 111)
    forgetDrafts(sessionStorage, ownerOf(loggedInUser))
    // Los avisos de Transporte de otra cuenta dejan de llegar a este navegador (n.º 116, decisión del 14 dic 2026)
    releasePushForOtherOwner(ownerOf(loggedInUser)).catch(() => undefined)
    // La entrada trae cómo está el modo discreto (ver utils/look.js)
    rememberLook(loggedInUser?.campaign)
    setUser(loggedInUser)
  }

  // Las palabras neutras (punto 94, utils/words.js): las trae la campaña de quien entra, solo a los roles
  // que marcó el Super Admin. Antes de pintar, para que no se vean las de siempre ni un instante.
  useLayoutEffect(() => {
    setWords(user?.campaign?.neutralWords ?? null)
  }, [user])

  // Cómo se ve la app: EVE o, con el modo discreto de toda la app, el nombre neutro (ver
  // utils/look.js y docs/adr/0015). Cada vez que abre, y al entrar o salir, pregunta cómo
  // está; hasta saberlo no muestra EVE. Sin internet, se queda con lo último que supo.
  useEffect(() => {
    let alive = true
    const paint = () => alive && applyLook(user ? lookForUser(user) : lookBeforeLogin())
    paint()
    if (user?.role === 'superadmin') return undefined
    checkLook()
      .then(paint)
      .catch(() => {
        trustKnownLook()
        paint()
      })
    return () => {
      alive = false
    }
  }, [user])

  // El «sigo aquí» trae si el Super Admin prendió o apagó el modo discreto:
  // quien está adentro lo ve sin volver a entrar
  useEffect(() => {
    if (!user) return undefined
    function onCampaign(event) {
      if (!event.detail) return
      rememberLook(event.detail)
      // …y si el Super Admin le quitó o le devolvió el censo a la campaña (punto 67)
      const sameCensus = (user.campaign?.censusEnabled !== false) === (event.detail.censusEnabled !== false)
      if (sameCampaignLook(user.campaign, event.detail) && sameCensus) {
        applyLook(lookForUser(user))
        return
      }
      const next = { ...user, campaign: { ...user.campaign, ...event.detail } }
      localStorage.setItem('user', JSON.stringify(next))
      setUser(next)
    }
    window.addEventListener(CAMPAIGN_EVENT, onCampaign)
    return () => window.removeEventListener(CAMPAIGN_EVENT, onCampaign)
  }, [user])

  function handleLogout() {
    closeOnServer()
    invalidateApiCache()
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    clearPlatformSession()
    forgetKept(localStorage)
    forgetDrafts(sessionStorage)
    const owner = ownerOf(user)
    if (owner) writeQueue(owner, clearDone(readQueue(owner)))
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
    invalidateApiCache()
    setUser(newUser)
  }

  // Varias pestañas (hallazgo n.º 27): si en otra se entra con otra cuenta, esta se vuelve a cargar con esa (y lo
  // dice); si en otra se sale, esta va a la entrada. Así ninguna muestra lo de una cuenta y guarda con otra.
  useEffect(() => {
    if (!user) return undefined
    return watchAccount(user, (next) => {
      invalidateApiCache()
      // Entró otra cuenta (o salió) en otra pestaña: lo que se escribía aquí no le sale a la siguiente (n.º 111)
      forgetDrafts(sessionStorage, ownerOf(next))
      try {
        if (next) sessionStorage.setItem(OTHER_TAB_KEY, '1')
        else sessionStorage.setItem(LOGOUT_REASON_KEY, LOGGED_OUT_ELSEWHERE)
      } catch {
        // sin almacenamiento: recarga igual, sin el aviso
      }
      window.location.reload()
    })
  }, [user])

  // Después de recargar por otra pestaña: el aviso, una vez
  useEffect(() => {
    try {
      if (!sessionStorage.getItem(OTHER_TAB_KEY)) return
      sessionStorage.removeItem(OTHER_TAB_KEY)
    } catch {
      return
    }
    showInfo(OTHER_TAB_TITLE, OTHER_TAB_TEXT)
  }, [])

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
    <ScreenBoundary>
      <Suspense fallback={<FullPageSpinner />}>
        <TopBanners>
          <SupportBanner user={user} />
          <AccessDeadlineBanner />
          {!DIGITS_OFFLINE.includes(user.role) && <NoSignalBanner />}
        </TopBanners>
        {user.role === 'superadmin' && <PlatformDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'leader' && <LeaderHome user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
        {/* El Ayudante de un coordinador digita en la misma pantalla, para él (ver CoordinatorHome) */}
        {['coordinator', 'ayudante'].includes(user.role) && <CoordinatorHome user={user} onLogout={handleLogout} onSwitchRole={handleSwitchRole} />}
        {['admin', 'supervisor', 'viewer'].includes(user.role) && <StaffDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'reviewer' && <ReviewerDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'pedagogo' && <PedagogoDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'pedagogo_afiliados' && <PedagogoAfiliadosDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'llamador' && <LlamadorDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'digitador' && <DigitizerDashboard user={user} onLogout={handleLogout} />}
        {user.role === 'encargado_punto' && <TransportPointHome user={user} onLogout={handleLogout} />}
        {user.role === 'visor_aux' && <VisorAuxHome user={user} onLogout={handleLogout} />}
        <BackToTop />
        <ExportPreview />
        <UpdateBanner />
        {/* Los avisos de la app (ver utils/notice.js) */}
        <NoticeHost />
        {/* «¿Cerrar sesión?», una sola para toda la app (ver AccountControls.jsx) */}
        <LogoutConfirmHost />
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
    </ScreenBoundary>
  )
}

export default App
