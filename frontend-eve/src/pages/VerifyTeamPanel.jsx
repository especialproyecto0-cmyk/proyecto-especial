import { useState } from 'react'
import useConfirm from '../hooks/useConfirm.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { foldText } from '../utils/affiliateSearch.js'
import { whenText } from '../utils/digitizers.js'
import { Segmented, control } from './assignmentsUi.jsx'
import Sheet from './Sheet.jsx'

// Verificar otra campaña en equipo (ver backend campaign-verify/verify-rules.ts, «En equipo»): cómo va, quiénes
// verifican, cómo se reparte y los coordinadores fijos. Lo usan el admin de la campaña destino (Validación ›
// «Verificar «X»») y el Super Admin (Verificación › «Ver cómo va»). endpoints: { team(usernames, member), settings(body), assign(coordinators,
// username|null), release(username) }, cada uno devuelve una promesa; después se llama onReload.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const pct = (part, total) => (total > 0 ? Math.max(0, Math.min(100, (part / total) * 100)) : 0)
const IDLE_OPTIONS = [1, 2, 3, 5, 7]
const card = 'bg-surface rounded-card shadow-card-sm p-4'
// «Trabajando ahora» si decidió algo en los últimos 15 minutos
const WORKING_MS = 15 * 60_000

function VerifyTeamPanel({ data, onReload, endpoints, sourceName, destinationName, onGoTeam }) {
  const [confirm, confirmDialog] = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(fn, failText) {
    setBusy(true)
    setError('')
    try {
      await fn()
      await onReload()
      return true
    } catch (err) {
      setError(err.response?.data?.message || failText)
      return false
    } finally {
      setBusy(false)
    }
  }

  const manual = data.mode === 'manual'
  async function release(v) {
    const ok = await confirm({
      title: `¿Liberar el paquete de ${titleCaseName(v.name)}?`,
      message: 'Lo que le falta de ese paquete vuelve a la bolsa y se lo lleva el siguiente que pida. Lo que ya decidió se queda.',
      confirmLabel: 'Liberar',
    })
    if (ok) await run(() => endpoints.release(v.username), 'No se pudo liberar el paquete')
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <Progress data={data} sourceName={sourceName} destinationName={destinationName} />
      {error && (
        <p role="alert" className="text-[14px] text-bad bg-bad/10 rounded-card-sm px-3 py-2">
          {error}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
        <Team
          data={data}
          manual={manual}
          busy={busy}
          onToggle={(v, member) => run(() => endpoints.team([v.username], member), 'No se pudo cambiar el equipo')}
          onRelease={release}
          destinationName={destinationName}
          onGoTeam={onGoTeam}
        />
        <Distribution
          data={data}
          manual={manual}
          busy={busy}
          onSettings={(body) => run(() => endpoints.settings(body), 'No se pudo cambiar cómo se reparte')}
          onAssign={(coordinators, username) =>
            run(() => endpoints.assign(coordinators, username), 'No se pudo guardar el coordinador fijo')
          }
        />
      </div>
      <ByCoordinator data={data} />
    </div>
  )
}

function Progress({ data, sourceName, destinationName }) {
  const t = data.totals
  const approved = t.ok + t.unlisted
  const decided = approved + t.rejected + t.returned
  const workingToday = data.verifiers.filter((v) => v.today > 0)
  const today = workingToday.reduce((sum, v) => sum + v.today, 0)
  const legend = [
    ['bg-ok', 'Aprobados', approved, null],
    ['bg-bad', 'No entran', t.rejected, null],
    ['bg-warn', 'Devueltos', t.returned, `los corrige «${sourceName}» y vuelven solos`],
    ['bg-hairline', 'Por verificar', t.pending, null],
  ]
  return (
    <section aria-label="Cómo va la verificación" className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[17px] font-semibold text-ink">Cómo va</h3>
        <span className="text-[14px] text-ink-2">
          {today > 0
            ? `Hoy: ${n(today)} verificados entre ${workingToday.length === 1 ? '1 persona' : `${n(workingToday.length)} personas`}`
            : 'Hoy todavía nadie ha verificado'}
        </span>
      </div>
      <p className="text-[28px] font-bold text-ink leading-tight">
        {n(decided)}{' '}
        <span className="text-[16px] font-medium text-ink-2">
          de {n(t.total)} verificados · {Math.round(pct(decided, t.total))} %
        </span>
      </p>
      <div
        className="flex h-3 rounded-full overflow-hidden bg-hairline"
        role="img"
        aria-label={`${n(approved)} aprobados, ${n(t.rejected)} no entran, ${n(t.returned)} devueltos y ${n(t.pending)} por verificar`}
      >
        <span className="bg-ok" style={{ width: `${pct(approved, t.total)}%` }} />
        <span className="bg-bad" style={{ width: `${pct(t.rejected, t.total)}%` }} />
        <span className="bg-warn" style={{ width: `${pct(t.returned, t.total)}%` }} />
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[14px] text-ink">
        {legend.map(([tone, label, value, hint]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-sm ${tone}`} />
            {label} <strong>{n(value)}</strong>
            {hint && <span className="text-ink-2">({hint})</span>}
          </li>
        ))}
      </ul>
      <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
        <strong>
          Listos para entrar a «{destinationName}»: {n(t.ready)}.
        </strong>{' '}
        Ya entraron {n(t.integrated)}
        {data.lastIntegratedAt ? ` · la última integración fue ${whenText(data.lastIntegratedAt)}` : ''}. Un afiliado no entra antes que su
        líder, ni un líder antes que su coordinador.
      </p>
    </section>
  )
}

function Team({ data, manual, busy, onToggle, onRelease, destinationName, onGoTeam }) {
  // La hora del servidor cuando se cargó (la pantalla no lee el reloj mientras pinta)
  const now = new Date(data.now).getTime()
  return (
    <section aria-label="Quiénes verifican" className={`${card} space-y-3`}>
      <div>
        <h3 className="text-[17px] font-semibold text-ink">¿Quiénes verifican esta campaña?</h3>
        <p className="text-[13px] text-ink-2 mt-0.5">
          {manual
            ? '«A mano»: cada uno recibe solo los coordinadores que le diste. Para que lleguen paquetes solos, cambia a «Solo».'
            : 'Marca a los que van a trabajar en esto. A cada uno le llega su paquete solo.'}
        </p>
      </div>
      {data.verifiers.length === 0 ? (
        <p className="text-[14px] text-ink bg-warn/10 rounded-card-sm px-3 py-2">
          En «{destinationName}» no hay digitadores con el permiso «Verificar».{' '}
          {onGoTeam ? (
            <button type="button" onClick={onGoTeam} className="text-accent font-medium hover:underline">
              Dáselo a alguno en Equipo
            </button>
          ) : (
            'Dáselo a alguno en Digitadores › Equipo de esa campaña.'
          )}
        </p>
      ) : (
        <ul className="divide-y divide-hairline">
          {data.verifiers.map((v) => {
            const working = v.lastAt && now - new Date(v.lastAt).getTime() < WORKING_MS
            const p = v.packet
            const quiet = p && now - new Date(p.touchedAt).getTime() > 86_400_000
            const id = `equipo-${v.username}`
            return (
              <li key={v.username} className="flex gap-3 items-start py-3">
                {!manual && (
                  <input
                    id={id}
                    type="checkbox"
                    checked={v.inTeam}
                    disabled={busy}
                    onChange={(e) => onToggle(v, e.target.checked)}
                    className="w-5 h-5 mt-0.5 accent-[var(--apple-accent)]"
                  />
                )}
                <div className="flex-1 min-w-0 space-y-0.5">
                  <label htmlFor={manual ? undefined : id} className="block text-[15px] font-semibold text-ink">
                    {titleCaseName(v.name)}
                  </label>
                  <p className="text-[13px] text-ink-2">
                    Hoy {n(v.today)} · en total {n(v.total)}
                    {v.coordinators > 0 && ` · ${v.coordinators === 1 ? '1 coordinador fijo' : `${n(v.coordinators)} coordinadores fijos`}`}
                  </p>
                  {p ? (
                    <p className="text-[13px] text-ink">
                      Paquete: {p.leaderName ? `líder ${titleCaseName(p.leaderName)}` : `${titleCaseName(p.coordinatorName)} y sus líderes`}{' '}
                      · va en {n(p.done)} de {n(p.total)}
                    </p>
                  ) : (
                    v.inTeam && !manual && <p className="text-[13px] text-ink-2">Sin paquete: le llega uno cuando entre a «Verificar».</p>
                  )}
                  {quiet && (
                    <p className="text-[13px] text-warn">
                      Quieto desde {whenText(p.touchedAt)}: si no lo retoma, vuelve solo a la bolsa{' '}
                      {whenText(p.releasesAt).replace(/^hoy /, 'hoy a las ')}.
                    </p>
                  )}
                  {!v.inTeam && !manual && v.coordinators === 0 && <p className="text-[13px] text-ink-2">No verifica esta campaña.</p>}
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  {working ? (
                    <span className="text-[12px] font-semibold text-ok bg-ok/10 rounded-full px-2.5 py-1">Trabajando ahora</span>
                  ) : (
                    v.lastAt && <span className="text-[12px] text-ink-2">{whenText(v.lastAt)}</span>
                  )}
                  {p && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRelease(v)}
                      className="min-h-9 px-3 rounded-full border border-accent/40 text-accent text-[13px] font-semibold hover:bg-field disabled:opacity-50"
                    >
                      Liberar paquete
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-[13px] text-ink-2 border-t border-hairline pt-3">
        Solo salen los digitadores de «{destinationName}» con el permiso «Verificar».
      </p>
    </section>
  )
}

function Distribution({ data, manual, busy, onSettings, onAssign }) {
  const [picking, setPicking] = useState(false)
  const pinned = data.coordinators.filter((c) => c.verifier)
  return (
    <section aria-label="Cómo se reparte" className={`${card} space-y-4`}>
      <h3 className="text-[17px] font-semibold text-ink">Cómo se reparte</h3>
      <Segmented
        label="Cómo se reparte"
        value={manual ? 'manual' : 'team'}
        onChange={(mode) => !busy && mode !== (manual ? 'manual' : 'team') && onSettings({ mode })}
        options={[
          ['team', 'Solo (recomendado)'],
          ['manual', 'A mano'],
        ]}
      />
      {manual ? (
        <p className="text-[14px] text-ink leading-relaxed">
          Cada coordinador de la campaña, con quién lo verifica (a él, a sus líderes y a sus afiliados). Los que no tienen a nadie no los
          verifica nadie.
        </p>
      ) : (
        <>
          <p className="text-[14px] text-ink leading-relaxed">
            Cada uno recibe el <strong>siguiente líder con sus afiliados</strong>, de arriba hacia abajo (primero los coordinadores con sus
            líderes). Un líder con más de 200 afiliados se parte en paquetes de 200. Al terminar un paquete le llega el siguiente: nadie
            repite ni se queda esperando.
          </p>
          <label className="block text-[13px] font-semibold text-ink">
            Un paquete quieto vuelve a la bolsa a los
            <select
              value={data.idleDays}
              disabled={busy}
              onChange={(e) => onSettings({ idleDays: Number(e.target.value) })}
              className={`${control} mt-1.5 w-full font-normal`}
            >
              {IDLE_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? '1 día' : `${d} días`}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[13px] text-ink-2">
            En la bolsa: {data.pool.packets === 1 ? '1 paquete' : `${n(data.pool.packets)} paquetes`} por repartir ({n(data.pool.persons)}{' '}
            {data.pool.persons === 1 ? 'persona' : 'personas'}).
          </p>
        </>
      )}

      <div className="border-t border-hairline pt-4 space-y-2.5">
        <h4 className="text-[15px] font-semibold text-ink">
          {manual ? 'Coordinadores con alguien' : 'Coordinadores con alguien fijo'}{' '}
          {!manual && <span className="font-normal text-ink-2">(opcional)</span>}
        </h4>
        {!manual && (
          <p className="text-[13px] text-ink-2">Si alguien conoce bien a un coordinador, dale todo lo de él. Los demás no lo reciben.</p>
        )}
        {pinned.length > 0 ? (
          <ul className="space-y-1.5">
            {pinned.map((c) => (
              <li key={c.cedula} className="flex flex-wrap items-center gap-2 bg-field rounded-card-sm px-3 py-2">
                <span className="flex-1 min-w-0 text-[14px] text-ink">
                  <strong>{titleCaseName(c.name)}</strong> <span className="text-ink-2">({n(c.total)})</span> →{' '}
                  {c.verifierName ? titleCaseName(c.verifierName) : <span className="text-bad">ya no tiene «Verificar»</span>}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAssign([c.cedula], null)}
                  className="min-h-9 px-2 text-[13px] text-ink-2 hover:text-ink disabled:opacity-50"
                  aria-label={`Quitarle ${titleCaseName(c.name)} a ${c.verifierName ? titleCaseName(c.verifierName) : 'su verificador'}`}
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        ) : (
          manual && <p className="text-[14px] text-bad">Todavía nadie tiene coordinadores: así no se verifica nada.</p>
        )}
        <button
          type="button"
          disabled={busy || data.verifiers.length === 0}
          onClick={() => setPicking(true)}
          className="min-h-10 px-4 rounded-full border border-accent/40 text-accent text-[14px] font-semibold hover:bg-field disabled:opacity-50"
        >
          Darle un coordinador a alguien
        </button>
      </div>
      {picking && (
        <PinSheet
          data={data}
          onClose={() => setPicking(false)}
          onSave={async (coordinators, username) => {
            if (await onAssign(coordinators, username)) setPicking(false)
          }}
        />
      )}
    </section>
  )
}

// Escoger uno o varios coordinadores (buscando) y a quién se le dan
function PinSheet({ data, onClose, onSave }) {
  const [query, setQuery] = useState('')
  const [marked, setMarked] = useState(() => new Set())
  const [username, setUsername] = useState('')
  const [saving, setSaving] = useState(false)
  const q = foldText(query).trim()
  const list = data.coordinators.filter((c) => !q || foldText(c.name).includes(q) || c.cedula.includes(q)).slice(0, 100)
  const toggle = (cedula) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  return (
    <Sheet title="Darle un coordinador a alguien" subtitle="Solo esa persona recibe lo de ese coordinador." onClose={onClose} wide>
      <div className="space-y-3 mt-3">
        <label className="block text-[13px] font-semibold text-ink">
          A quién
          <select value={username} onChange={(e) => setUsername(e.target.value)} className={`${control} mt-1.5 w-full font-normal`}>
            <option value="">Escoge…</option>
            {data.verifiers.map((v) => (
              <option key={v.username} value={v.username}>
                {titleCaseName(v.name)}
              </option>
            ))}
          </select>
        </label>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar coordinador por nombre o cédula"
          aria-label="Buscar coordinador"
          className={`${control} w-full`}
        />
        <ul className="max-h-[45vh] overflow-y-auto divide-y divide-hairline border border-hairline rounded-card-sm">
          {list.map((c) => (
            <li key={c.cedula}>
              <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={marked.has(c.cedula)}
                  onChange={() => toggle(c.cedula)}
                  className="w-5 h-5 accent-[var(--apple-accent)]"
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-medium text-ink">{titleCaseName(c.name)}</span>
                  <span className="block text-[12px] text-ink-2">
                    {n(c.total)} personas · {n(c.pending)} por verificar
                    {c.verifierName && ` · ahora: ${titleCaseName(c.verifierName)}`}
                  </span>
                </span>
              </label>
            </li>
          ))}
          {list.length === 0 && <li className="px-3 py-3 text-[14px] text-ink-2">Ningún coordinador con ese nombre.</li>}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-11 px-4 rounded-full border border-hairline text-[15px] text-ink">
            Cancelar
          </button>
          <button
            type="button"
            disabled={!username || marked.size === 0 || saving}
            onClick={async () => {
              setSaving(true)
              await onSave([...marked], username)
              setSaving(false)
            }}
            className="min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Guardando…' : marked.size > 1 ? `Dárselos (${n(marked.size)})` : 'Dárselo'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// El avance de cada coordinador (plegado: con cientos de coordinadores es larga)
function ByCoordinator({ data }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const q = foldText(query).trim()
  const list = data.coordinators.filter((c) => !q || foldText(c.name).includes(q) || c.cedula.includes(q))
  return (
    <section aria-label="El avance por coordinador" className={card}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 text-left min-h-10"
      >
        <span className="text-[15px] font-semibold text-ink">El avance por coordinador ({n(data.coordinators.length)})</span>
        <span aria-hidden="true" className="text-ink-2">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar coordinador"
            aria-label="Buscar coordinador"
            className={`${control} w-full`}
          />
          <ul className="divide-y divide-hairline">
            {list.slice(0, 200).map((c) => (
              <li key={c.cedula} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5">
                <span className="flex-1 min-w-[180px]">
                  <span className="block text-[14px] font-medium text-ink">{titleCaseName(c.name)}</span>
                  <span className="block text-[12px] text-ink-2">
                    {n(c.total)} personas{c.verifierName && ` · fijo: ${titleCaseName(c.verifierName)}`}
                  </span>
                </span>
                <span className="w-full sm:w-56">
                  <span className="block h-2 rounded-full bg-hairline overflow-hidden">
                    <span className="block h-2 bg-ok" style={{ width: `${pct(c.decided, c.total)}%` }} />
                  </span>
                  <span className="block text-[12px] text-ink-2 mt-0.5">
                    {n(c.decided)} de {n(c.total)}
                    {c.returned > 0 && ` · ${n(c.returned)} devueltos`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {list.length > 200 && <p className="text-[13px] text-ink-2">Se ven 200: busca para ver otro.</p>}
          {list.length === 0 && <p className="text-[14px] text-ink-2">Ningún coordinador con ese nombre.</p>}
        </div>
      )}
    </section>
  )
}

export default VerifyTeamPanel
