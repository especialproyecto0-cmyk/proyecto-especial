import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { CodeForm, QrSetup, RecoveryCodes } from './TwoFactorScreens.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { recoveryLeftText, recoveryLow } from '../utils/twoFactor.js'
import { deviceTitle } from '../utils/openSessions.js'
import { shortDate } from '../utils/transport.js'
import { personName } from '../utils/accountName.js'
import { forgetTrusted } from '../utils/trustedDevice.js'
import useAdminTwoFactor from '../hooks/useAdminTwoFactor.js'

// «Seguridad de tu cuenta» del Admin de campaña (docs/contexto.md, punto 48; backend
// auth/admin-two-factor.service.ts): cómo está su verificación en dos pasos, cambiar de
// celular, códigos de respaldo nuevos y los equipos donde no le pide el código. Solo sale
// si el Super Admin la prendió en la campaña y el Admin ya la activó. Apagarla no: eso lo
// hace el Super Admin.

const ACTIONS = {
  phone: {
    title: 'Cambiar de celular',
    help: 'Escaneas el código con el celular nuevo; el de antes deja de servir.',
    button: 'Cambiar de celular',
    submit: 'Seguir',
  },
  codes: {
    title: 'Códigos de respaldo',
    button: 'Generar nuevos',
    submit: 'Generar',
  },
}

function LockIcon() {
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
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

// El botón del menú, debajo de «Abierta en N equipos»
export function AdminSecurityButton({ user }) {
  const { status, active, reload } = useAdminTwoFactor(user)
  const [open, setOpen] = useState(false)
  if (!active) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="w-full mb-2 min-h-10 px-3 py-2 rounded-xl border border-hairline text-ink text-[13px] font-medium flex items-center gap-2 text-left hover:bg-field"
      >
        <LockIcon />
        <span className="flex-1 min-w-0">Seguridad de tu cuenta</span>
        <span aria-hidden="true">›</span>
      </button>
      {open && (
        <AdminSecuritySheet
          user={user}
          status={status}
          onChanged={reload}
          onClose={() => {
            setOpen(false)
            reload()
          }}
        />
      )}
    </>
  )
}

// «Te quedan 8 de 10.»; sin ninguno, el texto de siempre
const leftOfTotal = (left, total) => (left === 0 ? `${recoveryLeftText(0)}.` : `Te ${left === 1 ? 'queda' : 'quedan'} ${left} de ${total}.`)

const trustedTitle = (d) => `${deviceTitle(d)}${d.browser ? ` · ${d.browser}` : ''}`

function AdminSecuritySheet({ user, status, onChanged, onClose }) {
  // null: la lista; { id: 'phone' | 'codes', step: 'code' | 'qr' | 'codes', data? }
  const [action, setAction] = useState(null)
  const [forgetting, setForgetting] = useState(null)
  const low = recoveryLow(status?.recoveryLeft)
  const campaignName = user?.campaign?.name

  async function forget(d) {
    setForgetting(d.id)
    try {
      await api.post(`/auth/two-factor/devices/${d.id}/forget`)
      if (d.current) forgetTrusted(user.username)
      showSuccess(`${d.current ? 'Este equipo' : trustedTitle(d)} te pedirá el código la próxima vez.`)
      await onChanged()
    } catch (err) {
      showError('No se pudo olvidar ese equipo', err)
    }
    setForgetting(null)
  }

  async function withCode(code) {
    if (action.id === 'phone') {
      const res = await api.post('/auth/two-factor/phone', { code })
      setAction({ ...action, step: 'qr', data: res.data })
    } else {
      const res = await api.post('/auth/two-factor/recovery-codes', { code })
      setAction({ ...action, step: 'codes', data: res.data.recoveryCodes })
    }
  }

  function done(message) {
    setAction(null)
    onChanged()
    if (message) showSuccess(message)
  }

  if (action) {
    const a = ACTIONS[action.id]
    return (
      // Con los códigos nuevos a la vista, cerrar la ventana es terminar (ya se generaron)
      <Sheet
        title={a.title}
        subtitle={
          action.step === 'code' ? (action.id === 'codes' ? 'Los 10 códigos de respaldo de antes dejan de servir.' : a.help) : undefined
        }
        onClose={action.step === 'codes' ? () => done('') : () => setAction(null)}
        wide={action.step !== 'code'}
      >
        {action.step === 'code' && (
          <>
            <CodeForm label="Escribe el código de 6 números de tu app" submitLabel={a.submit} allowBackup onSubmit={withCode} />
            <button type="button" onClick={() => setAction(null)} className="min-h-11 w-full text-[15px] text-ink-2 hover:underline">
              Volver
            </button>
          </>
        )}
        {action.step === 'qr' && (
          <QrSetup
            load={() => Promise.resolve(action.data)}
            confirmLabel="Usar este celular"
            confirm={async (code) => {
              await api.post('/auth/two-factor/phone/confirm', { code })
              done('Listo: EVE quedó con tu celular nuevo. El de antes ya no sirve.')
            }}
          />
        )}
        {action.step === 'codes' && (
          <RecoveryCodes
            codes={action.data}
            username={user.username}
            continueLabel="Listo"
            onContinue={() => done('Listo: tienes 10 códigos de respaldo nuevos. Los de antes ya no sirven.')}
          />
        )}
      </Sheet>
    )
  }

  const devices = status?.devices ?? []
  const row = 'flex flex-wrap items-center justify-between gap-2.5 pb-3.5 border-b border-hairline'
  const rowButton = 'h-11 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink hover:bg-field'
  return (
    <Sheet
      title="Seguridad de tu cuenta"
      subtitle={`${personName(user)} · Admin${campaignName ? ` de ${campaignName}` : ''}`}
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <div className="rounded-card-sm bg-ok/10 px-4 py-3">
          <p className="text-[15px] font-semibold text-ink">
            Verificación en dos pasos: activa{status?.enabledAt ? ` desde el ${shortDate(status.enabledAt)}` : ''}
          </p>
          <p className="text-[13px] text-ink-2 mt-0.5 leading-snug">
            La pidió el Super Admin para esta campaña. Solo el Super Admin la puede apagar.
          </p>
        </div>

        <div className={row}>
          <div className="flex-1 min-w-[220px]">
            <p className="text-[15px] font-medium text-ink">Cambiar de celular</p>
            <p className="text-[13px] text-ink-2">{ACTIONS.phone.help}</p>
          </div>
          <button type="button" onClick={() => setAction({ id: 'phone', step: 'code' })} className={rowButton}>
            {ACTIONS.phone.button}
          </button>
        </div>

        <div className={row}>
          <div className="flex-1 min-w-[220px]">
            <p className="text-[15px] font-medium text-ink">Códigos de respaldo</p>
            <p className={`text-[13px] ${low ? 'text-amber-900' : 'text-ink-2'}`}>
              {leftOfTotal(status?.recoveryLeft ?? 0, status?.recoveryTotal ?? 10)}{' '}
              {low ? 'Genera nuevos y guárdalos.' : 'Generar nuevos borra los de antes.'}
            </p>
          </div>
          <button type="button" onClick={() => setAction({ id: 'codes', step: 'code' })} className={rowButton}>
            {ACTIONS.codes.button}
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-[15px] font-medium text-ink">Equipos donde no te pide el código</p>
          {devices.length === 0 ? (
            <p className="text-[13px] text-ink-2">
              Ninguno. Al entrar, marca «No pedirlo en este equipo por {status?.trustDays ?? 30} días» en tu equipo de trabajo.
            </p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {devices.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card-sm bg-field px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[14px] text-ink">{trustedTitle(d)}</span>
                      <span className="block text-[13px] text-ink-2">
                        {d.current ? 'Este equipo · ' : ''}hasta el {shortDate(d.expiresAt)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => forget(d)}
                      disabled={forgetting !== null}
                      aria-label={`Olvidar ${d.current ? 'este equipo' : trustedTitle(d)}`}
                      className="h-10 px-3.5 rounded-full border border-hairline bg-surface text-[13px] font-medium text-ink hover:bg-field disabled:opacity-50"
                    >
                      {forgetting === d.id ? 'Olvidando…' : 'Olvidar'}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-[13px] text-ink-2">«Olvidar» hace que ese equipo vuelva a pedir el código la próxima vez.</p>
            </>
          )}
        </div>

        <p className="rounded-card-sm bg-field px-3.5 py-3 text-[13px] text-ink-2 leading-snug">
          Dónde tienes tu sesión abierta sigue en «Abierta en N equipos», en el menú. Cerrar una sesión te pedirá el código.
        </p>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-6 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover"
          >
            Listo
          </button>
        </div>
      </div>
    </Sheet>
  )
}
