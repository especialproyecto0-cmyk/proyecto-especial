import { useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { control } from './assignmentsUi.jsx'

// "Solicitar usuarios" (o "Solicitar más"): le llega al Super Admin, que aprueba
// los mismos, más, menos o no (ver DigitizersService.createRequest).
function DigitizerRequestSheet({ hasTeam, onClose, onSent }) {
  const [count, setCount] = useState(hasTeam ? 1 : 2)
  const [until, setUntil] = useState('')
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const today = new Date().toLocaleDateString('en-CA')

  async function submit(e) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      const res = await api.post('/digitizers/requests', { count, until: until || null, reason })
      onSent(res.data)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.')
      setSending(false)
    }
  }

  const step = (delta) => setCount((c) => Math.min(999, Math.max(1, c + delta)))
  return (
    <Sheet
      title={hasTeam ? 'Solicitar más usuarios' : 'Solicitar usuarios'}
      subtitle="Le llega al Super Admin. Aquí mismo ves cuando responda."
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <p className="text-[13px] text-ink-2 mb-1.5">{hasTeam ? '¿Cuántos usuarios más?' : '¿Cuántos usuarios?'}</p>
          <div className="inline-flex items-center rounded-card-sm border border-hairline overflow-hidden">
            <button type="button" onClick={() => step(-1)} aria-label="Uno menos" className="w-12 h-11 text-xl text-accent hover:bg-field">
              −
            </button>
            <input
              type="number"
              min="1"
              max="999"
              value={count}
              onChange={(e) => setCount(Math.min(999, Math.max(1, Number(e.target.value) || 1)))}
              aria-label="Cuántos usuarios"
              className="w-16 h-11 text-center text-[17px] font-semibold text-ink border-x border-hairline bg-surface focus:outline-none"
            />
            <button type="button" onClick={() => step(1)} aria-label="Uno más" className="w-12 h-11 text-xl text-accent hover:bg-field">
              +
            </button>
          </div>
        </div>
        <label className="block text-[13px] text-ink-2">
          ¿Hasta cuándo los necesitas? (opcional)
          <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className={`${control} w-full mt-1.5`} />
        </label>
        <label className="block text-[13px] text-ink-2">
          Para qué (opcional)
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Ej. Tengo unas 5.000 personas en planillas de papel"
            className="mt-1.5 w-full rounded-card-sm border border-hairline bg-field px-3 py-2.5 text-[15px] text-ink placeholder:text-ink-2/70 focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
        </label>
        {error && (
          <p className="text-[13px] text-bad" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={sending}
          className="w-full h-11 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
        >
          {sending ? 'Enviando…' : 'Enviar solicitud'}
        </button>
      </form>
    </Sheet>
  )
}

export default DigitizerRequestSheet
