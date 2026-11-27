import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { number, ofText, restoreRows } from '../utils/backupList.js'

// Restaurar un respaldo, por pasos: 1. qué traer (con lo que vuelve y lo que
// se pierde, comparado con hoy), 2. confirmar escribiendo RESTAURAR, 3. listo.
const STEPS = ['Qué traer', 'Confirmar', 'Listo']
const TONE = { gain: 'text-green-700 font-medium', lose: 'text-red-700 font-medium', same: 'text-gray-500' }

function BackupRestoreSheet({ backup, preloaded, now, onClose, onRestored }) {
  const [info, setInfo] = useState(preloaded)
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState(() => new Set(preloaded?.campaigns.map((c) => c.id) ?? []))
  const [shared, setShared] = useState(preloaded?.header.scope === 'all')
  const [step, setStep] = useState(1)
  const [confirm, setConfirm] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (preloaded) return
    let cancelled = false
    api
      .get(`/platform/backups/${backup.id}`)
      .then((res) => {
        if (cancelled) return
        // Por defecto: todas las campañas del respaldo, y lo compartido si es uno completo
        setInfo(res.data)
        setSelected(new Set(res.data.campaigns.map((c) => c.id)))
        setShared(res.data.header.scope === 'all')
      })
      .catch((err) => !cancelled && setLoadError(err.response?.data?.message ?? 'No se pudo abrir el respaldo'))
    return () => {
      cancelled = true
    }
  }, [backup.id, preloaded])

  async function restore(e) {
    e.preventDefault()
    setRestoring(true)
    setError('')
    try {
      const res = await api.post(`/platform/backups/${backup.id}/restore`, {
        campaignIds: [...selected],
        includeShared: shared,
        confirm,
      })
      setResult(res.data)
      setStep(3)
      onRestored()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo restaurar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setRestoring(false)
    }
  }

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const sharedRows = info ? info.shared.reduce((s, t) => s + t.rows, 0) : 0
  const chosen = info ? info.campaigns.filter((c) => selected.has(c.id)) : []
  const nothing = chosen.length === 0 && !(shared && sharedRows > 0)

  return (
    <Sheet
      title={`Restaurar el respaldo ${ofText(backup.createdAt, now)}`}
      subtitle={backup.uploaded ? 'Subido desde el computador' : undefined}
      onClose={restoring ? () => {} : onClose}
      wide
    >
      <ol className="flex flex-wrap gap-x-2 text-sm text-gray-500 mb-4" aria-label="Pasos">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? 'step' : undefined}
            className={step === i + 1 ? 'font-semibold text-gray-900' : ''}
          >
            {i > 0 && <span aria-hidden="true">· </span>}
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {loadError && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 rounded px-3 py-2">
          {loadError}
        </p>
      )}
      {!info && !loadError && <p className="text-sm text-gray-500">Abriendo el respaldo…</p>}

      {info && step === 1 && (
        <>
          <p className="text-sm text-gray-600">Marca qué quieres traer de vuelta. Así está en el respaldo y así está hoy:</p>
          <div className="mt-3 space-y-3">
            {info.campaigns.map((c) => (
              <CampaignCompare key={c.id} campaign={c} checked={selected.has(c.id)} onToggle={() => toggle(c.id)} />
            ))}
            {sharedRows > 0 && (
              <label className="flex items-start gap-3 rounded-lg border border-gray-200 p-3 cursor-pointer">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="mt-1 w-4 h-4" />
                <span className="text-sm">
                  <span className="font-semibold text-gray-900">Lo compartido</span>
                  <span className="block text-xs text-gray-600 mt-0.5">
                    Puestos de votación, registros del censo hechos a mano y barrios ({number(sharedRows)}). Solo se agregan los que falten;
                    no se borra nada.
                  </span>
                </span>
              </label>
            )}
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Se compara cuántos hay. Todo lo que se hizo después del respaldo en las campañas marcadas se pierde, aunque los números den
            igual. Lo de entrar se queda como está hoy: las contraseñas, las cuentas suspendidas y el código de seguridad. Las cuentas que
            hoy no están vuelven suspendidas; si deben seguir, el Admin las reactiva en Credenciales.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-full border border-gray-300 text-sm font-medium text-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={nothing}
              onClick={() => setStep(2)}
              className="flex-1 h-11 rounded-full bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
            >
              Siguiente: confirmar
            </button>
          </div>
        </>
      )}

      {info && step === 2 && (
        <form onSubmit={restore}>
          <p className="text-sm text-gray-700">Va a quedar como en el respaldo {ofText(info.header.createdAt, now)}:</p>
          <ul className="mt-2 space-y-1 text-sm text-gray-900 list-disc pl-5">
            {chosen.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{c.name}</span>
                {!c.current && <span className="text-blue-700"> (se vuelve a crear)</span>}
              </li>
            ))}
            {shared && sharedRows > 0 && <li>Lo compartido (solo se agregan los que falten)</li>}
          </ul>
          <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
            Lo que hoy tienen se <strong>reemplaza</strong> por lo del respaldo. Antes se guarda un respaldo de cómo está ahora, por si te
            equivocaste.
          </div>
          <label htmlFor="restore-confirm" className="block mt-4 text-sm text-gray-700">
            Escribe <span className="font-mono font-semibold">RESTAURAR</span> para confirmar:
          </label>
          <input
            id="restore-confirm"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            disabled={restoring}
            className="mt-1 w-full h-11 border border-gray-300 rounded-lg px-3 text-base"
          />
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {restoring && (
            <p className="mt-2 text-sm text-gray-600">Restaurando… con muchos datos puede tardar unos minutos. No cierres la página.</p>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={restoring}
              onClick={() => {
                setStep(1)
                setError('')
              }}
              className="flex-1 h-11 rounded-full border border-gray-300 text-sm font-medium text-gray-700 disabled:opacity-50"
            >
              ← Atrás
            </button>
            <button
              type="submit"
              disabled={restoring || confirm.trim().toUpperCase() !== 'RESTAURAR'}
              className="flex-1 h-11 rounded-full bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
            >
              {restoring ? 'Restaurando…' : 'Restaurar'}
            </button>
          </div>
        </form>
      )}

      {info && step === 3 && result && (
        <>
          <div role="status" className="rounded-lg bg-green-50 border border-green-200 p-3 text-sm text-green-900">
            <p className="font-semibold">✅ Listo: quedó restaurado</p>
            <ul className="mt-1 space-y-0.5">
              {result.campaigns.map((c) => (
                <li key={c.id}>
                  {info.campaigns.find((x) => x.id === c.id)?.name}: {number(c.rows)} filas
                  {result.created.includes(c.id) ? ' (se volvió a crear; si quedó suspendida, reactívala en Campañas)' : ''}
                  {c.foreignPhotos > 0 &&
                    (c.foreignPhotos === 1
                      ? ' · 1 foto era de otra campaña y no se restauró'
                      : ` · ${number(c.foreignPhotos)} fotos eran de otra campaña y no se restauraron`)}
                </li>
              ))}
              {result.sharedInserted > 0 && <li>Lo compartido: {number(result.sharedInserted)} que faltaban</li>}
            </ul>
          </div>
          {result.safetyBackupId && (
            <p className="mt-3 text-sm text-gray-600">
              Antes de restaurar se guardó un respaldo de cómo estaba; queda de primero en la lista («Antes de: Restaurar…»).
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="mt-4 w-full h-11 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700"
          >
            Listo
          </button>
        </>
      )}
    </Sheet>
  )
}

// Una campaña del respaldo: marcarla, y la tablita de qué vuelve y qué se pierde
function CampaignCompare({ campaign: c, checked, onToggle }) {
  const rows = restoreRows(c)
  return (
    <div className={`rounded-lg border p-3 ${checked ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200'}`}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={checked} onChange={onToggle} className="mt-1 w-4 h-4" />
        <span className="min-w-0 text-sm">
          <span className="font-semibold text-gray-900">{c.name}</span>
          {c.current && c.current.name !== c.name && <span className="block text-xs text-gray-500">Hoy se llama «{c.current.name}»</span>}
          {!c.current && <span className="block text-xs text-blue-700">Hoy no existe: se vuelve a crear con todo lo del respaldo.</span>}
        </span>
      </label>
      <table className={`mt-2 w-full table-fixed text-xs sm:text-sm ${checked ? '' : 'opacity-50'}`}>
        <thead>
          <tr className="text-left text-gray-500">
            <th scope="col" className="w-[30%] font-normal py-1">
              <span className="sr-only">Qué</span>
            </th>
            <th scope="col" className="w-[22%] font-normal py-1 text-right pr-2">
              En el respaldo
            </th>
            <th scope="col" className="w-[16%] font-normal py-1 text-right pr-2">
              Hoy
            </th>
            <th scope="col" className="font-normal py-1 pl-1">
              Qué pasa
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-gray-100">
              <th scope="row" className="font-normal text-left text-gray-700 py-1">
                {r.label}
              </th>
              <td className="text-right tabular-nums py-1 pr-2">{number(r.backup)}</td>
              <td className="text-right tabular-nums py-1 pr-2">{r.now === null ? '—' : number(r.now)}</td>
              <td className={`py-1 pl-1 ${checked ? TONE[r.change.tone] : 'text-gray-500'}`}>{r.change.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default BackupRestoreSheet
