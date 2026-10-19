import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { isOnline } from '../utils/accountStatus.js'
import {
  quotaText,
  scopeList,
  SCOPE_KEYS,
  SCOPE_LABELS,
  credentialsText,
  initials,
  matchesPerson,
  teamStatus,
  whenText,
} from '../utils/digitizers.js'
import Sheet from './Sheet.jsx'
import DigitizerRequestSheet from './DigitizerRequestSheet.jsx'
import DigitizerSheetsPanel from './DigitizerSheetsPanel.jsx'
import { control, SearchBox, Segmented, ROWS_STEP } from './assignmentsUi.jsx'

// Cargas › Digitadores (Admin de la campaña, Edil o Concejal): su equipo de
// digitación. Pide cupo al Super Admin, crea a cada digitador (qué puede
// digitar y hasta cuándo), le asigna coordinadores completos o líderes
// sueltos, y ve cuánto lleva cada uno. Ver backend-eve/src/digitizers.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const primary = 'h-10 px-4 rounded-card-sm bg-accent text-white text-[14px] font-semibold disabled:opacity-50'
const secondary = 'h-10 px-4 rounded-card-sm bg-surface text-accent border border-accent/30 text-[14px] font-semibold disabled:opacity-50'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'

// "2026-11-30" → fin de ese día en Colombia
const endOfDay = (date) => (date ? `${date}T23:59:00-05:00` : null)
const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) : '')
const dayLabel = (iso) =>
  iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }) : ''

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function DigitizersPanel() {
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(null) // { kind: 'request'|'create'|'edit'|'assign'|'credentials'|'remove', digitizer?, credentials? }
  const [notice, setNotice] = useState('')
  const [tab, setTab] = useState('team') // 'team' | 'sheets' (modo planilla)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(async () => {
    try {
      const res = await api.get('/digitizers')
      setOverview(res.data)
      setError('')
    } catch {
      setError('No se pudo cargar tu equipo. Revisa tu conexión e inténtalo de nuevo.')
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  const close = () => setSheet(null)
  const done = (text) => {
    setSheet(null)
    setNotice(text)
    load()
  }

  async function act(fn, okText) {
    try {
      const result = await fn()
      if (okText) setNotice(okText)
      await load()
      return result
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      return null
    }
  }

  async function resetPassword(d) {
    const ok = await confirm({
      title: `¿Contraseña nueva para ${d.name}?`,
      message: 'La de ahora deja de servir y, si estaba adentro, sale.',
      confirmLabel: 'Generar',
    })
    if (!ok) return
    const res = await act(() => api.post(`/digitizers/${d.personCedula}/reset-password`))
    if (res) setSheet({ kind: 'credentials', credentials: { ...res.data, name: d.name }, title: 'Contraseña nueva' })
  }

  async function toggleSuspend(d) {
    if (d.suspended) {
      await act(() => api.post(`/digitizers/${d.personCedula}/reactivate`), `${d.name} puede entrar otra vez`)
      return
    }
    const ok = await confirm({
      title: `¿Suspender a ${d.name}?`,
      message: 'No podrá entrar hasta que lo reactives. Lo que digitó se queda.',
      confirmLabel: 'Suspender',
      danger: true,
    })
    if (ok) await act(() => api.post(`/digitizers/${d.personCedula}/suspend`), `${d.name} quedó suspendido`)
  }

  async function unassign(d, a) {
    const ok = await confirm({
      title: `¿Quitarle ${a.name} a ${d.name}?`,
      message: 'Lo que ya digitó ahí se queda.',
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (ok) await act(() => api.delete(`/digitizers/assignments/${a.id}`))
  }

  if (error) return <p className="text-sm text-bad bg-red-50 rounded-card-sm px-4 py-3">{error}</p>
  if (!overview) return <p className="text-sm text-ink-2">Cargando…</p>

  const status = teamStatus(overview)
  const left = Math.max(0, overview.quota - overview.used)
  const canRequest = overview.requestsEnabled !== false
  // Modo planilla: habilitado por el Super Admin, o con planillas pendientes de antes
  const sheets = overview.sheets
  const showSheets = !!sheets && (sheets.enabled || sheets.open > 0)
  return (
    <div className="space-y-4 max-w-5xl">
      {showSheets && (
        <Segmented
          label="Digitadores"
          value={tab}
          onChange={setTab}
          options={[
            ['team', 'Equipo'],
            ['sheets', sheets.open ? `Planillas (${sheets.open})` : 'Planillas'],
          ]}
        />
      )}
      {showSheets && tab === 'sheets' ? (
        <DigitizerSheetsPanel settings={sheets} onChanged={load} />
      ) : (
        <>
          <section className={card} aria-labelledby="equipo-titulo">
            <h3 id="equipo-titulo" className="text-[17px] font-semibold text-ink">
              Tu equipo de digitación
            </h3>
            {overview.quota > 0 ? (
              <>
                <p className="text-[13px] text-ink-2 mt-0.5">{quotaText(overview.quota, overview.used)}</p>
                <div className="flex gap-1.5 mt-3" aria-hidden="true">
                  {Array.from({ length: Math.min(overview.quota, 30) }, (_, i) => (
                    <span key={i} className={`h-2 flex-1 rounded-full ${i < overview.used ? 'bg-accent' : 'bg-field'}`} />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-ink-2 mt-0.5">
                {canRequest
                  ? 'Usuarios para que tu equipo digite contigo, cada uno desde su celular o computador: entra con su usuario, ve solo los líderes que le asignes y digita sus afiliados. Primero se solicitan al Super Admin.'
                  : 'Por ahora esta opción no está habilitada para tu campaña.'}
              </p>
            )}
            {status?.kind === 'pending' && (
              <p className="mt-3 text-[13px] rounded-card-sm bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                ⏳ Solicitaste {status.count === 1 ? '1 usuario más' : `${status.count} usuarios más`}: esperando respuesta del Super Admin.
              </p>
            )}
            {(status?.kind === 'rejected' || status?.rejectedNote) && (
              <p className="mt-3 text-[13px] rounded-card-sm bg-red-50 border border-red-200 text-red-900 px-3 py-2">
                Tu última solicitud no se aprobó{(status.note ?? status.rejectedNote) ? `: «${status.note ?? status.rejectedNote}»` : '.'}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-4">
              {overview.quota > 0 && (
                <button type="button" className={primary} disabled={left === 0} onClick={() => setSheet({ kind: 'create' })}>
                  + Crear digitador
                </button>
              )}
              {canRequest && status?.kind !== 'pending' && (
                <button type="button" className={overview.quota > 0 ? secondary : primary} onClick={() => setSheet({ kind: 'request' })}>
                  {overview.quota > 0 ? 'Solicitar más' : 'Solicitar usuarios'}
                </button>
              )}
            </div>
            {overview.quota > 0 && left === 0 && (
              <p className="text-[12px] text-ink-2 mt-2">
                Ya usaste tu cupo: para crear otro, {canRequest ? 'solicita más o quita a alguien' : 'quita a alguien'}.
              </p>
            )}
          </section>

          {notice && (
            <p role="status" className="text-[14px] rounded-card-sm bg-field text-ink px-4 py-2.5 flex items-center gap-3">
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-ink-2 text-lg leading-none">
                ×
              </button>
            </p>
          )}

          {overview.digitizers.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 md:items-start">
              {overview.digitizers.map((d) => (
                <DigitizerCard
                  key={d.personCedula}
                  digitizer={d}
                  onAssign={() => setSheet({ kind: 'assign', digitizer: d })}
                  onEdit={() => setSheet({ kind: 'edit', digitizer: d })}
                  onResetPassword={() => resetPassword(d)}
                  onToggleSuspend={() => toggleSuspend(d)}
                  onRemove={() => setSheet({ kind: 'remove', digitizer: d })}
                  onUnassign={(a) => unassign(d, a)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {sheet?.kind === 'request' && (
        <DigitizerRequestSheet hasTeam={overview.quota > 0} onClose={close} onSent={() => done('Solicitud enviada al Super Admin.')} />
      )}
      {sheet?.kind === 'create' && (
        <DigitizerFormSheet
          onClose={close}
          onCreated={(credentials) => {
            load()
            setSheet({ kind: 'credentials', credentials, title: 'Digitador creado' })
          }}
        />
      )}
      {sheet?.kind === 'edit' && (
        <DigitizerFormSheet digitizer={sheet.digitizer} onClose={close} onSaved={() => done('Cambios guardados')} />
      )}
      {sheet?.kind === 'assign' && <AssignSheet digitizer={sheet.digitizer} onClose={close} onAssigned={(text) => done(text)} />}
      {sheet?.kind === 'credentials' && <CredentialsSheet title={sheet.title} credentials={sheet.credentials} onClose={close} />}
      {sheet?.kind === 'remove' && <RemoveSheet digitizer={sheet.digitizer} onClose={close} onRemoved={done} />}
      {confirmDialog}
    </div>
  )
}

function DigitizerCard({ digitizer: d, onAssign, onEdit, onResetPassword, onToggleSuspend, onRemove, onUnassign }) {
  const online = isOnline(d)
  const needsAssignments = d.scope.affiliates || d.scope.leaders
  const state = d.suspended
    ? 'Suspendido'
    : online
      ? '● En línea'
      : d.lastSeenAt
        ? `Entró ${whenText(d.lastSeenAt)}`
        : 'Todavía no ha entrado'
  return (
    <article className={`${card} ${d.suspended ? 'opacity-75' : ''}`} aria-label={d.name}>
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-full bg-green-100 text-green-800 font-bold text-[14px] flex items-center justify-center shrink-0">
          {initials(d.name)}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-semibold text-ink break-words">{d.name}</p>
          <p className="text-[12px] text-ink-2">
            <span className="font-mono">{d.username}</span> ·{' '}
            <span className={online && !d.suspended ? 'text-green-700' : d.suspended ? 'text-bad' : ''}>{state}</span>
            {d.accessUntil ? ` · entra hasta el ${dayLabel(d.accessUntil)}` : ''}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="rounded-card-sm bg-field px-3 py-2">
          <p className="text-[19px] font-semibold text-ink leading-tight">{d.today.toLocaleString('es-CO')}</p>
          <p className="text-[12px] text-ink-2">digitados hoy</p>
        </div>
        <div className="rounded-card-sm bg-field px-3 py-2">
          <p className="text-[19px] font-semibold text-ink leading-tight">{d.total.toLocaleString('es-CO')}</p>
          <p className="text-[12px] text-ink-2">en total</p>
        </div>
      </div>

      <p className="text-[12px] text-ink-2 mt-3">
        Digita: <span className="text-ink">{scopeList(d.scope).join(', ')}</span>
      </p>

      {needsAssignments ? (
        <div className="mt-3">
          <p className="text-[11px] font-semibold tracking-wide uppercase text-ink-2">Le toca</p>
          {d.assignments.length === 0 && <p className="text-[13px] text-ink-2 mt-1">Todavía nada: asígnale un coordinador o un líder.</p>}
          <ul className="mt-1.5 space-y-1.5">
            {d.assignments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-card-sm bg-field px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-[13.5px] font-semibold text-ink break-words">
                    <span
                      className={`mr-1.5 text-[10.5px] font-bold rounded px-1.5 py-px ${a.kind === 'coordinator' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}
                    >
                      {a.kind === 'coordinator' ? 'COORD.' : 'LÍDER'}
                    </span>
                    {a.name}
                  </p>
                  <p className="text-[12px] text-ink-2">
                    {a.kind === 'coordinator' ? `sus ${a.leaders} líderes` : `Coord. ${a.coordinatorName || '—'}`} · lleva{' '}
                    {a.typed.toLocaleString('es-CO')} aquí
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUnassign(a)}
                  aria-label={`Quitarle ${a.name}`}
                  className="w-8 h-8 rounded-full text-ink-2 text-lg hover:bg-surface"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onAssign}
            className="mt-2 w-full h-10 rounded-card-sm border-[1.5px] border-dashed border-accent/40 text-accent text-[14px] font-semibold hover:bg-accent/5"
          >
            + Asignar coordinador o líder
          </button>
        </div>
      ) : (
        <p className="text-[13px] text-ink-2 mt-2">Digita coordinadores en cualquier grupo: no necesita asignaciones.</p>
      )}

      <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-hairline">
        <button type="button" className={small} onClick={onEdit}>
          Editar
        </button>
        <button type="button" className={small} onClick={onResetPassword}>
          Contraseña nueva
        </button>
        <button type="button" className={small} onClick={onToggleSuspend}>
          {d.suspended ? 'Reactivar' : 'Suspender'}
        </button>
        <button type="button" className={`${small} text-bad`} onClick={onRemove}>
          Quitar
        </button>
      </div>
    </article>
  )
}

// Crear (sin digitizer) o editar a un digitador
function DigitizerFormSheet({ digitizer, onClose, onCreated, onSaved }) {
  const editing = Boolean(digitizer)
  const [firstName, setFirstName] = useState(digitizer?.firstName ?? '')
  const [lastName, setLastName] = useState(digitizer?.lastName ?? '')
  const [scope, setScope] = useState(digitizer?.scope ?? { affiliates: true, leaders: false, coordinators: false })
  const [until, setUntil] = useState(dayOf(digitizer?.accessUntil))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const today = new Date().toLocaleDateString('en-CA')

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const body = { firstName: firstName.trim(), lastName: lastName.trim(), scope, accessUntil: endOfDay(until) }
    try {
      if (editing) {
        await api.patch(`/digitizers/${digitizer.personCedula}`, body)
        onSaved()
      } else {
        const res = await api.post('/digitizers', body)
        onCreated({ ...res.data, name: `${res.data.firstName} ${res.data.lastName}` })
      }
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }

  const anyScope = SCOPE_KEYS.some((k) => scope[k])
  return (
    <Sheet title={editing ? `Editar a ${digitizer.name}` : 'Crear digitador'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-[13px] text-ink-2">
            Nombres
            <input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className={`${control} w-full mt-1.5`}
              autoFocus={!editing}
            />
          </label>
          <label className="block text-[13px] text-ink-2">
            Apellidos
            <input value={lastName} onChange={(e) => setLastName(e.target.value)} className={`${control} w-full mt-1.5`} />
          </label>
        </div>
        <fieldset>
          <legend className="text-[13px] text-ink-2 mb-1">Puede digitar</legend>
          {SCOPE_KEYS.map((k) => (
            <label key={k} className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
              <input
                type="checkbox"
                checked={!!scope[k]}
                onChange={(e) => setScope((s) => ({ ...s, [k]: e.target.checked }))}
                className="w-5 h-5 accent-[var(--color-accent)]"
              />
              {SCOPE_LABELS[k]}
              {k === 'affiliates' && <span className="text-[12px] text-ink-2">(lo de casi siempre)</span>}
            </label>
          ))}
        </fieldset>
        <label className="block text-[13px] text-ink-2">
          Entra hasta (opcional)
          <div className="flex gap-2 mt-1.5">
            <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className={`${control} flex-1`} />
            {until && (
              <button type="button" onClick={() => setUntil('')} className={small}>
                Sin fecha
              </button>
            )}
          </div>
          <span className="block text-[12px] mt-1">Ese día, al terminar, deja de poder entrar solo.</span>
        </label>
        {error && (
          <p className="text-[13px] text-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving || !firstName.trim() || !lastName.trim() || !anyScope} className={`${primary} w-full h-11`}>
          {saving ? 'Guardando…' : editing ? 'Guardar' : 'Crear digitador'}
        </button>
      </form>
    </Sheet>
  )
}

// Usuario y contraseña, para entregárselos (la contraseña solo se ve esta vez)
function CredentialsSheet({ title, credentials, onClose }) {
  const [copied, setCopied] = useState(false)
  return (
    <Sheet title={title} subtitle={credentials.name} onClose={onClose}>
      <dl className="rounded-card-sm bg-field p-4 text-[15px] space-y-1.5">
        <div className="flex gap-2">
          <dt className="text-ink-2 w-24">Usuario</dt>
          <dd className="font-mono font-semibold text-ink break-all">{credentials.username}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-2 w-24">Contraseña</dt>
          <dd className="font-mono font-semibold text-ink break-all">{credentials.password}</dd>
        </div>
      </dl>
      <p className="text-[13px] text-ink-2 mt-2">Cópialos ahora: la contraseña no se vuelve a mostrar.</p>
      <div className="flex gap-2 mt-4">
        <button
          type="button"
          className={`${primary} flex-1 h-11`}
          onClick={async () => setCopied(await copyText(credentialsText(credentials)))}
        >
          {copied ? '✓ Copiado' : 'Copiar usuario y contraseña'}
        </button>
        <button type="button" className={`${secondary} h-11`} onClick={onClose}>
          Listo
        </button>
      </div>
    </Sheet>
  )
}

// Quitar a un digitador: pide el código de seguridad de la campaña (el mismo
// de los borrados; lo revisa el servidor) y avisa si deja planillas sin revisar.
function RemoveSheet({ digitizer: d, onClose, onRemoved }) {
  const [code, setCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = d.pending ?? { sheets: 0, affiliates: 0 }

  async function submit(e) {
    e.preventDefault()
    if (!code.trim() || saving) return
    setSaving(true)
    setError('')
    try {
      await api.delete(`/digitizers/${d.personCedula}`, { data: { specialCode: code.trim() } })
      onRemoved(`Quitaste a ${d.name}`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={`¿Quitar a ${d.name}?`}
      subtitle="Ya no podrá entrar y se libera su cupo. Lo que digitó se queda, con su nombre."
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-2">
        {pending.sheets > 0 && (
          <p className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            Tiene{' '}
            <b>{pending.sheets === 1 ? '1 planilla sin revisar' : `${pending.sheets.toLocaleString('es-CO')} planillas sin revisar`}</b> (
            {pending.affiliates === 1 ? '1 afiliado' : `${pending.affiliates.toLocaleString('es-CO')} afiliados`}): se{' '}
            {pending.sheets === 1 ? 'queda' : 'quedan'} en «Por revisar» para que{' '}
            {pending.sheets === 1 ? 'la integres o la cierres' : 'las integres o las cierres'}.
          </p>
        )}
        <label className="block text-[13px] text-ink-2">
          Código de seguridad de la campaña
          <input
            type="password"
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setError('')
            }}
            autoComplete="off"
            autoFocus
            aria-invalid={!!error}
            className={`${control} mt-1 w-full tracking-widest`}
          />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!code.trim() || saving}
            className="flex-1 h-11 rounded-full bg-red-600 hover:bg-red-700 text-white text-[15px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Quitando…' : 'Quitar'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

// Asignar coordinadores completos o líderes sueltos (se pueden varios a la vez)
function AssignSheet({ digitizer: d, onClose, onAssigned }) {
  const onlyLeaders = !d.scope.affiliates // quien solo digita líderes: se le asignan coordinadores
  const [options, setOptions] = useState(null)
  const [mode, setMode] = useState('coordinators')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(ROWS_STEP)
  const [selected, setSelected] = useState(() => new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get('/digitizers/assignable')
      .then((res) => setOptions(res.data))
      .catch(() => setError('No se pudieron cargar los coordinadores y líderes.'))
  }, [])

  const has = useMemo(
    () => new Set(d.assignments.map((a) => (a.kind === 'coordinator' ? `c:${a.coordinatorCedula}` : `l:${a.leaderCedula}`))),
    [d.assignments],
  )
  const coordinatorsHeld = useMemo(
    () => new Set(d.assignments.filter((a) => a.kind === 'coordinator').map((a) => a.coordinatorCedula)),
    [d.assignments],
  )
  const rows = useMemo(() => {
    if (!options) return []
    const list = mode === 'coordinators' ? options.coordinators : options.leaders
    return list.filter((r) => matchesPerson(r, query))
  }, [options, mode, query])

  const keyOf = (r) => `${mode === 'coordinators' ? 'c' : 'l'}:${r.cedula}`
  const toggle = (key) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  async function submit() {
    setSaving(true)
    setError('')
    const pick = (prefix) => [...selected].filter((k) => k.startsWith(prefix)).map((k) => k.slice(2))
    try {
      const res = await api.post(`/digitizers/${d.personCedula}/assignments`, { coordinatorCedulas: pick('c:'), leaderCedulas: pick('l:') })
      const { assigned, skipped } = res.data
      const skippedText = skipped.length ? ` · no se asignó: ${skipped.map((s) => `${s.name} (${s.reason})`).join(', ')}` : ''
      onAssigned(`${assigned === 1 ? 'Se asignó 1' : `Se asignaron ${assigned}`} a ${d.name}${skippedText}`)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo asignar. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }

  const others = (heldBy) => heldBy.filter((n) => n !== d.name)
  return (
    <Sheet
      title={`Asignar a ${d.name}`}
      subtitle="Un coordinador le da todos sus líderes, también los que se agreguen después."
      onClose={onClose}
      wide
    >
      {!onlyLeaders && (
        <Segmented
          label="Qué asignar"
          options={[
            ['coordinators', 'Coordinadores'],
            ['leaders', 'Líderes sueltos'],
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m)
            setLimit(ROWS_STEP)
          }}
        />
      )}
      <div className="mt-3">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={mode === 'coordinators' ? 'Buscar coordinador…' : 'Buscar líder o cédula…'}
        />
      </div>
      {!options && !error && <p className="text-sm text-ink-2 mt-3">Cargando…</p>}
      <ul className="mt-2 divide-y divide-hairline">
        {rows.slice(0, limit).map((r) => {
          const key = keyOf(r)
          const already = has.has(key) || (mode === 'leaders' && coordinatorsHeld.has(r.coordinatorCedula))
          const alsoWith = others(r.heldBy)
          return (
            <li key={key}>
              <label className={`flex items-center gap-3 py-2.5 ${already ? 'opacity-60' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  disabled={already}
                  checked={already || selected.has(key)}
                  onChange={() => toggle(key)}
                  className="w-5 h-5 accent-[var(--color-accent)]"
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-[14.5px] font-semibold text-ink break-words">{r.name}</span>
                  <span className="block text-[12px] text-ink-2">
                    {mode === 'coordinators'
                      ? `${r.leaders} ${r.leaders === 1 ? 'líder' : 'líderes'}`
                      : `Coord. ${r.coordinatorName || '—'}`}
                    {already ? ' · ya lo tiene' : ''}
                    {!already && alsoWith.length ? <span className="text-amber-700"> · también lo tiene {alsoWith.join(', ')}</span> : null}
                  </span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit((l) => l + ROWS_STEP)} className={`${small} mt-2`}>
          Ver más ({rows.length - limit})
        </button>
      )}
      {options && rows.length === 0 && (
        <p className="text-sm text-ink-2 mt-3">No hay {mode === 'coordinators' ? 'coordinadores' : 'líderes'} con esa búsqueda.</p>
      )}
      {error && (
        <p className="text-[13px] text-bad mt-3" role="alert">
          {error}
        </p>
      )}
      <div className="sticky bottom-0 bg-surface pt-3 mt-3 border-t border-hairline">
        <button type="button" onClick={submit} disabled={saving || selected.size === 0} className={`${primary} w-full h-11`}>
          {saving ? 'Asignando…' : selected.size ? `Asignar (${selected.size})` : 'Marca a quién asignar'}
        </button>
      </div>
    </Sheet>
  )
}

export default DigitizersPanel
