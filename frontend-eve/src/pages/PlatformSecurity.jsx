import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { CodeForm, QrSetup, RecoveryCodes } from './TwoFactorScreens.jsx'
import { MoreSessions, NotListedHere, SessionsList, UnknownDeviceTip } from './OpenSessions.jsx'
import { showSuccess } from '../utils/notice.js'
import { recoveryLeftText, recoveryLow } from '../utils/twoFactor.js'
import { deviceShort, othersLabel, subtitleText } from '../utils/openSessions.js'

// Super Admin › Seguridad: su verificación en dos pasos (ver TwoFactorScreens.jsx
// y backend auth/two-factor.service.ts) y dónde tiene abierta la sesión (la
// misma lista del admin, ver OpenSessions.jsx). Cada cosa pide el código de la
// app (o uno de respaldo); cambiar de celular, generar códigos y «Cerrar las
// otras» cierran su sesión en los demás equipos: este equipo recibe un pase
// nuevo y sigue adentro.

const ACTIONS = {
  phone: {
    title: 'Cambiar de celular',
    help: 'Si cambiaste de celular o lo perdiste. El de antes deja de servir.',
    button: 'Cambiar',
    submit: 'Seguir',
  },
  codes: {
    title: 'Generar códigos nuevos',
    help: 'Los 10 códigos de respaldo de antes dejan de servir.',
    button: 'Generar',
    submit: 'Generar',
  },
  sessions: {
    title: 'Cerrar las otras sesiones',
    help: 'Sales de EVE en los demás equipos donde entraste con tu usuario. Este sigue abierto.',
    submit: 'Cerrar sesiones',
  },
  closeOne: {
    title: 'Cerrar esa sesión',
    submit: 'Cerrar sesión',
  },
}
// Las que van como fila con su botón (las de las sesiones van en su lista)
const ROWS = ['phone', 'codes']

const dateText = (date) =>
  new Date(date).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', year: 'numeric' })

// El pase nuevo de este equipo (los de los otros dejan de servir)
const keepSession = (data) => localStorage.setItem('token', data.access_token)

function PlatformSecurity({ user, status, onChanged }) {
  // { id: 'phone' | 'codes' | 'sessions' | 'closeOne', session? }
  const [action, setAction] = useState(null)
  // Para volver a pedir la lista de sesiones después de cerrar alguna
  const [sessionsKey, setSessionsKey] = useState(0)
  const low = recoveryLow(status?.recoveryLeft)

  return (
    <div className="space-y-4">
      <section className="bg-surface rounded-card shadow-card-sm p-5">
        <h2 className="text-[17px] font-semibold text-ink">Verificación en dos pasos</h2>
        {!status ? (
          <p className="text-[15px] text-ink-2 mt-2">Cargando…</p>
        ) : (
          <>
            <p className="mt-2 text-[15px] text-ink">
              <span className="inline-block w-2 h-2 rounded-full bg-ok mr-2 align-middle" aria-hidden="true" />
              <b className="font-medium">Activa</b>
              {status.enabledAt && <span className="text-ink-2"> · celular registrado el {dateText(status.enabledAt)}</span>}
            </p>
            <p className="text-[14px] text-ink-2 mt-1">Para entrar, EVE te pide tu contraseña y el código de 6 números de tu celular.</p>
            <p
              className={`mt-3 rounded-card-sm px-3.5 py-2.5 text-[14px] ${low ? 'bg-amber-50 text-amber-900 border border-amber-300' : 'bg-field text-ink'}`}
            >
              {recoveryLeftText(status.recoveryLeft)} de {status.recoveryTotal}.{low && ' Genera códigos nuevos y guárdalos.'}
            </p>
          </>
        )}
      </section>

      <PlatformSessions
        reloadKey={sessionsKey}
        onCloseOne={(session) => setAction({ id: 'closeOne', session })}
        onCloseOthers={() => setAction({ id: 'sessions' })}
      />

      <section className="bg-surface rounded-card shadow-card-sm divide-y divide-hairline">
        {ROWS.map((id) => [id, ACTIONS[id]]).map(([id, a]) => (
          <div key={id} className="flex items-center gap-3 p-4">
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-medium text-ink">{a.title}</p>
              <p className="text-[13.5px] text-ink-2 mt-0.5">{a.help}</p>
            </div>
            <button
              type="button"
              onClick={() => setAction({ id })}
              className="shrink-0 h-10 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink hover:bg-field"
            >
              {a.button}
            </button>
          </div>
        ))}
      </section>

      <p className="text-[13.5px] text-ink-2 px-1 leading-snug">
        ¿Perdiste el celular y los códigos de respaldo? Quien maneja Railway puede apagar la verificación con la variable{' '}
        <code className="text-ink">SUPERADMIN_2FA_RESET</code>. Al entrar, te pedirá activarla otra vez.
      </p>

      {action && (
        <SecuritySheet
          action={action.id}
          session={action.session}
          username={user.username}
          onClose={() => setAction(null)}
          onDone={(message) => {
            setAction(null)
            onChanged()
            setSessionsKey((k) => k + 1)
            if (message) showSuccess(message)
          }}
        />
      )}
    </div>
  )
}

// «Dónde tienes tu sesión abierta»: cerrar una o las otras pide el código
function PlatformSessions({ reloadKey, onCloseOne, onCloseOthers }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setData((await api.get('/platform/security/sessions')).data)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load, reloadKey])

  const sessions = data?.sessions ?? []
  const othersTotal = data ? data.total - (sessions.some((s) => s.current) ? 1 : 0) : 0

  return (
    <section className="bg-surface rounded-card shadow-card-sm p-5 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Dónde tienes tu sesión abierta</h2>
          {data && <p className="text-[14px] text-ink-2 mt-0.5">{subtitleText(data.total, sessions.some((s) => s.current))}</p>}
        </div>
        {othersTotal > 0 && (
          <button
            type="button"
            onClick={onCloseOthers}
            className="h-10 px-4 rounded-full border border-bad/40 text-bad text-[14px] font-medium hover:bg-bad/10"
          >
            {othersLabel(othersTotal)}
          </button>
        )}
      </div>
      {!data ? (
        <p className="text-[15px] text-ink-2">
          {failed ? (
            <>
              No se pudo cargar la lista.{' '}
              <button type="button" onClick={load} className="text-accent underline">
                Reintentar
              </button>
            </>
          ) : (
            'Cargando…'
          )}
        </p>
      ) : (
        <>
          <NotListedHere sessions={sessions} />
          <SessionsList sessions={sessions} onClose={onCloseOne} />
          <MoreSessions shown={sessions.length} total={data.total} />
          <p className="text-[13px] text-ink-2">Para cerrar, EVE te pide el código de 6 números de tu app.</p>
          <UnknownDeviceTip role="superadmin" />
        </>
      )}
    </section>
  )
}

// Primero el código de ahora; según lo que se pidió, después el QR del celular
// nuevo o los códigos nuevos
function SecuritySheet({ action, session, username, onClose, onDone }) {
  const [stage, setStage] = useState({ step: 'code' })
  const a = ACTIONS[action]
  const help = action === 'closeOne' ? `Sales de EVE en ${deviceShort(session)}.` : a.help

  async function withCode(code) {
    if (action === 'phone') {
      const res = await api.post('/platform/security/phone', { code })
      setStage({ step: 'qr', data: res.data })
    } else if (action === 'codes') {
      const res = await api.post('/platform/security/recovery-codes', { code })
      keepSession(res.data)
      setStage({ step: 'codes', codes: res.data.recoveryCodes })
    } else if (action === 'closeOne') {
      await api.post(`/platform/security/sessions/${session.id}/close`, { code })
      onDone(`Se cerró tu sesión en ${deviceShort(session)}.`)
    } else {
      keepSession((await api.post('/platform/security/close-other-sessions', { code })).data)
      onDone('Tu sesión quedó abierta solo en este equipo.')
    }
  }

  return (
    // Con los códigos nuevos a la vista, cerrar la ventana es terminar (ya se generaron)
    <Sheet
      title={a.title}
      subtitle={stage.step === 'code' ? help : undefined}
      onClose={stage.step === 'codes' ? () => onDone('') : onClose}
      wide={stage.step !== 'code'}
    >
      {stage.step === 'code' && (
        <CodeForm label="Escribe el código de 6 números de tu app" submitLabel={a.submit} allowBackup onSubmit={withCode} />
      )}
      {stage.step === 'qr' && (
        <QrSetup
          load={() => Promise.resolve(stage.data)}
          confirmLabel="Usar este celular"
          confirm={async (code) => {
            keepSession((await api.post('/platform/security/phone/confirm', { code })).data)
            onDone('Listo: EVE quedó con tu celular nuevo. El de antes ya no sirve y se cerró tu sesión en los demás equipos.')
          }}
        />
      )}
      {stage.step === 'codes' && (
        <RecoveryCodes
          codes={stage.codes}
          username={username}
          continueLabel="Listo"
          onContinue={() => onDone('Listo: tienes 10 códigos de respaldo nuevos. Los de antes ya no sirven.')}
        />
      )}
    </Sheet>
  )
}

export default PlatformSecurity
