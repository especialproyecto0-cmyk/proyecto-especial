import { useId, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { CodeForm } from './TwoFactorScreens.jsx'
import { Switch } from './PlatformDiscreet.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { shortDate } from '../utils/transport.js'

// Super Admin › Campañas: la verificación en dos pasos del Admin de cada campaña (docs/contexto.md,
// punto 48; backend platform.service.ts setAdminTwoFactor / resetAdminTwoFactor). Prenderla es
// directo; apagarla y quitársela a un Admin que perdió el celular piden el código del Super Admin
// y quedan en el Historial de lo delicado. Textos cortos (punto 52): la pantalla no explica de más.

const TITLE = 'Verificación en dos pasos del Admin'

const adminName = (a) => a.name || a.username

// En «Nueva campaña»: prendida de una vez
export function AdminTwoFactorCreateField({ value, onChange }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-gray-200 p-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-800">{TITLE}</p>
      </div>
      <Switch checked={value} onChange={onChange} label={TITLE} />
    </div>
  )
}

// En la tarjeta de cada campaña: el interruptor y cómo va cada Admin
export function CampaignAdminTwoFactor({ campaign: c, onChanged, onNewPassword }) {
  const admins = c.admins ?? []
  const [busy, setBusy] = useState(false)
  // 'off' | { admin } mientras la ventana está abierta
  const [sheet, setSheet] = useState(null)

  async function turnOn() {
    setBusy(true)
    try {
      await api.patch(`/platform/campaigns/${c.id}/admin-two-factor`, { on: true })
      showSuccess(`Prendida en «${c.name}».`, 'Verificación en dos pasos')
      await onChanged()
    } catch (err) {
      showError('No se pudo prender la verificación', err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-gray-200 p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-800">{TITLE}</p>
          <p className="text-xs text-gray-500">{c.adminTwoFactor ? 'Prendida' : 'Apagada'}</p>
        </div>
        <Switch
          checked={c.adminTwoFactor === true}
          onChange={(on) => (on ? turnOn() : setSheet('off'))}
          disabled={busy}
          label={`${TITLE} en ${c.name}`}
        />
      </div>
      {c.adminTwoFactor && admins.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 px-3 py-2">
              <span className="min-w-0">
                <span className="block text-sm text-gray-800">{adminName(a)} · Admin</span>
                <span className={`block text-xs ${a.twoFactorAt ? 'text-green-700' : 'text-amber-700'}`}>
                  {a.twoFactorAt ? `Activa desde el ${shortDate(a.twoFactorAt)}` : 'Pendiente'}
                </span>
              </span>
              {a.twoFactorAt && (
                <button
                  type="button"
                  onClick={() => setSheet({ admin: a })}
                  className="text-xs px-3 py-2 rounded border border-gray-300 text-gray-700 hover:bg-white"
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sheet === 'off' && (
        <TurnOffSheet
          campaign={c}
          onClose={() => setSheet(null)}
          onDone={async () => {
            setSheet(null)
            showSuccess(`Apagada en «${c.name}».`, 'Verificación en dos pasos')
            await onChanged()
          }}
        />
      )}
      {sheet?.admin && (
        <ResetSheet
          campaign={c}
          admin={sheet.admin}
          // «Nueva contraseña» le sirve al responsable (el primer Admin de la campaña)
          canNewPassword={admins[0]?.id === sheet.admin.id}
          onClose={() => setSheet(null)}
          onDone={async (credentials) => {
            setSheet(null)
            showSuccess(`Se le quitó a ${adminName(sheet.admin)}.`, 'Verificación en dos pasos')
            if (credentials) onNewPassword(credentials)
            await onChanged()
          }}
        />
      )}
    </div>
  )
}

const line = 'text-[14px] text-ink leading-snug'
const cancelButton = 'min-h-11 w-full text-[15px] text-ink-2 hover:underline'

function TurnOffSheet({ campaign, onClose, onDone }) {
  return (
    <Sheet title="Apagar la verificación en dos pasos" subtitle={campaign.name} onClose={onClose}>
      <p className={`${line} mb-4`}>El Admin entrará solo con su contraseña.</p>
      <CodeForm
        label="Tu código de la app de autenticación"
        submitLabel="Apagar"
        allowBackup
        onSubmit={async (code) => {
          await api.patch(`/platform/campaigns/${campaign.id}/admin-two-factor`, { on: false, code })
          await onDone()
        }}
      />
      <button type="button" onClick={onClose} className={cancelButton}>
        Cancelar
      </button>
    </Sheet>
  )
}

function ResetSheet({ campaign, admin, canNewPassword, onClose, onDone }) {
  const checkId = useId()
  const [newPassword, setNewPassword] = useState(false)
  return (
    <Sheet title={`Quitar la verificación de ${adminName(admin)}`} subtitle={`Admin de ${campaign.name}`} onClose={onClose}>
      <p className={`${line} mb-4`}>Su celular de antes deja de servir; la activa otra vez al entrar.</p>
      {canNewPassword && (
        <label htmlFor={checkId} className="mb-4 flex min-h-11 cursor-pointer items-start gap-3 text-[15px] text-ink leading-snug">
          <input
            id={checkId}
            type="checkbox"
            checked={newPassword}
            onChange={(e) => setNewPassword(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
          />
          <span>Darle también una contraseña nueva</span>
        </label>
      )}
      <CodeForm
        label="Tu código de la app de autenticación"
        submitLabel="Quitar"
        allowBackup
        onSubmit={async (code) => {
          await api.post(`/platform/campaigns/${campaign.id}/admins/${admin.id}/two-factor/reset`, { code })
          let credentials = null
          if (canNewPassword && newPassword) {
            try {
              credentials = (await api.post(`/platform/campaigns/${campaign.id}/reset-admin-password`)).data
            } catch (err) {
              showError('Se quitó la verificación, pero no se pudo cambiar la contraseña', err, 'Usa «Nueva contraseña» en la tarjeta.')
            }
          }
          await onDone(credentials)
        }}
      />
      <button type="button" onClick={onClose} className={cancelButton}>
        Cancelar
      </button>
    </Sheet>
  )
}
