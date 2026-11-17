import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { CodeForm } from './TwoFactorScreens.jsx'
import useAdminTwoFactor from '../hooks/useAdminTwoFactor.js'
import {
  NOT_LISTED_HERE,
  closeOthersQuestion,
  countLabel,
  deviceShort,
  deviceTitle,
  enteredText,
  othersLabel,
  showsSessions,
  subtitleText,
  thisDevice,
  unknownDeviceTip,
  usedText,
} from '../utils/openSessions.js'

// «Dónde tienes tu sesión abierta» (ver utils/openSessions.js y backend
// auth/login-sessions.service.ts): el botón va abajo en el menú del admin, el
// supervisor y el visor, junto a su nombre; abre la lista de los equipos donde
// entraron, con «Cerrar» en cada uno y «Cerrar las otras». El Super Admin usa
// la misma lista en Seguridad (PlatformSecurity.jsx).

// Cada cuánto se vuelve a mirar cuántas hay (para notar un equipo de más)
const REFRESH_MS = 5 * 60_000

function DevicesIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="4" width="14" height="10" rx="1.5" />
      <path d="M6 18h6" />
      <rect x="17" y="8" width="5" height="12" rx="1" />
    </svg>
  )
}

function DeviceIcon({ device }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-5 h-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {device === 'phone' ? (
        <>
          <rect x="7" y="2" width="10" height="20" rx="2" />
          <path d="M11 18h2" />
        </>
      ) : device === 'tablet' ? (
        <>
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <path d="M11 18h2" />
        </>
      ) : (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </>
      )}
    </svg>
  )
}

// La lista: la de este equipo primero, con «Este equipo»; las otras con «Cerrar»
export function SessionsList({ sessions, now = new Date(), busy = null, onClose }) {
  return (
    <ul className="border border-hairline rounded-card-sm divide-y divide-hairline">
      {sessions.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3.5">
          <span
            aria-hidden="true"
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${s.current ? 'bg-accent/10 text-accent' : 'bg-field text-ink'}`}
          >
            <DeviceIcon device={s.device} />
          </span>
          <div className="flex-1 min-w-[180px]">
            <p className="text-[15px] font-medium text-ink flex flex-wrap items-center gap-x-2 gap-y-1">
              {deviceTitle(s)}
              {s.current && <span className="text-[12px] font-semibold text-ok bg-ok/10 rounded-full px-2 py-0.5">Este equipo</span>}
            </p>
            <p className="text-[13px] text-ink-2">{enteredText(s, now)}</p>
            <p className="text-[13px] text-ink-2">{usedText(s, now)}</p>
          </div>
          {!s.current && (
            <button
              type="button"
              onClick={() => onClose(s)}
              disabled={busy !== null}
              aria-label={`Cerrar la sesión en ${deviceShort(s)}`}
              className="ml-auto h-10 px-4 rounded-full border border-bad/40 text-bad text-[14px] font-medium hover:bg-bad/10 disabled:opacity-50"
            >
              {busy === s.id ? 'Cerrando…' : 'Cerrar'}
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function UnknownDeviceTip({ role }) {
  return (
    <p className="rounded-card-sm bg-warn/10 px-3.5 py-2.5 text-[13px] text-ink leading-snug">
      <b className="font-semibold">¿No reconoces alguno?</b> {unknownDeviceTip(role)}
    </p>
  )
}

// Las que no se alcanzan a ver (más de 50): igual las cierra «Cerrar las otras»
// Entró antes de esta función: su equipo no está en la lista
export function NotListedHere({ sessions }) {
  if (sessions.some((s) => s.current)) return null
  return (
    <p className="rounded-card-sm bg-accent/5 border border-accent/30 px-3.5 py-2.5 text-[13px] text-ink leading-snug">{NOT_LISTED_HERE}</p>
  )
}

export function MoreSessions({ shown, total }) {
  if (total <= shown) return null
  return (
    <p className="text-[13px] text-ink-2">
      Se ven las {shown} más recientes de {total}.
    </p>
  )
}

function SessionsSheet({ user, onClose }) {
  const role = user.role
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  // El Admin con la verificación en dos pasos activa (punto 48): cerrar pide su código.
  // ask: { session } para una, { others: true } para las otras, mientras lo escribe
  const { active: needsCode } = useAdminTwoFactor(user)
  const [ask, setAsk] = useState(null)

  const load = useCallback(async () => {
    try {
      setData((await api.get('/auth/sessions')).data)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  const sessions = data?.sessions ?? []
  const current = sessions.find((s) => s.current)
  const others = sessions.filter((s) => !s.current)
  const othersTotal = data ? data.total - (current ? 1 : 0) : 0

  async function closeOne(s) {
    if (needsCode) {
      setAsk({ session: s })
      return
    }
    setBusy(s.id)
    try {
      await api.post(`/auth/sessions/${s.id}/close`)
      showSuccess(`Se cerró tu sesión en ${deviceShort(s)}.`)
    } catch (err) {
      showError('No se pudo cerrar esa sesión', err)
    }
    setBusy(null)
    load()
  }

  async function closeOthers() {
    if (needsCode) {
      setAsk({ others: true })
      return
    }
    if (!(await confirm({ ...closeOthersQuestion(others, othersTotal), danger: true }))) return
    setBusy('others')
    try {
      await api.post('/auth/sessions/close-others')
      showSuccess(`Tu sesión quedó abierta solo en ${thisDevice(current)}.`)
    } catch (err) {
      showError('No se pudieron cerrar las otras sesiones', err)
    }
    setBusy(null)
    load()
  }

  // Cerrar con el código: la pregunta de siempre y, en vez de «Sí», el código de su app
  async function closeWithCode(code) {
    if (ask.session) {
      await api.post(`/auth/sessions/${ask.session.id}/close`, { code })
      showSuccess(`Se cerró tu sesión en ${deviceShort(ask.session)}.`)
    } else {
      await api.post('/auth/sessions/close-others', { code })
      showSuccess(`Tu sesión quedó abierta solo en ${thisDevice(current)}.`)
    }
    setAsk(null)
    load()
  }

  if (ask) {
    const question = ask.session
      ? { title: `¿Cerrar tu sesión en ${deviceShort(ask.session)}?`, message: 'En ese equipo, la app te va a pedir tu usuario y contraseña otra vez.' }
      : closeOthersQuestion(others, othersTotal)
    return (
      <Sheet title={question.title} subtitle={question.message} onClose={() => setAsk(null)}>
        <CodeForm
          label="Escribe el código de 6 números de tu app"
          submitLabel={ask.session ? 'Cerrar sesión' : 'Cerrar sesiones'}
          allowBackup
          onSubmit={closeWithCode}
        />
        <button type="button" onClick={() => setAsk(null)} className="min-h-11 w-full text-[15px] text-ink-2 hover:underline">
          Volver
        </button>
      </Sheet>
    )
  }

  return (
    <Sheet title="Dónde tienes tu sesión abierta" subtitle={data ? subtitleText(data.total, !!current) : undefined} onClose={onClose} wide>
      {confirmDialog}
      {!data ? (
        failed ? (
          <p className="text-[15px] text-ink-2">
            No se pudo cargar la lista.{' '}
            <button type="button" onClick={load} className="text-accent underline">
              Reintentar
            </button>
          </p>
        ) : (
          <p className="text-[15px] text-ink-2">Cargando…</p>
        )
      ) : (
        <div className="space-y-3">
          <NotListedHere sessions={sessions} />
          <SessionsList sessions={sessions} busy={busy} onClose={closeOne} />
          <MoreSessions shown={sessions.length} total={data.total} />
          <UnknownDeviceTip role={role} />
          <div className="flex flex-col sm:flex-row sm:justify-end gap-2 pt-1">
            {othersTotal > 0 && (
              <button
                type="button"
                onClick={closeOthers}
                disabled={busy !== null}
                className="h-11 px-5 rounded-full border border-bad/40 text-bad text-[15px] font-medium hover:bg-bad/10 disabled:opacity-50"
              >
                {busy === 'others' ? 'Cerrando…' : othersLabel(othersTotal)}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-6 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover"
            >
              Listo
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

// El botón del menú, junto al nombre: «Abierta en 3 equipos ›»
export function SessionsButton({ user }) {
  const show = showsSessions(user)
  const [total, setTotal] = useState(null)
  const [open, setOpen] = useState(false)

  const load = useCallback(() => {
    api
      .get('/auth/sessions')
      .then((res) => setTotal(res.data.total))
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (!show) return undefined
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [show, load])

  if (!show) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="w-full mb-2 min-h-10 px-3 py-2 rounded-xl border border-accent/30 bg-accent/5 text-accent text-[13px] font-medium flex items-center gap-2 text-left hover:bg-accent/10"
      >
        <DevicesIcon />
        <span className="flex-1 min-w-0">{countLabel(total)}</span>
        <span aria-hidden="true">›</span>
      </button>
      {open && (
        <SessionsSheet
          user={user}
          onClose={() => {
            setOpen(false)
            load()
          }}
        />
      )}
    </>
  )
}
