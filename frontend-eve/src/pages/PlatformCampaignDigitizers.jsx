import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { isOnline } from '../utils/accountStatus.js'
import { initials, whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Super Admin › Digitación: una campaña en una fila corta (cuántos usuarios
// tiene, cuánto digitaron hoy y si puede solicitarlos). Al abrirla: el cupo
// con − y + y sus usuarios con Suspender y Quitar. Aquí manda el Super Admin,
// sin depender del Edil o Concejal; lo que digitaron se queda en la base de
// la campaña. También si la campaña puede usar el modo planilla (lo digitado
// queda en planillas que el Admin revisa antes de que entre a la base).
// Ver DigitizersService y DigitizerSheetsService.
// campaign: { id, name, type, quota, requestsEnabled, sheetsEnabled, digitizers, today }

const TYPE_PILL = { edil: ['Edil', 'bg-blue-100 text-blue-700'], concejal: ['Concejal', 'bg-purple-100 text-purple-700'] }
const n = (v) => Number(v ?? 0).toLocaleString('es-CO')
const users = (v) => `${n(v)} ${v === 1 ? 'usuario' : 'usuarios'}`

function CampaignDigitizationRow({ campaign: c, open, onToggleOpen, onChanged, rowRef }) {
  const [enabled, setEnabled] = useState(c.requestsEnabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [seen, setSeen] = useState(c.requestsEnabled)
  if (seen !== c.requestsEnabled) {
    setSeen(c.requestsEnabled)
    setEnabled(c.requestsEnabled)
  }

  async function toggle() {
    const next = !enabled
    setEnabled(next)
    setBusy(true)
    setError('')
    try {
      await api.patch(`/platform/campaigns/${c.id}/digitizer-requests`, { enabled: next })
      onChanged()
    } catch (err) {
      setEnabled(!next)
      setError(err.response?.data?.message ?? 'No se pudo guardar el cambio')
    } finally {
      setBusy(false)
    }
  }

  const [typeLabel, typeClass] = TYPE_PILL[c.type] ?? [c.type, 'bg-gray-100 text-gray-600']
  return (
    <li ref={rowRef} aria-label={`Digitación de ${c.name}`} className="border-b border-gray-100 last:border-0">
      <div className={`flex items-center gap-3 px-3 py-3 ${open ? 'bg-gray-50' : ''}`}>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          className="flex-1 min-w-0 text-left sm:flex sm:items-center sm:gap-4"
        >
          <span className="block sm:flex-1 min-w-0">
            <span className="font-medium text-gray-800 break-words">{c.name}</span>{' '}
            <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${typeClass}`}>{typeLabel}</span>
            {c.active === false && <span className="ml-1 text-xs text-red-600">suspendida</span>}
            {c.sheetsEnabled && (
              <span className="ml-1 text-xs px-2 py-0.5 rounded-full whitespace-nowrap bg-amber-100 text-amber-800">📋 Planilla</span>
            )}
          </span>
          <span className="block text-xs text-gray-500 sm:hidden">
            {n(c.digitizers)} de {users(c.quota)} · {n(c.today)} hoy
          </span>
          <span className="hidden sm:block w-32 text-sm text-gray-700">
            <b>{n(c.digitizers)}</b> de {n(c.quota)}
          </span>
          <span className="hidden sm:block w-20 text-sm text-gray-700">{c.today ? n(c.today) : '—'}</span>
        </button>
        <span className="sm:w-36 flex sm:justify-start">
          <Switch checked={enabled} disabled={busy} onChange={toggle} label={`${c.name}: puede solicitar usuarios de digitación`} />
        </span>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={open ? `Cerrar ${c.name}` : `Abrir ${c.name}`}
          className="w-8 h-8 shrink-0 rounded-full text-gray-500 hover:bg-gray-100"
        >
          {open ? '▾' : '▸'}
        </button>
      </div>
      {error && (
        <p className="px-3 pb-2 text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      {open && <CampaignDetail campaign={c} onChanged={onChanged} />}
    </li>
  )
}

// Abierta: el cupo y sus usuarios (se piden al abrirla)
function CampaignDetail({ campaign: c, onChanged }) {
  const [quota, setQuota] = useState(c.quota)
  const [seenQuota, setSeenQuota] = useState(c.quota)
  if (seenQuota !== c.quota) {
    setSeenQuota(c.quota)
    setQuota(c.quota)
  }
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const [sheets, setSheets] = useState(!!c.sheetsEnabled)
  const [seenSheets, setSeenSheets] = useState(!!c.sheetsEnabled)
  if (seenSheets !== !!c.sheetsEnabled) {
    setSeenSheets(!!c.sheetsEnabled)
    setSheets(!!c.sheetsEnabled)
  }
  // Cómo entra lo digitado (punto 77): al prenderlo queda en planilla; hasta que llegue la lista nueva
  // de campañas, lo que acaba de prender
  const sheetsMode = sheets && !c.sheetsEnabled ? 'sheets' : (c.mode ?? 'sheets')

  const load = useCallback(() => {
    api
      .get(`/platform/campaigns/${c.id}/digitizers`)
      .then((res) => setList(res.data.digitizers))
      .catch(() => setList([]))
  }, [c.id])
  useEffect(() => {
    load()
  }, [load])

  const used = list ? list.length : c.digitizers
  const left = Math.max(0, quota - used)

  async function run(kind, request) {
    setBusy(kind)
    setError('')
    try {
      await request()
      load()
      onChanged()
      return true
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar el cambio')
      return false
    } finally {
      setBusy('')
    }
  }

  async function step(delta) {
    const next = quota + delta
    if (next < used || next < 0) return
    setQuota(next)
    const ok = await run('quota', () => api.patch(`/platform/campaigns/${c.id}/digitizer-quota`, { quota: next }))
    if (!ok) setQuota(quota)
  }

  async function toggleSheets() {
    const next = !sheets
    setSheets(next)
    const ok = await run('sheets', () => api.patch(`/platform/campaigns/${c.id}/digitizer-sheets`, { enabled: next }))
    if (!ok) setSheets(!next)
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
    await run(`s-${d.personCedula}`, () =>
      api.post(`/platform/campaigns/${c.id}/digitizers/${encodeURIComponent(d.personCedula)}/${action}`),
    )
  }

  async function remove(d) {
    const name = titleCaseName(d.name)
    const digitized = d.total === 1 ? '1 persona' : `${n(d.total)} personas`
    const yes = await confirm({
      title: `¿Quitar a ${name}?`,
      message: `No podrá volver a entrar y se libera un cupo. Lo que digitó (${digitized}) se queda en la base de «${c.name}», con su nombre.`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (!yes) return
    await run(`r-${d.personCedula}`, () => api.delete(`/platform/campaigns/${c.id}/digitizers/${encodeURIComponent(d.personCedula)}`))
  }

  const stepButton = 'w-9 h-9 text-lg text-purple-600 hover:bg-gray-50 disabled:text-gray-300 disabled:hover:bg-transparent'
  return (
    <div className="bg-gray-50 px-3 pb-3 sm:pl-6">
      <div className="flex items-center gap-3 py-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-800">Puede crear</p>
          <p className="text-xs text-gray-500">
            {used === 1 ? '1 creado' : `${n(used)} creados`} ·{' '}
            {left === 0 ? 'sin cupo libre' : left === 1 ? 'le queda 1' : `le quedan ${n(left)}`}
          </p>
        </div>
        <div className="inline-flex items-center rounded-lg border border-gray-300 bg-white overflow-hidden shrink-0">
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

      <div className="flex items-center gap-3 py-2 border-t border-gray-200">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-800">Modo planilla</p>
          <p className="text-xs text-gray-500">
            {sheets
              ? 'Prendido: lo digitado queda en planillas que el Admin revisa antes de integrar. Para pasar a «Directo a la base», el Admin necesita el código de seguridad de la campaña.'
              : 'Apagado: todo lo que digitan entra directo a la base. Al prenderlo, la campaña queda «En planilla».'}
          </p>
          {sheets && (
            <p data-testid="sheets-mode" className="text-xs text-gray-700 mt-1 flex items-center gap-1.5">
              <span aria-hidden="true" className={`w-2 h-2 rounded-full ${sheetsMode === 'sheets' ? 'bg-green-600' : 'bg-amber-500'}`} />
              Ahora la campaña está <b>{sheetsMode === 'sheets' ? 'En planilla' : 'Directo a la base'}</b>
            </p>
          )}
        </div>
        <Switch checked={sheets} disabled={busy === 'sheets'} onChange={toggleSheets} label={`${c.name}: modo planilla`} />
      </div>

      {list === null && <p className="text-xs text-gray-500 py-1">Cargando usuarios…</p>}
      {list?.length === 0 && <p className="text-xs text-gray-500 py-1">Todavía no ha creado usuarios.</p>}
      {list?.length > 0 && (
        <ul className="space-y-1.5">
          {list.map((d) => (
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
    </div>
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
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-white border border-gray-100 px-3 py-2.5">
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
          <span className={d.suspended ? 'text-red-600' : online ? 'text-green-700' : ''}>{state}</span> · {n(d.today)} hoy · {n(d.total)}{' '}
          en total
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

function Switch({ checked, disabled, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={`relative w-11 h-[26px] shrink-0 rounded-full transition-colors disabled:opacity-60 ${checked ? 'bg-green-500' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-[2px] w-[22px] h-[22px] rounded-full bg-white shadow transition-all ${checked ? 'left-[20px]' : 'left-[2px]'}`}
      />
    </button>
  )
}

export default CampaignDigitizationRow
