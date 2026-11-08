import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import { ROLE_LABEL, fromLocalInput, meetingWhen, summaryLine, toLocalInput } from '../utils/notebook.js'

// La próxima hora en punto (para no tener que escribirla)
function nextHour(now = new Date()) {
  const d = new Date(now)
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return toLocalInput(d)
}

const EMPTY_GROUPS = { leadersOf: [], withCoordinator: true, coordinators: [], allCoordinators: false, people: [], copyFrom: null }

const forServer = (g) => ({
  leadersOf: g.leadersOf.map((c) => c.cedula),
  withCoordinator: g.withCoordinator,
  coordinators: g.coordinators.map((c) => c.cedula),
  allCoordinators: g.allCoordinators,
  people: g.people.map((p) => p.cedula),
  copyFrom: g.copyFrom?.id ?? null,
})

const hasGroups = (g) => g.leadersOf.length > 0 || g.coordinators.length > 0 || g.allCoordinators || g.people.length > 0 || !!g.copyFrom

// Nueva reunión de «Mi libreta»: nombre, lugar, día y hora, y «¿A quién
// esperas?» juntando grupos (líderes de uno o varios coordinadores, con ellos
// o sin ellos; coordinadores; personas sueltas; la lista de otra reunión).
export default function MeetingForm({ onCancel, onCreated }) {
  const [form, setForm] = useState({ name: '', place: '', when: nextHour() })
  const [groups, setGroups] = useState(EMPTY_GROUPS)
  const [summary, setSummary] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Cuántos quedan en la lista (el servidor quita los repetidos)
  useEffect(() => {
    if (!hasGroups(groups)) return
    let cancelled = false
    const timer = setTimeout(() => {
      api
        .post('/notebook/meetings/preview', { groups: forServer(groups) })
        .then((res) => !cancelled && setSummary({ ...res.data, error: '' }))
        .catch((err) => !cancelled && setSummary({ total: null, error: err.response?.data?.message || 'No se pudo contar la lista.' }))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [groups])

  const shown = hasGroups(groups) ? summary : { total: 0, coordinators: 0, leaders: 0, affiliates: 0, others: 0 }
  const update = (patch) => setGroups((g) => ({ ...g, ...patch }))
  const removeFrom = (key, cedula) => update({ [key]: groups[key].filter((x) => x.cedula !== cedula) })

  async function create(e) {
    e.preventDefault()
    if (!form.name.trim()) return setError('Escribe el nombre de la reunión.')
    const startsAt = fromLocalInput(form.when)
    if (!startsAt) return setError('Escoge el día y la hora de la reunión.')
    setBusy(true)
    setError('')
    try {
      const res = await api.post('/notebook/meetings', { name: form.name, place: form.place, startsAt, groups: forServer(groups) })
      onCreated(res.data)
    } catch (err) {
      setBusy(false)
      setError(
        navigator.onLine === false
          ? 'Sin señal: para crear la reunión hace falta conexión.'
          : err.response?.data?.message || 'No se pudo crear la reunión.',
      )
    }
  }

  const field = 'w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[16px] text-ink'
  const chip = 'min-h-8 inline-flex items-center gap-1 pl-2.5 pr-1 rounded-full bg-accent/10 text-accent text-[13px] font-medium'

  return (
    <form onSubmit={create} className="max-w-2xl mx-auto space-y-4 pb-40 sm:pb-6">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 -ml-1 px-1 inline-flex items-center gap-1 text-[15px] font-medium text-accent"
      >
        <span aria-hidden="true">‹</span> Mi libreta
      </button>
      <h2 className="font-display text-[26px] sm:text-[30px] leading-tight font-bold tracking-title text-ink">Nueva reunión</h2>

      <section className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
        <label className="block">
          <span className="block text-[14px] font-medium text-ink mb-1.5">Nombre de la reunión</span>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            maxLength={120}
            placeholder="Ej.: Reunión con líderes del sur"
            className={field}
          />
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1.5">Lugar</span>
            <input
              value={form.place}
              onChange={(e) => setForm({ ...form, place: e.target.value })}
              maxLength={120}
              placeholder="Ej.: Sonalis"
              className={field}
            />
          </label>
          <label className="block">
            <span className="block text-[14px] font-medium text-ink mb-1.5">Día y hora</span>
            <input type="datetime-local" value={form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} className={field} />
          </label>
        </div>
      </section>

      <section aria-labelledby="quien" className="space-y-2">
        <div className="flex items-baseline gap-2">
          <h3 id="quien" className="text-[16px] font-semibold text-ink">
            ¿A quién esperas?
          </h3>
          <span className="ml-auto text-[12px] text-ink-2">Junta los grupos que quieras</span>
        </div>

        {groups.leadersOf.length > 0 && (
          <GroupCard title="Líderes de" onRemove={() => update({ leadersOf: [] })}>
            <div className="flex flex-wrap gap-1.5">
              {groups.leadersOf.map((c) => (
                <span key={c.cedula} className={chip}>
                  {c.name} · {c.leaders}
                  <RemoveChip label={`Quitar a ${c.name}`} onClick={() => removeFrom('leadersOf', c.cedula)} />
                </span>
              ))}
              <button
                type="button"
                onClick={() => setSheet('leadersOf')}
                className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold"
              >
                + Coordinador
              </button>
            </div>
            <label className="flex items-center gap-2 min-h-9 text-[14px] text-ink">
              <input
                type="checkbox"
                checked={groups.withCoordinator}
                onChange={(e) => update({ withCoordinator: e.target.checked })}
                className="w-[18px] h-[18px] accent-accent"
              />
              Incluir también {groups.leadersOf.length === 1 ? 'a su coordinador' : `a los ${groups.leadersOf.length} coordinadores`}
            </label>
          </GroupCard>
        )}

        {(groups.coordinators.length > 0 || groups.allCoordinators) && (
          <GroupCard title="Coordinadores" onRemove={() => update({ coordinators: [], allCoordinators: false })}>
            {groups.allCoordinators ? (
              <p className="text-[14px] text-ink">Todos los coordinadores de la campaña (sin sus líderes).</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {groups.coordinators.map((c) => (
                  <span key={c.cedula} className={chip}>
                    {c.name}
                    <RemoveChip label={`Quitar a ${c.name}`} onClick={() => removeFrom('coordinators', c.cedula)} />
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setSheet('coordinators')}
                  className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold"
                >
                  + Otro · Todos
                </button>
              </div>
            )}
          </GroupCard>
        )}

        {groups.people.length > 0 && (
          <GroupCard title="Personas sueltas" onRemove={() => update({ people: [] })}>
            <div className="flex flex-wrap gap-1.5">
              {groups.people.map((p) => (
                <span key={p.cedula} className={`${chip} bg-field text-ink`}>
                  {p.name} · {(ROLE_LABEL[p.role] ?? '').toLowerCase()}
                  <RemoveChip label={`Quitar a ${p.name}`} onClick={() => removeFrom('people', p.cedula)} />
                </span>
              ))}
              <button
                type="button"
                onClick={() => setSheet('people')}
                className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold"
              >
                + Buscar en EVE
              </button>
            </div>
          </GroupCard>
        )}

        {groups.copyFrom && (
          <GroupCard title="La lista de otra reunión" onRemove={() => update({ copyFrom: null })}>
            <p className="text-[14px] text-ink">
              {groups.copyFrom.name} · {meetingWhen(groups.copyFrom.startsAt)} · {groups.copyFrom.total} en la lista
            </p>
          </GroupCard>
        )}

        <div className="space-y-1.5">
          <span className="block text-[13px] text-ink">
            {hasGroups(groups) ? 'Agregar otro grupo:' : 'Escoge con quién se arma la lista:'}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <AddButton onClick={() => setSheet('leadersOf')}>+ Líderes de…</AddButton>
            <AddButton onClick={() => setSheet('coordinators')}>+ Coordinadores</AddButton>
            <AddButton onClick={() => setSheet('people')}>+ Una persona de EVE</AddButton>
            <AddButton onClick={() => setSheet('copy')}>Copiar otra reunión</AddButton>
          </div>
          <p className="text-[12px] text-ink-2">Sin grupos, la lista empieza vacía y agregas a cada uno cuando llega.</p>
        </div>
      </section>

      <div className="fixed sm:static bottom-0 inset-x-0 z-20 bg-surface border-t border-hairline sm:border sm:rounded-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4 space-y-2">
        <p role="status" className="text-[14px] text-ink">
          {shown?.total === null || shown === null ? (
            <span className="text-ink-2">{shown?.error || 'Contando…'}</span>
          ) : (
            <>
              <strong className="font-bold">En la lista: {shown.total.toLocaleString('es-CO')}</strong>
              {shown.total > 0 && <span className="text-ink-2"> · {summaryLine(shown)}</span>}
              {shown.total > 0 && (
                <span className="block text-[12px] text-ink-2">Si alguien queda en dos grupos, cuenta una sola vez.</span>
              )}
            </>
          )}
        </p>
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || shown?.total === null}
          className="w-full h-12 rounded-full bg-accent text-white text-[16px] font-semibold hover:bg-accent-hover disabled:opacity-60"
        >
          {busy ? 'Creando…' : 'Crear y pasar lista'}
        </button>
      </div>

      {(sheet === 'leadersOf' || sheet === 'coordinators') && (
        <CoordinatorsSheet
          mode={sheet}
          picked={groups[sheet]}
          onPick={(c) => update({ [sheet]: [...groups[sheet], c], ...(sheet === 'coordinators' ? { allCoordinators: false } : {}) })}
          onAll={() => {
            update({ coordinators: [], allCoordinators: true })
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'people' && (
        <Sheet title="Una persona de EVE" subtitle="Coordinador, líder o afiliado" onClose={() => setSheet(null)}>
          <NotebookPersonSearch
            label="Buscar"
            placeholder="Nombre o cédula"
            exclude={new Set(groups.people.map((p) => p.cedula))}
            onPick={(p) => update({ people: [...groups.people, { cedula: p.cedula, name: p.name, role: p.role }] })}
            autoFocus
          />
          <PickedLine names={groups.people.map((p) => p.name)} onDone={() => setSheet(null)} />
        </Sheet>
      )}
      {sheet === 'copy' && (
        <CopySheet
          onPick={(m) => {
            update({ copyFrom: m })
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </form>
  )
}

function GroupCard({ title, onRemove, children }) {
  return (
    <div className="bg-surface border border-hairline rounded-card-sm p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[14px] font-semibold text-ink">{title}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Quitar el grupo «${title}»`}
          className="ml-auto w-9 h-9 -mr-1.5 -my-1.5 rounded-full text-ink-2 text-xl leading-none hover:bg-field"
        >
          ×
        </button>
      </div>
      {children}
    </div>
  )
}

function RemoveChip({ label, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="w-7 h-7 rounded-full leading-none text-[16px] hover:bg-accent/10">
      ×
    </button>
  )
}

function AddButton({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 rounded-card-sm border border-hairline bg-surface text-[14px] font-medium text-ink hover:bg-field"
    >
      {children}
    </button>
  )
}

function PickedLine({ names, onDone }) {
  return (
    <div className="mt-3 flex items-center gap-2">
      <p className="flex-1 min-w-0 text-[13px] text-ink-2 truncate">
        {names.length ? `Escogidos: ${names.join(', ')}` : 'Escoge uno o varios.'}
      </p>
      <button type="button" onClick={onDone} className="min-h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold">
        Listo
      </button>
    </div>
  )
}

// Escoger coordinadores: para traer a sus líderes, o solos (o todos)
function CoordinatorsSheet({ mode, picked, onPick, onAll, onClose }) {
  const [total, setTotal] = useState(null)
  useEffect(() => {
    if (mode !== 'coordinators') return
    api
      .get('/notebook/pick', { params: { kind: 'coordinator' } })
      .then((res) => setTotal(res.data.total))
      .catch(() => {})
  }, [mode])
  return (
    <Sheet
      title={mode === 'leadersOf' ? 'Líderes de…' : 'Coordinadores'}
      subtitle={mode === 'leadersOf' ? 'Escoge los coordinadores: vienen todos sus líderes' : 'Solo los coordinadores, sin sus líderes'}
      onClose={onClose}
    >
      {mode === 'coordinators' && total > 0 && (
        <button
          type="button"
          onClick={onAll}
          className="w-full mb-3 min-h-11 rounded-card-sm bg-accent/10 text-accent text-[14px] font-semibold"
        >
          Traer a todos los coordinadores ({total.toLocaleString('es-CO')})
        </button>
      )}
      <NotebookPersonSearch
        kind="coordinator"
        label="Buscar coordinador"
        placeholder="Nombre o cédula"
        exclude={new Set(picked.map((c) => c.cedula))}
        onPick={(c) => onPick({ cedula: c.cedula, name: c.name, leaders: c.leaders })}
      />
      <PickedLine names={picked.map((c) => c.name)} onDone={onClose} />
    </Sheet>
  )
}

// «Copiar otra reunión»: la misma lista de una reunión anterior
function CopySheet({ onPick, onClose }) {
  const [state, setState] = useState({ rows: null, error: '' })
  useEffect(() => {
    api
      .get('/notebook/meetings', { params: { limit: 30 } })
      .then((res) => setState({ rows: res.data.rows, error: '' }))
      .catch(() => setState({ rows: [], error: 'No se pudieron cargar tus reuniones.' }))
  }, [])
  return (
    <Sheet title="Copiar otra reunión" subtitle="Trae la misma lista de personas" onClose={onClose}>
      {state.rows === null && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {state.rows?.length === 0 && !state.error && <p className="text-[14px] text-ink-2">Todavía no tienes reuniones para copiar.</p>}
      {state.rows?.length > 0 && (
        <ul className="border border-hairline rounded-card-sm divide-y divide-hairline max-h-80 overflow-y-auto">
          {state.rows.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onPick(m)} className="w-full min-h-12 px-3 py-2 text-left hover:bg-field">
                <span className="block text-[15px] font-medium text-ink">{m.name}</span>
                <span className="block text-[13px] text-ink-2">
                  {[m.place, meetingWhen(m.startsAt)].filter(Boolean).join(' · ')} · {m.total} en la lista
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
