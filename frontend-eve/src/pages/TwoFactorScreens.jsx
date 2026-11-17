import { useEffect, useId, useRef, useState } from 'react'
import api from '../api/axios.js'
import { countdownText } from '../utils/loginPause.js'
import { isPhone } from '../utils/screen.js'
import { installedApp } from '../utils/openSessions.js'
import {
  cleanAppCode,
  cleanBackupCode,
  codeError,
  isAppCode,
  isBackupCode,
  recoveryFileName,
  recoveryFileText,
  showBackupCode,
} from '../utils/twoFactor.js'

// Verificación en dos pasos del Super Admin (ver utils/twoFactor.js y backend
// auth/two-factor.service.ts): las piezas de la pantalla de entrada (Login.jsx)
// y de Super Admin › Seguridad (PlatformSecurity.jsx).
// Lo secreto (el QR, la clave para escribir a mano, los códigos de respaldo)
// lleva data-secret: así se tapa en las capturas de prueba.

const field =
  'w-full h-12 rounded-card-sm bg-field px-4 text-[20px] text-ink text-center font-semibold tracking-[0.25em] tabular-nums placeholder:text-ink-2/50 placeholder:tracking-normal placeholder:font-normal placeholder:text-[16px] focus:outline-none focus:ring-2 focus:ring-accent/40 transition'
const mainButton =
  'w-full h-12 rounded-full bg-accent text-white text-[17px] font-medium tabular-nums hover:bg-accent-hover active:scale-[0.99] transition disabled:opacity-50'
const linkButton = 'min-h-11 text-[15px] text-accent hover:underline'

export function Heading({ title, text }) {
  return (
    <div className="mb-4">
      <h2 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h2>
      {text && <p className="text-[15px] text-ink-2 mt-1 leading-snug">{text}</p>}
    </div>
  )
}

// El código: busy, el error y la pausa por demasiados intentos (con cuenta atrás)
function useCodeCheck(onRestart) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [pause, setPause] = useState(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!pause) return undefined
    const timer = setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= pause.until) setPause(null)
    }, 1000)
    return () => clearInterval(timer)
  }, [pause])

  async function run(send) {
    setBusy(true)
    setProblem(null)
    try {
      return await send()
    } catch (err) {
      const found = codeError(err)
      if (found.pause) {
        setNow(Date.now())
        setPause(found.pause)
      } else if (found.restart && onRestart) onRestart(found.text)
      else setProblem(found)
      return null
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, pause, now, run }
}

// Escribir el código: 6 números (teclado de números; el celular lo puede
// sugerir) y, si allowBackup, uno de respaldo. Con los 6 números, se envía solo.
// onSubmit(code) devuelve una promesa; si falla, aquí se dice por qué.
// extra: lo que va entre el campo y el botón (la casilla de «No pedirlo en este equipo»); con
// eso no se envía solo, para que alcance a verla antes de tocar el botón.
export function CodeForm({ label, submitLabel, allowBackup = false, onSubmit, onRestart, extra = null }) {
  const id = useId()
  const [backup, setBackup] = useState(false)
  const [code, setCode] = useState('')
  const sent = useRef('')
  const { busy, problem, pause, now, run } = useCodeCheck(onRestart)
  const ready = backup ? isBackupCode(code) : isAppCode(code)

  async function submit(value = code) {
    if (busy || pause) return
    sent.current = value
    const ok = await run(() => onSubmit(value))
    if (ok === null) setCode('')
  }

  function change(text) {
    const next = backup ? cleanBackupCode(text) : cleanAppCode(text)
    setCode(next)
    if (!extra && !backup && isAppCode(next) && next !== sent.current) submit(next)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) submit()
      }}
    >
      <label htmlFor={id} className="block text-sm font-medium text-ink-2 mb-1.5">
        {backup ? 'Código de respaldo' : label}
      </label>
      <input
        id={id}
        // Es lo único que hay que hacer en esta pantalla
        autoFocus
        value={backup ? showBackupCode(code) : code}
        onChange={(e) => change(e.target.value)}
        inputMode={backup ? 'text' : 'numeric'}
        autoComplete={backup ? 'off' : 'one-time-code'}
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        placeholder={backup ? 'XXXX-XXXX' : '6 números'}
        maxLength={backup ? 9 : 6}
        disabled={Boolean(pause)}
        className={`${field} mb-4`}
      />

      {pause ? (
        <p role="alert" className="rounded-card-sm bg-warn/10 p-3.5 mb-4 text-sm text-ink leading-snug">
          <b className="block text-[15px] mb-0.5">Demasiados intentos</b>
          {pause.text}
        </p>
      ) : (
        problem && (
          <p role="alert" className="text-sm text-bad mb-4">
            {problem.text}
            {problem.warning && <span className="block text-ink-2 mt-0.5">{problem.warning}</span>}
          </p>
        )
      )}

      {extra}

      <button type="submit" disabled={!ready || busy || Boolean(pause)} className={mainButton}>
        {pause ? countdownText(pause.until, now) : busy ? 'Revisando…' : submitLabel}
      </button>

      {allowBackup && (
        <button
          type="button"
          onClick={() => {
            setBackup((v) => !v)
            setCode('')
          }}
          className={`${linkButton} w-full mt-2`}
        >
          {backup ? 'Usar el código de la app' : '¿No tienes el celular? Usa un código de respaldo'}
        </button>
      )}
    </form>
  )
}

// «No pedirlo en este equipo por 30 días»: solo el Admin de campaña (punto 48)
function RememberDevice({ checked, onChange, days = 30 }) {
  const id = useId()
  return (
    <label htmlFor={id} className="flex items-start gap-3 mb-4 min-h-11 cursor-pointer text-[15px] text-ink leading-snug">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-5 h-5 mt-0.5 shrink-0 accent-accent"
      />
      <span>
        No pedirlo en este equipo por {days} días
        <span className="block text-[13px] text-ink-2 mt-0.5">Solo en tu equipo de trabajo, nunca en uno prestado.</span>
      </span>
    </label>
  )
}

// Entrar: el código después de la contraseña. who: 'admin' para el Admin de campaña
export function LoginCode({ ticket, who, onDone, onRestart }) {
  const admin = who === 'admin'
  const [remember, setRemember] = useState(true)
  return (
    <>
      <Heading
        title="Verificación en dos pasos"
        text="Abre la app de autenticación en tu celular y escribe el código de 6 números de EVE."
      />
      <CodeForm
        label="Código"
        submitLabel="Entrar"
        allowBackup
        onRestart={onRestart}
        extra={admin ? <RememberDevice checked={remember} onChange={setRemember} /> : null}
        onSubmit={async (code) =>
          onDone((await api.post('/auth/login/code', { ticket, code, app: installedApp(), ...(admin ? { remember } : {}) })).data)
        }
      />
      {admin && (
        <p className="text-[13px] text-ink-2 leading-snug text-center mt-2">
          ¿Perdiste el celular y los códigos? Pídele al Super Admin que te quite la verificación; después la activas con tu celular nuevo.
        </p>
      )}
      <button type="button" onClick={() => onRestart('')} className={`${linkButton} w-full`}>
        Entrar con otro usuario
      </button>
    </>
  )
}

// El QR de la clave nueva y el primer código de la app. load() trae
// { secret, otpauthUrl, account }; confirm(code) la deja activa.
export function QrSetup({ load, confirm, confirmLabel, onRestart }) {
  const [data, setData] = useState(null)
  const [qr, setQr] = useState('')
  const [failed, setFailed] = useState('')
  const [manual, setManual] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // Los de la primera vez: el ticket (o la sesión) no cambia mientras está abierta
  const loadRef = useRef(load)
  const restartRef = useRef(onRestart)

  useEffect(() => {
    let alive = true
    loadRef
      .current()
      .then(async (found) => {
        if (!alive) return
        setData(found)
        try {
          const QRCode = (await import('qrcode')).default
          const url = await QRCode.toDataURL(found.otpauthUrl, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
          if (alive) setQr(url)
        } catch {
          if (alive) setManual(true)
        }
      })
      .catch((err) => {
        if (!alive) return
        const found = codeError(err)
        if (found.restart && restartRef.current) restartRef.current(found.text)
        else setFailed(found.text)
      })
    return () => {
      alive = false
    }
  }, [attempt])

  if (failed)
    return (
      <div role="alert" className="text-sm text-bad">
        {failed}
        <button
          type="button"
          onClick={() => {
            setFailed('')
            setAttempt((n) => n + 1)
          }}
          className={`${linkButton} block text-left`}
        >
          Intentar de nuevo
        </button>
      </div>
    )
  if (!data) return <p className="text-[15px] text-ink-2">Preparando tu código…</p>

  const step = 'flex gap-3 text-[15px] text-ink leading-snug'
  const num = 'w-6 h-6 shrink-0 rounded-full bg-accent/10 text-accent text-[13px] font-semibold flex items-center justify-center mt-px'
  return (
    <ol className="space-y-5">
      <li className={step}>
        <span className={num}>1</span>
        <p>
          Instala en tu celular <b>Google Authenticator</b> o <b>Microsoft Authenticator</b>. Son gratis, en la tienda de apps.
        </p>
      </li>
      <li className={step}>
        <span className={num}>2</span>
        <div className="flex-1 min-w-0">
          <p>En la app, toca «+» y escanea este código:</p>
          {qr && (
            <img
              src={qr}
              alt="Código QR para agregar EVE a la app de autenticación"
              data-secret
              className="mt-3 w-[200px] h-[200px] rounded-card-sm border border-hairline bg-white"
            />
          )}
          {isPhone() && (
            <a href={data.otpauthUrl} className={`${linkButton} inline-flex items-center text-left`}>
              ¿La app está en este celular? Agrégala desde aquí
            </a>
          )}
          {manual ? (
            <div className="mt-3 rounded-card-sm bg-field p-3 text-[14px]">
              <p className="text-ink-2">En la app, «Ingresar clave de configuración»:</p>
              <p className="mt-1">
                Cuenta: <b>EVE ({data.account})</b>
              </p>
              <p className="mt-1">
                Clave:{' '}
                <b data-secret className="font-mono tracking-wider break-all select-all">
                  {data.secret}
                </b>
              </p>
              <p className="mt-1 text-ink-2">Tipo: basada en el tiempo</p>
            </div>
          ) : (
            <button type="button" onClick={() => setManual(true)} className={`${linkButton} block text-left`}>
              ¿No puedes escanear? Escribe la clave a mano
            </button>
          )}
        </div>
      </li>
      <li className={step}>
        <span className={num}>3</span>
        <div className="flex-1 min-w-0">
          <CodeForm label="Escribe el código que te muestra la app" submitLabel={confirmLabel} onSubmit={confirm} onRestart={onRestart} />
        </div>
      </li>
    </ol>
  )
}

// Los códigos de respaldo, esta única vez: descargarlos o copiarlos, y
// confirmar que se guardaron para seguir
export function RecoveryCodes({ codes, username, continueLabel, onContinue, note = null }) {
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const checkId = useId()

  function download() {
    const blob = new Blob([recoveryFileText(codes, username)], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = recoveryFileName()
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopied(true)
    } catch {
      download()
    }
  }

  const secondary =
    'flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field active:scale-[0.99] transition'
  return (
    <>
      <Heading
        title="Guarda tus códigos de respaldo"
        text="Si un día no tienes el celular, entra con uno de estos códigos. Cada uno sirve una sola vez. Es la única vez que los verás."
      />
      <ul data-secret className="grid grid-cols-2 gap-2 rounded-card-sm bg-field p-3 font-mono text-[16px] text-ink tracking-wider">
        {codes.map((code) => (
          <li key={code} className="text-center py-1">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mt-3">
        <button type="button" onClick={download} className={secondary}>
          Descargar
        </button>
        <button type="button" onClick={copy} className={secondary}>
          {copied ? 'Copiados ✓' : 'Copiar'}
        </button>
      </div>
      {note && <p className="text-[13px] text-ink-2 leading-snug mt-3">{note}</p>}
      <label htmlFor={checkId} className="flex items-start gap-3 mt-4 min-h-11 cursor-pointer text-[15px] text-ink leading-snug">
        <input
          id={checkId}
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="w-5 h-5 mt-0.5 shrink-0 accent-accent"
        />
        Ya los guardé en un lugar seguro, fuera del celular.
      </label>
      <button type="button" disabled={!saved} onClick={onContinue} className={`${mainButton} mt-3`}>
        {continueLabel}
      </button>
    </>
  )
}

// Entrar por primera vez: activarla (QR y primer código) y guardar los códigos.
// who: 'admin' para el Admin de campaña, cuando el Super Admin la prendió en su campaña
export function LoginSetup({ ticket, who, username, onDone, onRestart }) {
  const admin = who === 'admin'
  const [done, setDone] = useState(null)
  if (done)
    return (
      <>
        {admin && (
          <p role="status" className="mb-4 rounded-card-sm bg-ok/10 px-3.5 py-2.5 text-[14px] font-medium text-ink">
            Listo: la verificación en dos pasos quedó activa.
          </p>
        )}
        <RecoveryCodes
          codes={done.recoveryCodes}
          username={username}
          continueLabel="Entrar a EVE"
          onContinue={() => onDone(done)}
          note={
            admin
              ? 'Guárdalos fuera del celular: impresos o en otro lugar seguro. Si los pierdes junto con el celular, el Super Admin te la quita y la activas otra vez.'
              : null
          }
        />
      </>
    )
  const why = 'Desde ahora, para entrar te pediremos también un código de tu celular. Así, aunque alguien sepa tu contraseña, sin tu celular no entra.'
  return (
    <>
      <Heading
        title={admin ? 'Protege tu cuenta de Admin' : 'Protege tu cuenta de Super Admin'}
        text={admin ? `El Super Admin pidió que esta campaña use la verificación en dos pasos. ${why}` : why}
      />
      <QrSetup
        load={async () => (await api.post('/auth/login/setup', { ticket })).data}
        confirm={async (code) => setDone((await api.post('/auth/login/setup/confirm', { ticket, code, app: installedApp() })).data)}
        confirmLabel="Activar"
        onRestart={onRestart}
      />
      {admin && (
        <p className="text-[13px] text-ink-2 leading-snug mt-4">
          Si no puedes hacerlo ahora, sal y vuelve cuando tengas el celular: sin activarla no puedes entrar. Si tienes un problema, escríbele
          al Super Admin.
        </p>
      )}
      <button type="button" onClick={() => onRestart('')} className={`${linkButton} w-full mt-3`}>
        Entrar con otro usuario
      </button>
    </>
  )
}
