import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { ALERT_FIELDS, DEFAULT_ALERTS } from '../utils/coordinatorAlerts.js'

// Digitadores › Coordinadores › «Alertas de datos raros»: desde cuántos iguales
// se avisa (ver utils/coordinatorAlerts.js y backend digitizers/coordinator-alerts.ts).
// Solo avisan: el verificador decide.
function CoordinatorAlertSettings({ settings, onClose, onSaved }) {
  const [values, setValues] = useState(() => ({ ...DEFAULT_ALERTS, ...settings }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const alerts = Object.fromEntries(ALERT_FIELDS.map((f) => [f.key, Number(values[f.key])]))
      await api.patch('/coordinator-access/settings', { alerts })
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
      setBusy(false)
    }
  }

  return (
    <Sheet title="Alertas de datos raros" subtitle="Desde cuántos iguales se avisa" onClose={onClose}>
      <form onSubmit={save} noValidate>
        <p className="text-[14px] text-ink-2">
          Revisan lo que envía cada coordinador. Solo avisan: el verificador decide si entra. El coordinador también ve el aviso mientras
          digita.
        </p>
        <div className="mt-3 space-y-3">
          {ALERT_FIELDS.map((f) => (
            <label key={f.key} className="flex items-center gap-3">
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] text-ink">{f.label}</span>
                <span className="block text-[12.5px] text-ink-2">{f.help}</span>
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                aria-label={f.label}
                className="w-20 h-11 rounded-card-sm border border-hairline bg-field px-3 text-[16px] text-ink text-center tabular-nums"
              />
            </label>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-ink-2">
          Además, siempre avisa cuando más de la mitad de los afiliados de un líder (con 10 o más) tienen la misma dirección, y cuando un
          celular parece inventado (3000000000, 3001234567).
        </p>
        {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="mt-4 w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-50"
        >
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </Sheet>
  )
}

export default CoordinatorAlertSettings
