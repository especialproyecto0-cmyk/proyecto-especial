import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { isOnline } from '../utils/accountStatus.js'
import { initials, whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Super Admin › Campañas: los usuarios de digitación de cada campaña. Aquí
// manda el Super Admin, sin depender del Edil o Concejal: si puede
// solicitarlos, cuántos puede crear, y suspender o quitar a cualquiera (lo
// que digitó se queda en la base de la campaña). Ver DigitizersService.
function PlatformCampaignDigitizers({ campaign: c, onChanged }) {
  const [enabled, setEnabled] = useState(c.digitizerRequestsEnabled !== false)
  const [quota, setQuota] = useState(c.digitizerQuota ?? 0)
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  // Si la campaña cambia desde afuera (se recargó la lista), se toma lo nuevo
  const [seen, setSeen] = useState({ enabled: c.digitizerRequestsEnabled, quota: c.digitizerQuota })
  if (seen.enabled !== c.digitizerRequestsEnabled || seen.quota !== c.digitizerQuota) {
    setSeen({ enabled: c.digitizerRequestsEnabled, quota: c.digitizerQuota })
    setEnabled(c.digitizerRequestsEnabled !== false)
    setQuota(c.digitizerQuota ?? 0)
  }

  // La lista solo se pide si la campaña tiene alguno
  const hasAny = (c.digitizers ?? 0) > 0
  const load = useCallback(() => {
    api
      .get(`/platform/campaigns/${c.id}/digitizers`)
      .then((res) => setList(res.data.digitizers))
      .catch(() => setList([]))
  }, [c.id])
  useEffect(() => {
    if (hasAny) load()
  }, [hasAny, c.digitizers, load])

  const shown = hasAny ? (list ?? []) : []
  const used = hasAny && list ? list.length : (c.digitizers ?? 0)
  const left = Math.max(0, quota - used)

  async function run(kind, request, after) {
    setBusy(kind)
    setError('')
    try {
      await request()
      after?.()
      onChanged()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar el cambio')
      return false
    } finally {
      setBusy('')
    }
    return true
  }

  async function toggle() {
    const next = !enabled
    setEnabled(next)
    const ok = await run('enabled', () => api.patch(`/platform/campaigns/${c.id}/digitizer-requests`, { enabled: next }))
    if (!ok) setEnabled(!next)
  }

  async function step(delta) {
    const next = quota + delta
    if (next < used || next < 0) return
    setQuota(next)
    const ok = await run('quota', () => api.patch(`/platform/campaigns/${c.id}/digitizer-quota`, { quota: next }))
    if (!ok) setQuota(quota)
  }

  async function toggleSuspend(d) {
    const name = titleCaseName(d.name)
    if (!d.suspended) {
      const yes = await confirm({
        title: `¿Suspender a ${name}?`,
        message: 'No podrá entrar hasta que lo reactives. Lo que digitó se queda.',
        confirmLabel: 'Suspender',
      })
      if (!yes) return
    }
    const action = d.suspended ? 'reactivate' : 'suspend'
    await run(
      `s-${d.personCedula}`,
      () => api.post(`/platform/campaigns/${c.id}/digitizers/${encodeURIComponent(d.personCedula)}/${action}`),
      load,
    )
  }

  async function remove(d) {
    const name = titleCaseName(d.name)
    const digitized = d.total === 1 ? '1 persona' : `${d.total.toLocaleString('es-CO')} personas`
    const yes = await confirm({
      title: `¿Quitar a ${name}?`,
      message: `No podrá volver a entrar y se libera un cupo. Lo que digitó (${digitized}) se queda en la base de «${c.name}», con su nombre.`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (!yes) return
    await run(`r-${d.personCedula}`, () => api.delete(`/platform/campaigns/${c.id}/digitizers/${encodeURIComponent(d.personCedula)}`), load)
  }

  const stepButton = 'w-9 h-9 text-lg text-purple-600 hover:bg-gray-50 disabled:text-gray-300 disabled:hover:bg-transparent'
  return (
    <section aria-label={`Usuarios de digitación de ${c.name}`} className="mt-3 border-t border-gray-100 pt-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Usuarios de digitación</p>

      <div className="flex items-center gap-3 py-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-800">Puede solicitarlos</p>
          <p className="text-xs text-gray-500">
            {enabled ? 'Ve la invitación en Cargas › Manual y puede pedir' : 'Apagado: no ve la invitación ni puede pedir'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Puede solicitar usuarios de digitación"
          onClick={toggle}
          disabled={busy === 'enabled'}
          className={`relative w-11 h-[26px] shrink-0 rounded-full transition-colors disabled:opacity-60 ${enabled ? 'bg-green-500' : 'bg-gray-300'}`}
        >
          <span
            className={`absolute top-[2px] w-[22px] h-[22px] rounded-full bg-white shadow transition-all ${enabled ? 'left-[20px]' : 'left-[2px]'}`}
          />
        </button>
      </div>

      <div className="flex items-center gap-3 py-2 border-t border-gray-50">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-800">Puede crear</p>
          <p className="text-xs text-gray-500">
            {used === 1 ? '1 creado' : `${used} creados`} ·{' '}
            {left === 0 ? 'sin cupo libre' : left === 1 ? 'le queda 1' : `le quedan ${left}`}
          </p>
        </div>
        <div className="inline-flex items-center rounded-lg border border-gray-300 overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={busy === 'quota' || quota <= used}
            aria-label="Uno menos"
            title={quota <= used && used > 0 ? 'Para bajar el cupo, primero quita a alguno' : undefined}
            className={stepButton}
          >
            −
          </button>
          <span
            className="w-10 text-center text-sm font-semibold text-gray-800 border-x border-gray-300 leading-9"
            aria-label="Usuarios permitidos"
          >
            {quota}
          </span>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={busy === 'quota' || quota >= 999}
            aria-label="Uno más"
            className={stepButton}
          >
            +
          </button>
        </div>
      </div>

      {shown.length > 0 && (
        <ul className="space-y-1.5 mt-1">
          {shown.map((d) => (
            <DigitizerRow
              key={d.personCedula}
              digitizer={d}
              busy={busy === `s-${d.personCedula}` || busy === `r-${d.personCedula}`}
              onToggleSuspend={() => toggleSuspend(d)}
              onRemove={() => remove(d)}
            />
          ))}
        </ul>
      )}
      {error && (
        <p className="text-xs text-red-600 mt-2" role="alert">
          {error}
        </p>
      )}
      {confirmDialog}
    </section>
  )
}

function DigitizerRow({ digitizer: d, busy, onToggleSuspend, onRemove }) {
  const online = isOnline(d)
  const state = d.suspended
    ? 'suspendido'
    : online
      ? '● en línea'
      : d.lastSeenAt
        ? `entró ${whenText(d.lastSeenAt)}`
        : 'todavía no ha entrado'
  const button = 'h-8 px-3 rounded-lg border text-xs font-semibold disabled:opacity-50'
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-gray-50 px-3 py-2.5">
      <span
        aria-hidden="true"
        className={`w-8 h-8 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${d.suspended ? 'bg-gray-200 text-gray-500' : 'bg-green-100 text-green-800'}`}
      >
        {initials(d.name)}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-800 break-words">{titleCaseName(d.name)}</p>
        <p className="text-xs text-gray-500">
          <span className="font-mono">{d.username}</span> ·{' '}
          <span className={d.suspended ? 'text-red-600' : online ? 'text-green-700' : ''}>{state}</span> · {d.today.toLocaleString('es-CO')}{' '}
          hoy · {d.total.toLocaleString('es-CO')} en total
        </p>
      </div>
      <div className="flex gap-2 w-full pl-11 sm:w-auto sm:pl-0">
        <button
          type="button"
          onClick={onToggleSuspend}
          disabled={busy}
          className={`${button} border-gray-300 bg-white text-gray-800 hover:bg-gray-100`}
        >
          {d.suspended ? 'Reactivar' : 'Suspender'}
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          className={`${button} border-red-200 bg-white text-red-700 hover:bg-red-50`}
        >
          Quitar
        </button>
      </div>
    </li>
  )
}

export default PlatformCampaignDigitizers
