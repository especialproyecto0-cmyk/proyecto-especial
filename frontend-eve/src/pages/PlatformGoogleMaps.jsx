import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { sinceText } from '../utils/sinceText.js'
import { usdText } from '../utils/walkDistance.js'
import { inputClass, primaryButton, secondaryButton } from './transportUi.jsx'

// Super Admin › Google Maps (docs/contexto.md, punto 44): cómo se gasta Google
// (solo lo gratis del mes o con un tope en dólares), lo usado este mes, qué
// campañas pueden usarlo y si miden cada noche, y lo que se calculó. Lo cuenta
// el servidor (google-usage.service.ts) y nunca deja pasar de aquí.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const monthText = (month) => {
  const [y, m] = String(month ?? '').split('-')
  return MONTHS[Number(m) - 1] ? `${MONTHS[Number(m) - 1]} de ${y}` : ''
}
const KIND_TEXT = { manual: 'Distancia a pie', nightly: 'Cada noche', places: 'Puestos', pedagogy: 'Pedagogía', test: 'Probar Google' }

function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-accent' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`}
      />
    </button>
  )
}

// Una barra de lo usado: verde mientras sea gratis, ámbar cuando pasa de lo gratis
function UsageBar({ label, used, free, price }) {
  const over = Math.max(0, used - free)
  // Lo poquito usado se ve igual (mínimo una rayita)
  const pctDone = free && used > 0 ? Math.max(1, Math.min(100, Math.round((Math.min(used, free) / free) * 100))) : 0
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[14px]">
        <b>{label}</b>
        <span className="text-ink-2">
          {n(used)} de {n(free)} gratis
          {over > 0 && (
            <b className="text-[#8A4B00]">
              {' '}
              · {n(over)} pagados ({usdText((over * price) / 1000)})
            </b>
          )}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={free}
        aria-valuenow={Math.min(used, free)}
        className="h-2.5 overflow-hidden rounded-full bg-field"
      >
        <span className={`block h-full ${over > 0 ? 'bg-warn' : 'bg-ok'}`} style={{ width: `${pctDone}%` }} />
      </div>
      <p className="text-[12px] text-ink-2">{used >= free ? 'Ya se acabó lo gratis de este mes.' : `Quedan ${n(free - used)} gratis.`}</p>
    </div>
  )
}

export default function PlatformGoogleMaps() {
  const [data, setData] = useState(null)
  const [mode, setMode] = useState('free')
  const [budget, setBudget] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyCampaign, setBusyCampaign] = useState(null)
  const [testing, setTesting] = useState(false)
  const [check, setCheck] = useState(null)
  const [confirm, confirmDialog] = useConfirm()

  const show = useCallback((d) => {
    setData(d)
    setMode(d.mode)
    setBudget(d.budgetUsd ? String(d.budgetUsd) : '')
  }, [])
  const load = useCallback(
    () =>
      api
        .get('/platform/google')
        .then((r) => show(r.data))
        .catch((err) => showError('No se pudo cargar Google Maps', err)),
    [show],
  )
  useEffect(() => {
    load()
  }, [load])

  // «Probar Google»: una consulta de cada servicio; dice cuál funciona y qué hacer si no
  async function test() {
    setTesting(true)
    try {
      const r = await api.post('/platform/google/test')
      setCheck(r.data)
      await load()
    } catch (err) {
      showError('No se pudo probar Google', err)
    } finally {
      setTesting(false)
    }
  }

  const budgetNumber = Number(budget)
  const budgetOk = mode === 'free' || (budget.trim() !== '' && Number.isFinite(budgetNumber) && budgetNumber >= 0 && budgetNumber <= 100000)
  const changed = data && (mode !== data.mode || (mode === 'budget' && budgetNumber !== data.budgetUsd))

  async function save() {
    if (!budgetOk || saving) return
    if (mode === 'budget' && data.mode === 'free') {
      const ok = await confirm({
        title: `Permitir gastar hasta ${usdText(budgetNumber)} al mes`,
        message:
          'Cuando se acabe lo gratis del mes, Google empieza a cobrar a la cuenta de la tarjeta, hasta ese tope. Cada «Calcular» dice antes cuánto cuesta.',
        confirmLabel: 'Sí, con tope',
      })
      if (!ok) return
    }
    setSaving(true)
    try {
      const r = await api.patch('/platform/google', mode === 'budget' ? { mode, budgetUsd: budgetNumber } : { mode })
      show(r.data)
      showSuccess(mode === 'free' ? 'Desde ya, solo lo gratis de cada mes.' : `Desde ya, con tope de ${usdText(budgetNumber)} al mes.`)
    } catch (err) {
      showError('No se pudo guardar', err)
    } finally {
      setSaving(false)
    }
  }

  async function saveCampaign(c, change) {
    setBusyCampaign(c.id)
    try {
      const r = await api.patch(`/platform/google/campaigns/${c.id}`, change)
      show(r.data)
    } catch (err) {
      showError('No se pudo cambiar', err)
    } finally {
      setBusyCampaign(null)
    }
  }

  if (!data) return <p className="text-[14px] text-ink-2">Cargando…</p>
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[18px] font-semibold text-ink">Google Maps</h2>
        <p className="text-[13px] text-ink-2">
          Lo usan las campañas para ubicar las casas y medir el camino a pie hasta el puesto. Es una sola cuenta para toda la plataforma.
        </p>
      </div>

      <section aria-label="Probar Google" className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-[1_1_320px]">
            <h3 className="text-[15px] font-semibold">Probar Google</h3>
            <p className="text-[13px] text-ink-2">
              Hace una consulta de cada servicio (ubicar y medir el camino a pie) y dice cuál funciona y qué hacer si no. Usa 2 de las
              gratis del mes y no lleva datos de nadie.
            </p>
          </div>
          <button type="button" onClick={test} disabled={testing} className={secondaryButton}>
            {testing ? 'Probando…' : 'Probar Google'}
          </button>
        </div>
        {check && (
          <ul aria-label="Resultado de la prueba" className="space-y-2">
            {check.lines.map((l) => (
              <li
                key={l.service}
                className={`rounded-card-sm px-3.5 py-2.5 text-[14px] ${l.ok ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}
              >
                <b className="block">
                  {l.name}: {l.ok ? 'funciona' : 'no funciona'}
                </b>
                {l.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Cómo se gasta" className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <h3 className="text-[15px] font-semibold">Cómo se gasta</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            {
              id: 'free',
              title: 'Solo lo gratis',
              text: `Google da ${n(data.free.geocode)} casas y ${n(data.free.route)} caminos al mes sin cobrar. Cuando se acaban, se detiene y sigue el 1.º del mes siguiente. Nunca se cobra.`,
            },
            {
              id: 'budget',
              title: 'Con un tope en dólares',
              text: `Pasa de lo gratis: cada 1.000 de más cuestan unos ${usdText(data.price)}. Al llegar al tope del mes se detiene.`,
            },
          ].map((o) => (
            <label
              key={o.id}
              className={`flex cursor-pointer gap-3 rounded-card-sm border p-3 ${mode === o.id ? 'border-accent bg-accent/5' : 'border-hairline'}`}
            >
              <input
                type="radio"
                name="google-mode"
                value={o.id}
                checked={mode === o.id}
                onChange={() => setMode(o.id)}
                className="mt-1 h-4 w-4 accent-accent"
              />
              <span className="min-w-0">
                <b className="block text-[14px]">{o.title}</b>
                <span className="text-[13px] text-ink-2">{o.text}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === 'budget' && (
          <label className="flex max-w-xs flex-col gap-1 text-[13px] text-ink-2">
            Tope del mes, en dólares
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100000}
              step={10}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Ej.: 200"
              className={inputClass}
            />
            {!budgetOk && <span className="text-bad">Escribe un valor entre 0 y 100.000.</span>}
          </label>
        )}
        {changed && (
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => show(data)} className={secondaryButton}>
              Deshacer
            </button>
            <button type="button" onClick={save} disabled={!budgetOk || saving} className={primaryButton}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        )}
      </section>

      <section aria-label="Este mes" className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold">Este mes · {monthText(data.month)}</h3>
          <span className="text-[14px]">
            Gastado: <b>{usdText(data.spentUsd)}</b>
            {data.mode === 'budget' && <span className="text-ink-2"> de {usdText(data.budgetUsd)}</span>}
          </span>
        </div>
        <UsageBar label="Casas ubicadas" used={data.used.geocode} free={data.free.geocode} price={data.price} />
        <UsageBar label="Caminos medidos a pie" used={data.used.route} free={data.free.route} price={data.price} />
        <p className="text-[12px] text-ink-2">
          Es el precio de lista de Google; la cuenta real llega en la factura de Google Cloud y puede variar un poco.
        </p>
      </section>

      <section aria-label="Campañas" className="space-y-2 rounded-card bg-surface p-4 shadow-card-sm">
        <h3 className="text-[15px] font-semibold">Campañas</h3>
        <p className="text-[13px] text-ink-2">
          Apagada: esa campaña no puede calcular con Google (lo ya medido se sigue viendo). Cada noche: a las 2 a. m. mide solo lo nuevo y
          lo que cambió.
        </p>
        {data.campaigns.length === 0 ? (
          <p className="text-[14px] text-ink-2">Todavía no hay campañas.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {data.campaigns.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-[1_1_220px]">
                  <b className="block text-[14px]">{c.name}</b>
                  <span className="text-[12px] text-ink-2">
                    {n(c.measured)} medidos · este mes {n(c.geocodes)} casas y {n(c.routes)} caminos
                    {Number(c.costUsd) > 0 && ` · ${usdText(Number(c.costUsd))}`}
                  </span>
                </div>
                <span className="flex items-center gap-2 text-[13px]">
                  <Switch
                    checked={c.enabled}
                    disabled={busyCampaign === c.id}
                    label={`Google Maps para ${c.name}`}
                    onChange={(v) => saveCampaign(c, { enabled: v })}
                  />
                  Google Maps
                </span>
                <span className="flex items-center gap-2 text-[13px]">
                  <Switch
                    checked={c.nightly}
                    disabled={busyCampaign === c.id || !c.enabled}
                    label={`Cada noche para ${c.name}`}
                    onChange={(v) => saveCampaign(c, { nightly: v })}
                  />
                  Cada noche
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Lo que se calculó" className="space-y-2 rounded-card bg-surface p-4 shadow-card-sm">
        <h3 className="text-[15px] font-semibold">Lo que se calculó</h3>
        {data.runs.length === 0 ? (
          <p className="text-[14px] text-ink-2">Todavía nada.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {data.runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-[13px]">
                <span className="w-full text-ink-2 sm:w-40">{sinceText(r.at)}</span>
                <span className="min-w-0 flex-[1_1_240px]">
                  <b>{r.campaign ?? 'Sin campaña'}</b> · {KIND_TEXT[r.kind] ?? r.kind} · {r.who}
                  <span className="block text-ink-2">{r.what}</span>
                </span>
                <span className="whitespace-nowrap text-ink-2">
                  {n(r.geocodes)} casas · {n(r.routes)} caminos · {usdText(Number(r.costUsd))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {confirmDialog}
    </div>
  )
}
