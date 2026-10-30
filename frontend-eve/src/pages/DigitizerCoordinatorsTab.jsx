import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { control } from './assignmentsUi.jsx'
import {
  ACCESS_FILTERS,
  accessCounts,
  dayOf,
  digitState,
  digitText,
  downloadNotIn,
  endOfDay,
  filterAccess,
  lacksVerifier,
  noVerifierWarning,
  notInFilename,
  verifierLoadText,
} from '../utils/coordinatorDigit.js'

// Cargas › Digitadores › Coordinadores: qué ve cada coordinador con su cuenta
// (todo empieza apagado), uno por uno o a varios a la vez: digitar los
// afiliados de sus líderes (con fecha límite), ver lo que no entró y por qué,
// ver «Mis Líderes», y quién le verifica lo que digita.
// Ver backend-eve/src/digitizers/coordinator-digit.service.ts.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'
const primary = 'h-11 px-4 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50'
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const people = (count) => (count === 1 ? '1 coordinador' : `${n(count)} coordinadores`)

function Switch({ on, label, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      disabled={disabled}
      className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${on ? 'bg-accent' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`}
      />
    </button>
  )
}

function DigitizerCoordinatorsTab() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null) // { kind: 'digit' | 'verifier' | 'rejected' | 'leaders', cedulas, current? }

  const load = useCallback(async () => {
    try {
      const res = await api.get('/coordinator-access')
      setData(res.data)
      setError('')
    } catch {
      setError('No se pudo cargar la lista de coordinadores. Revisa tu conexión e inténtalo de nuevo.')
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  const rows = useMemo(() => data?.coordinators ?? [], [data])
  const shown = useMemo(() => filterAccess(rows, filter, query), [rows, filter, query])
  const counts = useMemo(() => accessCounts(rows), [rows])
  const warning = useMemo(() => noVerifierWarning(rows), [rows])
  const verifiers = data?.verifiers ?? []
  const marked = rows.filter((r) => selected.has(r.cedula))
  const allShownMarked = shown.length > 0 && shown.every((r) => selected.has(r.cedula))

  async function change(cedulas, set, okText) {
    setBusy(true)
    try {
      await api.patch('/coordinator-access', { cedulas, set })
      setNotice(okText)
      setDialog(null)
      await load()
      return true
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
      return false
    } finally {
      setBusy(false)
    }
  }

  function toggleOne(cedula) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }
  function toggleShown() {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of shown) {
        if (allShownMarked) next.delete(r.cedula)
        else next.add(r.cedula)
      }
      return next
    })
  }

  async function downloadOne(row) {
    try {
      const res = await api.get('/coordinator-access/not-in', { params: { coordinator: row.cedula } })
      await downloadNotIn(res.data, notInFilename(row.name))
    } catch {
      setNotice('No se pudo bajar el Excel. Revisa tu conexión e inténtalo de nuevo.')
    }
  }

  if (error) return <p className="text-sm text-bad bg-red-50 rounded-card-sm px-4 py-3">{error}</p>
  if (!data) return <p className="text-sm text-ink-2">Cargando…</p>

  const markedCedulas = marked.map((r) => r.cedula)
  return (
    <div className="space-y-3">
      <section className={card} aria-labelledby="coordinadores-titulo">
        <h3 id="coordinadores-titulo" className="text-[17px] font-semibold text-ink">
          Coordinadores
        </h3>
        <p className="text-[13px] text-ink-2 mt-0.5">
          Cada coordinador entra con su cuenta de coordinador (la de Credenciales). Aquí decides qué ve: <b>digitar</b> los afiliados de sus
          líderes (hasta una fecha, si quieres), <b>lo que no entró</b> y por qué, y <b>Mis Líderes</b>. Todo empieza apagado. Lo que
          digitan pasa por un verificador antes de que lo puedas integrar.
        </p>
        {verifiers.length === 0 && (
          <p className="mt-3 text-[13px] rounded-card-sm bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
            Todavía no tienes verificadores: en «Equipo», dale «Editar» a un digitador y marca «Verificar lo que llenan los coordinadores».
          </p>
        )}
        {warning && (
          <div role="note" className="mt-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5">
            <p className="text-[14px] font-semibold text-amber-900">⚠ {warning.title}</p>
            <p className="text-[13px] text-amber-900 mt-0.5">{warning.text}</p>
            {filter !== 'noVerifier' && (
              <button type="button" onClick={() => setFilter('noVerifier')} className="mt-1.5 text-[13px] font-semibold text-accent">
                Ver cuáles ›
              </button>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Filtrar coordinadores">
          {ACCESS_FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`h-9 px-3 rounded-full text-[13px] font-medium border ${
                filter === id ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'
              }`}
            >
              {label} <span className={filter === id ? 'opacity-80' : 'text-ink-2'}>{n(counts[id])}</span>
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre, grupo o cédula"
          aria-label="Buscar coordinador"
          className={`${control} w-full mt-3`}
        />
      </section>

      {notice && (
        <p role="status" className="text-[14px] rounded-card-sm bg-field text-ink px-4 py-2.5 flex items-center gap-3">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-ink-2 text-lg leading-none">
            ×
          </button>
        </p>
      )}

      {rows.length === 0 ? (
        <p className={`${card} text-[14px] text-ink-2`}>Todavía no hay coordinadores en la campaña.</p>
      ) : shown.length === 0 ? (
        <p className={`${card} text-[14px] text-ink-2`}>Ningún coordinador con ese filtro.</p>
      ) : (
        <section className="bg-surface rounded-card shadow-card-sm" aria-label="Lista de coordinadores">
          <div className="hidden lg:grid grid-cols-[28px_1.5fr_1.25fr_0.75fr_0.75fr_1.3fr_1fr] gap-3 px-4 py-2.5 border-b border-hairline text-[12px] font-semibold text-ink-2 items-center">
            <input
              type="checkbox"
              checked={allShownMarked}
              onChange={toggleShown}
              aria-label="Marcar todos los que se ven"
              className="w-5 h-5 accent-[var(--color-accent)]"
            />
            <span>Coordinador</span>
            <span>Digitar</span>
            <span>Ve lo que no entró</span>
            <span>Mis Líderes</span>
            <span>Verificador</span>
            <span>Registros</span>
          </div>
          <label className="lg:hidden flex items-center gap-3 px-4 py-3 border-b border-hairline text-[14px] text-ink">
            <input type="checkbox" checked={allShownMarked} onChange={toggleShown} className="w-5 h-5 accent-[var(--color-accent)]" />
            Marcar {shown.length === rows.length ? 'todos' : `los ${n(shown.length)} que se ven`}
          </label>
          <ul>
            {shown.map((row) => (
              <CoordinatorRow
                key={row.cedula}
                row={row}
                verifiers={verifiers}
                marked={selected.has(row.cedula)}
                busy={busy}
                onMark={() => toggleOne(row.cedula)}
                onChange={(set, okText) => change([row.cedula], set, okText)}
                onDigit={() => setDialog({ kind: 'digit', cedulas: [row.cedula], current: row })}
                onDownload={() => downloadOne(row)}
              />
            ))}
          </ul>
        </section>
      )}

      {marked.length > 0 && (
        // Pegada abajo mientras se ve la lista (dentro del panel: no la tapa el menú)
        <div className="sticky bottom-0 z-30 rounded-card bg-surface/95 backdrop-blur border border-hairline shadow-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[14px] text-ink mr-auto">
              <b>{marked.length === 1 ? '1 marcado' : `${n(marked.length)} marcados`}</b>{' '}
              <button type="button" onClick={() => setSelected(new Set())} className="ml-2 text-accent font-medium">
                Desmarcar
              </button>
            </p>
            <button
              type="button"
              className={`${small} bg-accent text-white border-accent hover:bg-accent`}
              onClick={() => setDialog({ kind: 'verifier', cedulas: markedCedulas })}
            >
              Asignar verificador ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'digit', cedulas: markedCedulas })}>
              Digitar ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'rejected', cedulas: markedCedulas })}>
              Lo que no entró ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'leaders', cedulas: markedCedulas })}>
              Mis Líderes ▾
            </button>
          </div>
        </div>
      )}

      {dialog?.kind === 'digit' && <DigitSheet dialog={dialog} busy={busy} onClose={() => setDialog(null)} onSave={change} />}
      {dialog?.kind === 'verifier' && (
        <ChoiceSheet
          title={`¿Quién les verifica? · ${people(dialog.cedulas.length)}`}
          subtitle="Lo que ya se verificó se queda; lo que falta pasa al que escojas."
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            ...verifiers.map((v) => ({
              key: v.username,
              label: v.name,
              detail: verifierLoadText(v),
              pick: () => change(dialog.cedulas, { verifier: v.username }, `${v.name} verifica a ${people(dialog.cedulas.length)}`),
            })),
            {
              key: '-',
              label: 'Quitar verificador',
              danger: true,
              detail: 'Lo que digiten se queda esperando hasta que les asignes uno.',
              pick: () => change(dialog.cedulas, { verifier: null }, `${people(dialog.cedulas.length)} sin verificador`),
            },
          ]}
          empty="Todavía no tienes verificadores: en «Equipo», dale «Editar» a un digitador y marca «Verificar lo que llenan los coordinadores»."
        />
      )}
      {dialog?.kind === 'rejected' && (
        <ChoiceSheet
          title={`Lo que no entró · ${people(dialog.cedulas.length)}`}
          subtitle="El motivo se guarda siempre: esto solo decide si ellos lo ven."
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            {
              key: 'on',
              label: 'Que lo vean',
              detail: 'Ven cada registro que no entró, con el motivo y la fecha, para volverlo a digitar bien.',
              pick: () => change(dialog.cedulas, { showRejected: true }, `${people(dialog.cedulas.length)} ya ven lo que no entró`),
            },
            {
              key: 'off',
              label: 'Que no lo vean',
              detail: 'Lo ya revisado les sale solo como «Revisado».',
              pick: () => change(dialog.cedulas, { showRejected: false }, `${people(dialog.cedulas.length)} ya no ven lo que no entró`),
            },
          ]}
        />
      )}
      {dialog?.kind === 'leaders' && (
        <ChoiceSheet
          title={`Mis Líderes · ${people(dialog.cedulas.length)}`}
          subtitle="Su pantalla de siempre: sus líderes, cuántos afiliados llevan, el mapa…"
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            {
              key: 'on',
              label: 'Mostrar',
              pick: () => change(dialog.cedulas, { showLeaders: true }, `${people(dialog.cedulas.length)} ya ven «Mis Líderes»`),
            },
            {
              key: 'off',
              label: 'Ocultar',
              detail: 'Con la cuenta solo ven lo de digitar (si lo tienen).',
              pick: () => change(dialog.cedulas, { showLeaders: false }, `${people(dialog.cedulas.length)} ya no ven «Mis Líderes»`),
            },
          ]}
        />
      )}
    </div>
  )
}

function CoordinatorRow({ row, verifiers, marked, busy, onMark, onChange, onDigit, onDownload }) {
  const state = digitState(row)
  const noVerifier = state !== 'off' && lacksVerifier(row)
  const verifierValue = row.verifier && row.verifierName ? row.verifier : ''
  return (
    <li
      className={`grid grid-cols-[28px_1fr] lg:grid-cols-[28px_1.5fr_1.25fr_0.75fr_0.75fr_1.3fr_1fr] gap-x-3 gap-y-2.5 px-4 py-3.5 border-b border-hairline last:border-b-0 lg:items-center ${marked ? 'bg-accent/5' : ''}`}
    >
      <input
        type="checkbox"
        checked={marked}
        onChange={onMark}
        aria-label={`Marcar a ${row.name}`}
        className="w-5 h-5 mt-0.5 lg:mt-0 accent-[var(--color-accent)]"
      />
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-ink break-words">{row.name}</p>
        <p className="text-[12px] text-ink-2">
          {row.groupName ?? 'Sin grupo'}
          {!row.hasAccount && (
            <span className="ml-1.5 rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[11px] font-semibold">Sin cuenta</span>
          )}
        </p>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.digitEnabled}
          label={`Digitar · ${row.name}`}
          disabled={busy}
          onChange={(on) => onChange({ digitEnabled: on }, on ? `${row.name} ya puede digitar` : `${row.name} ya no puede digitar`)}
        />
        <span className="lg:hidden text-[13px] text-ink-2 w-24 shrink-0">Digitar</span>
        <button
          type="button"
          onClick={onDigit}
          className={`text-[13px] text-left ${state === 'closed' ? 'text-bad' : 'text-ink-2'} hover:text-accent`}
        >
          {digitText(row)} <span aria-hidden="true">✎</span>
        </button>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.showRejected}
          label={`Ve lo que no entró · ${row.name}`}
          disabled={busy}
          onChange={(on) =>
            onChange({ showRejected: on }, on ? `${row.name} ya ve lo que no entró` : `${row.name} ya no ve lo que no entró`)
          }
        />
        <span className="lg:hidden text-[13px] text-ink-2">Ve lo que no entró</span>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.showLeaders}
          label={`Mis Líderes · ${row.name}`}
          disabled={busy}
          onChange={(on) => onChange({ showLeaders: on }, on ? `${row.name} ya ve «Mis Líderes»` : `${row.name} ya no ve «Mis Líderes»`)}
        />
        <span className="lg:hidden text-[13px] text-ink-2">Mis Líderes</span>
      </div>

      <div className="col-start-2 lg:col-start-auto">
        <select
          value={verifierValue}
          disabled={busy}
          aria-label={`Verificador de ${row.name}`}
          onChange={(e) => {
            const v = verifiers.find((x) => x.username === e.target.value)
            onChange({ verifier: v ? v.username : null }, v ? `${v.name} verifica a ${row.name}` : `${row.name} quedó sin verificador`)
          }}
          className={`h-10 w-full rounded-card-sm border px-2 text-[14px] ${noVerifier ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-hairline bg-field text-ink'}`}
        >
          <option value="">{noVerifier ? '⚠ Sin verificador' : 'Sin verificador'}</option>
          {verifiers.map((v) => (
            <option key={v.username} value={v.username}>
              {v.name}
            </option>
          ))}
        </select>
      </div>

      <div className="col-start-2 lg:col-start-auto text-[13px] text-ink-2">
        {row.sent === 0 ? (
          'Sin registros'
        ) : (
          <>
            <p>
              <b className="text-ink">{n(row.toVerify)}</b> por verificar · {n(row.sent)} enviados
            </p>
            {row.notIn > 0 && (
              <button type="button" onClick={onDownload} className="text-bad font-medium hover:underline">
                ⬇ No entraron ({n(row.notIn)})
              </button>
            )}
          </>
        )}
      </div>
    </li>
  )
}

// Digitar: prender (con o sin fecha límite) o apagar, a uno o a varios
function DigitSheet({ dialog, busy, onClose, onSave }) {
  const current = dialog.current
  const [on, setOn] = useState(true)
  const [until, setUntil] = useState(dayOf(current?.digitUntil))
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  const who = current ? current.name : people(dialog.cedulas.length)
  const pastDate = until && until < today

  function save(e) {
    e.preventDefault()
    if (!on) return onSave(dialog.cedulas, { digitEnabled: false }, `${who}: digitar apagado`)
    const okText = until
      ? `${who}: digitar hasta el ${new Date(`${until}T12:00:00-05:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`
      : `${who}: digitar sin fecha límite`
    return onSave(dialog.cedulas, { digitEnabled: true, digitUntil: endOfDay(until) }, okText)
  }

  return (
    <Sheet
      title={`Digitar · ${who}`}
      subtitle="Los afiliados de sus propios líderes, en su planilla. Pasada la fecha, se cierra solo."
      onClose={onClose}
    >
      <form onSubmit={save} className="space-y-3">
        <fieldset className="space-y-1">
          <legend className="sr-only">¿Puede digitar?</legend>
          <label className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
            <input type="radio" name="digit" checked={on} onChange={() => setOn(true)} className="w-5 h-5 accent-[var(--color-accent)]" />
            Puede digitar
          </label>
          <label className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
            <input type="radio" name="digit" checked={!on} onChange={() => setOn(false)} className="w-5 h-5 accent-[var(--color-accent)]" />
            Apagado
          </label>
        </fieldset>
        {on && (
          <label className="block text-[13px] text-ink-2">
            Hasta (opcional)
            <div className="flex gap-2 mt-1.5">
              <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className={`${control} flex-1`} />
              {until && (
                <button type="button" onClick={() => setUntil('')} className={small}>
                  Sin fecha
                </button>
              )}
            </div>
            <span className="block text-[12px] mt-1">Ese día, al terminar, ya no puede digitar. Lo que ya envió sigue su camino.</span>
          </label>
        )}
        {pastDate && <p className="text-[13px] text-bad">Esa fecha ya pasó: escoge hoy o una después.</p>}
        <button type="submit" disabled={busy || pastDate} className={`${primary} w-full`}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </Sheet>
  )
}

// Una lista de opciones grandes (cómodas en el celular)
function ChoiceSheet({ title, subtitle, options, busy, onClose, empty }) {
  const real = options.filter((o) => !o.danger)
  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose}>
      {real.length === 0 && empty && <p className="text-[14px] text-ink-2 mb-3">{empty}</p>}
      <ul className="space-y-2">
        {(real.length === 0 && empty ? options.filter((o) => !o.danger) : options).map((o) => (
          <li key={o.key}>
            <button
              type="button"
              disabled={busy}
              onClick={o.pick}
              className={`w-full text-left rounded-card-sm border px-4 py-3 hover:bg-field disabled:opacity-50 ${o.danger ? 'border-red-200 text-bad' : 'border-hairline text-ink'}`}
            >
              <span className="block text-[15px] font-semibold">{o.label}</span>
              {o.detail && <span className={`block text-[13px] mt-0.5 ${o.danger ? 'text-bad/80' : 'text-ink-2'}`}>{o.detail}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

export default DigitizerCoordinatorsTab
