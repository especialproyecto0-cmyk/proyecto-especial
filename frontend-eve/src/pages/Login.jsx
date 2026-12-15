import { useEffect, useState } from 'react'
import api, { LOGOUT_REASON_KEY } from '../api/axios.js'
import { attemptsWarning, countdownText, pauseFrom } from '../utils/loginPause.js'
import { pendingOnDevice } from '../utils/offlineData.js'
import { showInfo } from '../utils/notice.js'
import { recoveryLeftText } from '../utils/twoFactor.js'
import { installedApp } from '../utils/openSessions.js'
import { LoginCode, LoginSetup } from './TwoFactorScreens.jsx'
import useLook from '../hooks/useLook.js'
import { logoFor } from '../utils/look.js'

// Arriba de la entrada: EVE, o con el modo discreto el ícono que escogió el
// Super Admin con el nombre neutro (o «Ingresa» si todavía no se sabe). Con
// «sin nada», solo el formulario (el título queda para los lectores de
// pantalla). Ver utils/look.js.
function LoginTitle() {
  const look = useLook()
  if (look.eve) return <h1 className="font-display text-6xl font-bold tracking-title-tight text-ink">EVE</h1>
  if (look.bare) return <h1 className="sr-only">Ingresar</h1>
  return (
    <div className="flex flex-col items-center gap-3">
      <img src={logoFor(look)} alt="" className="w-16 h-16 rounded-[14px]" />
      <div className="flex flex-col items-center gap-1">
        <h1 className="font-display text-4xl font-bold tracking-title-tight text-ink">{look.name || 'Ingresa'}</h1>
        {/* La frase que puso el Super Admin (punto 94), si puso una */}
        {look.phrase && <p className="text-[16px] text-ink-2 text-center">{look.phrase}</p>}
      </div>
    </div>
  )
}

// Si la app acaba de sacar a esta persona (suspendida, contraseña cambiada,
// sesión vencida, cerrada desde otro equipo — ver api/axios.js), se le dice por
// qué, en un recuadro arriba del formulario (no es un error de lo que escribió).
// Se muestra una vez.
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
  const [notice, setNotice] = useState(takeLogoutReason)
  const [error, setError] = useState('')
  // Debajo del error: «Te quedan 2 intentos…» (ver utils/loginPause.js)
  const [warning, setWarning] = useState('')
  // Demasiados intentos con este usuario: { until, text } mientras dura la pausa
  const [pause, setPause] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [pauseEnded, setPauseEnded] = useState(false)
  const [loading, setLoading] = useState(false)
  // Lo digitado sin señal que quedó en este equipo (ver utils/offlineQueue.js)
  const [pendingHere] = useState(pendingOnDevice)
  // Super Admin (o Admin de campaña que la tiene prendida, punto 48) con la contraseña buena:
  // falta la verificación en dos pasos ({ step: 'code' | 'setup', ticket, who }, ver TwoFactorScreens.jsx)
  const [second, setSecond] = useState(null)

  // Mientras está en pausa, el botón cuenta hacia atrás; al terminar, se puede
  // volver a intentar (se borra la contraseña, el usuario queda escrito).
  useEffect(() => {
    if (!pause) return undefined
    const timer = setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= pause.until) {
        setPause(null)
        setPassword('')
        setPauseEnded(true)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [pause])

  async function handleSubmit(e) {
    e.preventDefault() // evita que el formulario recargue la página (comportamiento normal de HTML)
    if (pause) return
    setNotice('')
    setError('')
    setWarning('')
    setPauseEnded(false)
    setLoading(true)

    try {
      // app: entra desde la app instalada (para «Dónde tienes tu sesión abierta»)
      const response = await api.post('/auth/login', { username, password, app: installedApp() })
      if (response.data.twoFactor) {
        setPassword('')
        setSecond({ step: response.data.twoFactor, ticket: response.data.ticket, who: response.data.who })
        return
      }
      enter(response.data)
    } catch (err) {
      // 403 lo mandan el interruptor de cuenta suspendida (ver main.ts) y una
      // cuenta suspendida en Credenciales ("Tu cuenta está suspendida.") —
      // credenciales inválidas siempre dan 401. Se distingue para no dejar a
      // la persona pensando que escribió mal la contraseña.
      const data = err.response?.data
      if (!err.response) {
        // Sin señal o sin servidor: no es la contraseña
        setError('Sin señal: para entrar necesitas internet. Inténtalo cuando vuelva.')
      } else if (err.response?.status === 429) {
        // 5 intentos fallidos seguidos: en pausa (cuenta hacia atrás)
        setNow(Date.now())
        setPause(pauseFrom(data?.retryAfterSeconds))
      } else if ((err.response?.status === 403 || err.response?.status === 503) && data?.message) {
        // 503: hay muchas personas entrando a la vez y la fila está llena (no es la contraseña)
        setError(data.message)
      } else {
        setError('Usuario o contraseña incorrectos')
        setWarning(attemptsWarning(data?.attemptsLeft, data?.pauseMinutes))
      }
    } finally {
      setLoading(false)
    }
  }

  // Guardamos el token y los datos del usuario para usarlos en el resto de la app
  // y avisamos al componente padre (App) que el login fue exitoso
  function enter({ access_token, user, recoveryLeft }) {
    localStorage.setItem('token', access_token)
    localStorage.setItem('user', JSON.stringify(user))
    if (recoveryLeft !== undefined)
      showInfo(
        'Entraste con un código de respaldo',
        `${recoveryLeftText(recoveryLeft)}. Si perdiste el celular, cámbialo en ${
          user?.role === 'admin' ? '«Seguridad de tu cuenta», en el menú' : 'Seguridad'
        }.`,
      )
    onLoginSuccess(user)
  }

  // El pase corto venció, o quiere entrar con otro usuario: vuelve a empezar
  function restart(reason) {
    setSecond(null)
    setError(reason)
    setWarning('')
  }

  if (second)
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-canvas px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <LoginTitle />
          </div>
          <div className="bg-surface rounded-card shadow-card p-6 sm:p-8">
            {second.step === 'code' ? (
              <LoginCode ticket={second.ticket} who={second.who} onDone={enter} onRestart={restart} />
            ) : (
              <LoginSetup ticket={second.ticket} who={second.who} username={username.trim()} onDone={enter} onRestart={restart} />
            )}
          </div>
        </div>
      </div>
    )

  // Estilo Apple: el título manda (grande, apretado), un subtítulo corto,
  // campos y botón de 48px (cómodos para el dedo) y nada que sobre.
  const field =
    'w-full h-12 rounded-card-sm bg-field px-4 text-[17px] text-ink placeholder:text-ink-2/70 focus:outline-none focus:ring-2 focus:ring-accent/40 transition'

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-canvas px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <LoginTitle />
        </div>

        {pendingHere > 0 && (
          <p role="status" className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">
            En este equipo hay <b>{pendingHere.toLocaleString('es-CO')} {pendingHere === 1 ? 'digitado' : 'digitados'} sin señal</b> por
            subir. Se suben solos cuando entre, con internet, quien los digitó.
          </p>
        )}
        {notice && <LogoutNotice text={notice} />}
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
            onChange={(e) => {
              setUsername(e.target.value)
              // La pausa es de ese usuario: con otro, el servidor decide
              setPause(null)
            }}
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

          {pause ? (
            // Naranja y no rojo: no es un error, es una espera
            <div role="alert" className="flex gap-3 rounded-card-sm bg-warn/10 p-3.5 mb-4">
              <ClockIcon />
              <div className="text-sm leading-snug">
                <p className="font-semibold text-[15px] text-ink mb-1">Demasiados intentos</p>
                <p className="text-ink">{pause.text}</p>
                <p className="text-ink-2 mt-2">¿No recuerdas tu contraseña? Pídele al administrador una nueva.</p>
              </div>
            </div>
          ) : error ? (
            <p role="alert" className="text-sm text-bad mb-4">
              {error}
              {warning && <span className="block text-ink-2 mt-0.5">{warning}</span>}
            </p>
          ) : (
            pauseEnded && (
              <p role="status" className="text-sm text-ok mb-4">
                Ya puedes intentar de nuevo.
              </p>
            )
          )}

          <button
            type="submit"
            disabled={loading || Boolean(pause)}
            className="w-full h-12 rounded-full bg-accent text-white text-[17px] font-medium tabular-nums hover:bg-accent-hover active:scale-[0.99] transition disabled:opacity-50"
          >
            {pause ? countdownText(pause.until, now) : loading ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      </div>
    </div>
  )
}

// Por qué salió: la primera frase resaltada ("Tu sesión en este equipo se
// cerró desde otro equipo.") y lo demás debajo ("Si no fuiste tú, …")
function LogoutNotice({ text }) {
  const [first, ...rest] = text.split(/(?<=\.)\s+/)
  return (
    <div role="status" className="mb-3 flex gap-2.5 rounded-card-sm border border-accent/30 bg-accent/5 px-3.5 py-3 text-[14px] text-ink">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-accent mt-px" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
      <div className="leading-snug">
        <p className="font-semibold">{first}</p>
        {rest.length > 0 && <p className="mt-0.5">{rest.join(' ')}</p>}
      </div>
    </div>
  )
}

// Reloj del recuadro de pausa
function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px] shrink-0 text-warn mt-px"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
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
