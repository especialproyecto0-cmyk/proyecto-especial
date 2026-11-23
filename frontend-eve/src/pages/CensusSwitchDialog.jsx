import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import api from '../api/axios.js'

// Las ventanas de «Quitarle el censo» y «Devolverle el censo» (docs/contexto.md, punto 67; ADR 0018), en
// Super Admin › Censo. Como ConfirmDialog, pero:
// - quitar: pregunta; después muestra el avance (en el servidor sigue sola, por partes, así que se puede
//   cerrar) y al final «Listo»;
// - devolver: pregunta, la cruza de una vez y dice cuántos quedaron en censo.
// mode: 'off' | 'on'. campaign: su fila de la lista (id, name, total, found, notFound).
// onChanged(): algo cambió (refrescar la lista). onClose(): cerrar.

const n = (v) => (v ?? 0).toLocaleString('es-CO')
const POLL_MS = 1000

function CensusSwitchDialog({ mode, campaign, onChanged, onClose }) {
  const id = useId()
  const [step, setStep] = useState('ask') // ask | working | done
  const [error, setError] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: 0, state: null })
  const [result, setResult] = useState(null)
  // Si la ventana sigue abierta (para no seguir preguntando ni pintar después de cerrarla). Se
  // prende al montarse: en desarrollo React la monta, la desmonta y la vuelve a montar.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Devolver espera la respuesta del servidor (el cruce): mientras tanto no se cierra
  const locked = mode === 'on' && step === 'working'
  function close() {
    if (locked) return
    onClose()
  }
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !locked) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked, onClose])

  async function watchOff() {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      if (!alive.current) return
      let data
      try {
        data = (await api.get(`/platform/census/campaigns/${campaign.id}/off`)).data
      } catch {
        continue // sin señal un momento: se vuelve a preguntar
      }
      if (!alive.current) return
      setProgress(data)
      if (data.state !== 'running') {
        setStep('done')
        onChanged()
        return
      }
    }
  }

  async function confirm() {
    setError('')
    setStep('working')
    try {
      if (mode === 'off') {
        const { data } = await api.post(`/platform/census/campaigns/${campaign.id}/off`)
        if (!alive.current) return
        setProgress({ done: 0, total: data.total, state: 'running' })
        onChanged()
        watchOff()
      } else {
        const { data } = await api.post(`/platform/census/campaigns/${campaign.id}/on`)
        if (!alive.current) return
        setResult(data)
        setStep('done')
        onChanged()
      }
    } catch (err) {
      if (!alive.current) return
      setError(err?.response?.data?.message || 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      setStep('ask')
    }
  }

  const affiliates = campaign.total ?? 0
  // Ya estaba sin censo: termina de quitar lo que quedó (un servidor que se cayó a mitad)
  const resume = campaign.censusEnabled === false
  const leftToClear = (campaign.found ?? 0) + (campaign.notFound ?? 0)
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 100

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70] p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="bg-surface rounded-card p-5 max-w-md w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {mode === 'off' && step === 'ask' && (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              {resume ? `¿Terminar de quitarle el censo a ${campaign.name}?` : `¿Quitarle el censo a ${campaign.name}?`}
            </p>
            <p className="text-sm text-ink-2 mt-1.5">
              {resume ? (
                <>
                  Ya está sin censo, pero <strong className="text-ink">{n(leftToClear)}</strong>{' '}
                  {leftToClear === 1 ? 'afiliado sigue' : 'afiliados siguen'} con puesto y mesa (se cortó a mitad). Se les quita igual que a
                  los demás.
                </>
              ) : affiliates > 0 ? (
                <>
                  Sus <strong className="text-ink">{n(affiliates)} afiliados</strong> quedan sin puesto, dirección ni mesa, y la campaña no
                  podrá volver a cruzar hasta que se lo devuelvas.
                </>
              ) : (
                'Todavía no tiene afiliados. Queda sin censo y no podrá cruzar hasta que se lo devuelvas.'
              )}
            </p>
            <p className="text-sm font-medium text-ink mt-3">Mientras tanto</p>
            <ul className="list-disc pl-5 text-sm text-ink-2 mt-1 space-y-1">
              <li>El Admin deja de ver «Censo electoral».</li>
              <li>El Mapa, la Distancia al puesto y los informes por puesto dicen que la campaña no tiene el cruce.</li>
              <li>Lo demás no cambia: nombres, celulares, líderes, fotos y llamadas.</li>
            </ul>
            <p className="text-[13px] text-ink-2 bg-field rounded-lg px-3 py-2 mt-3">
              Se deshace con «Devolverle el censo»: la vuelve a cruzar con el censo de ese día. Lo que ya descargaron (Excel, PDF) se queda
              con ellos.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-bad">
                {error}
              </p>
            )}
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                autoFocus
                onClick={onClose}
                className="h-11 px-4 rounded-lg border border-gray-300 text-[15px] text-ink-2 hover:bg-field"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirm}
                className="flex-1 h-11 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[15px] font-medium"
              >
                {resume ? 'Terminar de quitar' : 'Quitarle el censo'}
              </button>
            </div>
          </>
        )}

        {mode === 'off' && step === 'working' && (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              Quitando el censo…
            </p>
            <p role="status" className="text-sm text-ink-2 mt-1.5">
              {campaign.name}: van <strong className="text-ink">{n(progress.done)}</strong> de {n(progress.total)} afiliados.
            </p>
            <div className="h-2.5 rounded-full bg-hairline overflow-hidden mt-3" aria-hidden="true">
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-[13px] text-ink-2 mt-3">Puedes cerrar esta ventana: sigue sola y la lista dice cómo va.</p>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className="mt-5 w-full h-11 px-4 rounded-lg border border-gray-300 text-[15px] text-ink-2 hover:bg-field"
            >
              Cerrar
            </button>
          </>
        )}

        {mode === 'off' && step === 'done' && (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              {progress.state === 'done' ? 'Listo' : 'No terminó'}
            </p>
            <p role="status" className="text-sm text-ink-2 mt-1.5">
              {progress.state === 'done'
                ? `${campaign.name} ya no tiene censo. ${n(progress.done)} ${progress.done === 1 ? 'afiliado quedó' : 'afiliados quedaron'} sin cruzar.`
                : `Se cortó cuando iban ${n(progress.done)} de ${n(progress.total)}. ${campaign.name} ya está sin censo: toca «Terminar de quitar» en su fila para seguir.`}
            </p>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className="mt-5 w-full h-11 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-[15px] font-medium"
            >
              Entendido
            </button>
          </>
        )}

        {mode === 'on' && step !== 'done' && (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              ¿Devolverle el censo a {campaign.name}?
            </p>
            <p className="text-sm text-ink-2 mt-1.5">
              La campaña vuelve a tener «Censo electoral» y se cruza de una vez con el censo de hoy
              {affiliates > 0 ? (
                <>
                  : sus <strong className="text-ink">{n(affiliates)} afiliados</strong> quedan con su puesto, dirección y mesa.
                </>
              ) : (
                '.'
              )}
            </p>
            <p className="text-[13px] text-ink-2 bg-field rounded-lg px-3 py-2 mt-3">
              Los registros a mano del censo (las cédulas que el censo no traía) se aplican igual que en cualquier cruce.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-bad">
                {error}
              </p>
            )}
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                autoFocus
                disabled={step === 'working'}
                onClick={onClose}
                className="h-11 px-4 rounded-lg border border-gray-300 text-[15px] text-ink-2 hover:bg-field disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={step === 'working'}
                onClick={confirm}
                className="flex-1 h-11 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-[15px] font-medium disabled:opacity-50"
              >
                {step === 'working' ? 'Cruzando…' : 'Devolverle el censo y cruzar'}
              </button>
            </div>
          </>
        )}

        {mode === 'on' && step === 'done' && result && (
          <>
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              Listo: {campaign.name} tiene el censo otra vez
            </p>
            {result.crossed ? (
              <>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div className="rounded-lg bg-green-50 px-4 py-3">
                    <p className="text-[22px] font-semibold text-green-800 tabular-nums">{n(result.found)}</p>
                    <p className="text-[13px] text-ink-2">en censo</p>
                  </div>
                  <div className="rounded-lg bg-red-50 px-4 py-3">
                    <p className="text-[22px] font-semibold text-red-700 tabular-nums">{n(result.notFound)}</p>
                    <p className="text-[13px] text-ink-2">no encontrados</p>
                  </div>
                </div>
                <p role="status" className="text-[13px] text-ink-2 mt-3">
                  Su Admin ya ve «Censo electoral» y puede volver a cruzar cuando quiera.
                </p>
              </>
            ) : (
              <p role="status" className="text-sm text-ink-2 mt-1.5">
                Pero no se pudo cruzar: {result.error}. Cuando lo arregles, dale a «Cruzar solo esta».
              </p>
            )}
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className="mt-5 w-full h-11 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-[15px] font-medium"
            >
              Entendido
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

export default CensusSwitchDialog
