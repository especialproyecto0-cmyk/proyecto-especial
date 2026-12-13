import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import usePagedList from '../hooks/usePagedList.js'
import useIsPhone from '../hooks/useIsPhone.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import PhotoViewer from './PhotoViewer.jsx'
import RemoveDeliverySheet from './RemoveDeliverySheet.jsx'
import CoordinatorActivityBody from './ActivityHandout.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { showError, showInfo } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import {
  WHO_HINT,
  WHO_TEXT,
  blindPedagogos,
  byText,
  countText,
  deadlineText,
  deliveryCaption,
  fold,
  isOverdue,
  progressText,
  splitActivities,
  whenText,
} from '../utils/activities.js'
import { searchMatcher } from '../utils/search.js'

// Campo › Actividades (docs/contexto.md, punto 64): entregas con los líderes, con foto. El Admin
// las crea, las abre y las cierra; las entregan los coordinadores y los pedagogos de líderes desde
// el celular. El Supervisor y el Visor miran (el Supervisor también baja el Excel).
// Punto 87: también para los coordinadores mismos («¿A quién va?»), con «Repartir» (ver ActivityHandout.jsx).
// La actividad abierta va en la dirección (?actividad=5): «Atrás» vuelve a la lista.
export default function ActivitiesPanel({ role }) {
  const route = useHashRoute()
  const id = Number(route.query.actividad) || null
  const canEdit = role === 'admin'
  const canDownload = role === 'admin' || role === 'supervisor'
  const openActivity = (activityId) => navigate({ path: ['actividades'], query: { ...route.query, actividad: activityId || null, vista: null } })

  return id ? (
    <ActivityDetail id={id} canEdit={canEdit} canDownload={canDownload} onBack={() => openActivity(null)} />
  ) : (
    <ActivityList canEdit={canEdit} onOpen={openActivity} />
  )
}

const card = 'rounded-card bg-surface shadow-card-sm'
const button = 'h-11 px-4 rounded-card-sm text-[14px] font-semibold disabled:opacity-50'
const secondary = `${button} border border-hairline bg-surface text-ink hover:bg-field`
const primary = `${button} bg-accent text-white hover:bg-accent-hover`

function ProgressBar({ value, done = false }) {
  return (
    <div className="h-2 rounded-full bg-field overflow-hidden" aria-hidden="true">
      <div className={`h-full rounded-full ${done ? 'bg-ok' : 'bg-accent'}`} style={{ width: `${Math.min(100, value)}%` }} />
    </div>
  )
}

function ForCoordinatorsPill() {
  return <span className="text-[12px] font-semibold text-accent bg-accent/10 rounded-badge px-2 py-0.5">Para coordinadores</span>
}

function StatePill({ open }) {
  return open ? (
    <span className="text-[12px] font-semibold text-green-800 bg-green-50 rounded-badge px-2 py-0.5">Abierta</span>
  ) : (
    <span className="text-[12px] font-semibold text-ink-2 bg-field rounded-badge px-2 py-0.5">Cerrada</span>
  )
}

// ---- La lista ----

function ActivityList({ canEdit, onOpen }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(() => {
    api
      .get('/activities')
      .then((r) => {
        setList(r.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar. Intenta de nuevo.'))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function toggle(a) {
    if (a.open) {
      const ok = await confirm({
        title: `¿Cerrar «${a.name}»?`,
        message:
          'Deja de salir en los celulares y ya no se puede entregar ni cambiar. Lo entregado, las fotos y el Excel quedan guardados. La puedes volver a abrir.',
        confirmLabel: 'Cerrar actividad',
      })
      if (!ok) return
    }
    try {
      await api.post(`/activities/${a.id}/${a.open ? 'close' : 'open'}`)
      load()
    } catch (err) {
      showError(a.open ? 'No se pudo cerrar la actividad' : 'No se pudo abrir la actividad', err)
    }
  }

  const { open, closed } = splitActivities(list)
  return (
    <div className="space-y-5">
      {confirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="font-display text-[24px] font-bold tracking-title text-ink">Actividades</h2>
          <p className="text-[14px] text-ink-2 mt-1">
            Entregas y actividades con los líderes o con los coordinadores, con foto. Mientras una esté abierta, a quienes la hacen les
            sale la pestaña «Actividades» en el celular.
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => setCreating(true)} className={primary}>
            + Nueva actividad
          </button>
        )}
      </div>

      {error && <p className={`${card} p-4 text-[14px] text-bad`}>{error}</p>}
      {!list && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {list && list.length === 0 && (
        <div className={`${card} p-6 text-center`}>
          <p className="text-[16px] font-semibold text-ink">Todavía no hay actividades</p>
          <p className="text-[14px] text-ink-2 mt-1">
            {canEdit ? 'Crea una con «+ Nueva actividad»: por ejemplo, «Anchetas diciembre».' : 'Cuando el admin cree una, sale aquí.'}
          </p>
        </div>
      )}

      {open.length > 0 && (
        <section aria-label="Abiertas" className="space-y-2.5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">Abiertas · {open.length}</p>
          {open.map((a) => (
            <ActivityCard key={a.id} a={a} canEdit={canEdit} onOpen={() => onOpen(a.id)} onToggle={() => toggle(a)} />
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <section aria-label="Cerradas" className="space-y-2.5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">Cerradas · {closed.length}</p>
          {closed.map((a) => (
            <ActivityCard key={a.id} a={a} canEdit={canEdit} onOpen={() => onOpen(a.id)} onToggle={() => toggle(a)} />
          ))}
          <p className="text-[13px] text-ink-2">
            Una actividad cerrada ya no sale en los celulares. Lo entregado, las fotos y el Excel quedan guardados.
          </p>
        </section>
      )}

      {creating && (
        <ActivityFormSheet
          onClose={() => setCreating(false)}
          onSaved={(a) => {
            setCreating(false)
            load()
            onOpen(a.id)
          }}
        />
      )}
    </div>
  )
}

function ActivityCard({ a, canEdit, onOpen, onToggle }) {
  return (
    <article className={`${card} p-4 sm:p-5 flex flex-wrap items-center gap-x-6 gap-y-3`}>
      <div className="flex-1 min-w-[240px]">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[17px] font-semibold text-ink">{a.name}</h3>
          <StatePill open={a.open} />
          {a.target === 'coordinators' && <ForCoordinatorsPill />}
        </div>
        {a.description && <p className="text-[14px] text-ink-2 mt-0.5">{a.description}</p>}
        <p className="text-[13px] text-ink-2 mt-0.5">
          {a.target === 'coordinators' ? (
            <>
              La registran: <strong className="font-semibold text-ink">{a.self ? 'ellos mismos, las pedagogas y la oficina' : 'las pedagogas y la oficina'}</strong>
            </>
          ) : (
            <>
              La entregan: <strong className="font-semibold text-ink">{WHO_TEXT[a.who].toLowerCase()}</strong>
            </>
          )}
          {a.scope === 'some' &&
            ` · solo ${a.coordinators.length === 1 ? '1 coordinador' : `${a.coordinators.length} coordinadores`}`} ·{' '}
          <span className={a.open && isOverdue(a.deadline) ? 'text-bad font-medium' : ''}>{deadlineText(a.deadline)}</span>
        </p>
      </div>
      <div className="flex-1 min-w-[200px] space-y-1.5">
        <p className="text-[14px] text-ink">
          <strong className="text-[19px] font-bold">{progressText(a.delivered, a.total)}</strong>{' '}
          {a.target === 'coordinators' ? 'coordinadores' : 'líderes'} · {a.pct} %
        </p>
        <ProgressBar value={a.pct} done={a.total > 0 && a.delivered >= a.total} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onOpen} className={`${button} bg-accent/10 text-accent hover:bg-accent/15`}>
          {a.open ? 'Ver cómo va' : 'Ver lo entregado'}
        </button>
        {canEdit && (
          <button type="button" onClick={onToggle} className={secondary}>
            {a.open ? 'Cerrar' : 'Volver a abrir'}
          </button>
        )}
      </div>
    </article>
  )
}

// ---- Nueva actividad / Editar ----

const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ')

function ActivityFormSheet({ initial = null, onClose, onSaved }) {
  // A quién va (punto 87): se escoge al crearla y no cambia después
  const [to, setTo] = useState(initial?.target ?? 'leaders')
  const [self, setSelf] = useState(initial ? !!initial.self : true)
  const forCoordinators = to === 'coordinators'
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [deadline, setDeadline] = useState(initial?.deadline ?? '')
  const [who, setWho] = useState(initial?.who ?? 'both')
  const [scope, setScope] = useState(initial?.scope ?? 'all')
  const [chosen, setChosen] = useState(() => new Set(initial?.coordinators ?? []))
  const [coordinators, setCoordinators] = useState(null)
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(50)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Si la entregan los pedagogos: ¿cuántos ven «Actividades» en el celular? (sin tocar, «Solo Visitas»)
  const [pedagogos, setPedagogos] = useState(null)
  const [turningOn, setTurningOn] = useState(false)
  const needsPedagogos = !forCoordinators && who !== 'coordinators'

  useEffect(() => {
    if (!needsPedagogos || pedagogos) return
    api
      .get('/activities/pedagogos')
      .then((r) => setPedagogos(r.data ?? []))
      .catch(() => setPedagogos([]))
  }, [needsPedagogos, pedagogos])

  async function turnOn(list) {
    setTurningOn(true)
    try {
      await api.patch('/activities/pedagogos/views', { userIds: list.map((p) => p.userId), view: 'both' })
      const ids = new Set(list.map((p) => p.userId))
      setPedagogos((rows) => rows.map((p) => (ids.has(p.userId) ? { ...p, view: 'both' } : p)))
      showInfo(
        list.length === 1 ? 'Listo: ese pedagogo ya ve «Actividades» en el celular.' : `Listo: los ${list.length} pedagogos ya ven «Actividades» en el celular.`,
      )
    } catch (err) {
      showError('No se pudo cambiar lo que ven los pedagogos', err)
    } finally {
      setTurningOn(false)
    }
  }

  useEffect(() => {
    if (scope !== 'some' || coordinators) return
    api
      .get('/coordinators')
      .then((r) =>
        setCoordinators(
          (r.data ?? [])
            .map((c) => ({ cedula: c.personCedula, name: titleCaseName(fullName(c.person)) }))
            .sort((x, y) => x.name.localeCompare(y.name, 'es')),
        ),
      )
      .catch(() => setCoordinators([]))
  }, [scope, coordinators])

  const matches = useMemo(() => {
    const match = searchMatcher(search)
    return (coordinators ?? []).filter((c) => !match || match(c.name, c.cedula))
  }, [coordinators, search])

  async function save() {
    setError('')
    const body = {
      name,
      description,
      deadline: deadline || null,
      scope,
      coordinators: [...chosen],
      ...(forCoordinators ? { self } : { who }),
      ...(initial ? {} : { to }),
    }
    if (name.trim().length < 2) return setError('Escribe el nombre de la actividad.')
    if (scope === 'some' && chosen.size === 0) return setError('Elige al menos un coordinador.')
    setBusy(true)
    try {
      const r = initial ? await api.patch(`/activities/${initial.id}`, body) : await api.post('/activities', body)
      onSaved(r.data)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Intenta de nuevo.')
      setBusy(false)
    }
  }

  const radio = (active) =>
    `flex gap-3 items-start rounded-card-sm px-3 py-2.5 border cursor-pointer ${active ? 'border-accent bg-accent/5' : 'border-hairline'}`
  return (
    <Sheet
      title={initial ? 'Editar la actividad' : 'Nueva actividad'}
      subtitle={
        forCoordinators
          ? 'Algo que se les entrega a los coordinadores, con una foto de cada uno.'
          : 'Algo que se les entrega o se hace con los líderes, con una foto de cada uno.'
      }
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        {initial ? (
          <p className="rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink">
            Va a <strong className="font-semibold">{forCoordinators ? 'los coordinadores' : 'los líderes'}</strong> (eso no se cambia).
          </p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-[14px] font-semibold text-ink mb-2">¿A quién va?</legend>
            <div className="grid grid-cols-2 gap-1 rounded-card-sm bg-field p-1">
              {[
                ['leaders', 'A los líderes'],
                ['coordinators', 'A los coordinadores'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={to === id}
                  onClick={() => setTo(id)}
                  className={`h-11 rounded-[10px] text-[15px] ${to === id ? 'bg-surface text-ink font-semibold shadow-card-sm' : 'text-ink-2 font-medium hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[13px] text-ink-2">
              {forCoordinators
                ? 'Cada coordinador la recibe él mismo: un kit, una invitación, un material.'
                : 'Como siempre: la entregan los coordinadores o los pedagogos a cada líder.'}
            </p>
          </fieldset>
        )}
        <label className="block text-[14px] font-semibold text-ink">
          Nombre *
          <input
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 80))}
            placeholder={forCoordinators ? 'Ej. Kit de campaña diciembre' : 'Ej. Anchetas diciembre'}
            className="mt-1.5 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal"
          />
        </label>
        <label className="block text-[14px] font-semibold text-ink">
          Qué se entrega (si quieres)
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 200))}
            placeholder={forCoordinators ? 'Ej. Chaleco, gorra y 50 volantes' : 'Ej. Una ancheta por líder'}
            className="mt-1.5 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal"
          />
          <span className="block text-[12px] font-normal text-ink-2 mt-1">
            {forCoordinators ? 'Lo ve en el celular quien la registra.' : 'Lo ve en el celular quien la entrega.'}
          </span>
        </label>
        <label className="block text-[14px] font-semibold text-ink">
          Fecha límite (si quieres)
          <input
            type="date"
            value={deadline ?? ''}
            onChange={(e) => setDeadline(e.target.value)}
            className="mt-1.5 block h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal"
          />
          <span className="block text-[12px] font-normal text-ink-2 mt-1">Solo para que se vea: sigue abierta hasta que la cierres.</span>
        </label>

        {forCoordinators ? (
          <fieldset className="space-y-2">
            <legend className="text-[14px] font-semibold text-ink mb-2">¿Quién la registra?</legend>
            <label className={radio(self)}>
              <input type="checkbox" checked={self} onChange={(e) => setSelf(e.target.checked)} className="mt-1 w-4 h-4" />
              <span>
                <span className="block text-[14px] font-semibold text-ink">Cada coordinador, desde su usuario</span>
                <span className="block text-[13px] text-ink-2">
                  Le sale «Para ti» en su pestaña Actividades y él mismo sube la foto con lo que recibió.
                </span>
              </span>
            </label>
            <p className="rounded-card-sm bg-accent/10 px-3 py-2.5 text-[13px] text-ink">
              {initial ? 'En la actividad la ' : 'Al crearla la '}
              <strong className="font-semibold">repartes</strong>: a cada coordinador le puedes escoger una pedagoga que se la registre (la
              que quieras; no cambia nada en Pedagogía › Asignaciones). Y tú siempre la puedes registrar desde la oficina.
            </p>
          </fieldset>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-[14px] font-semibold text-ink mb-2">¿Quién la entrega?</legend>
            {['coordinators', 'pedagogos', 'both'].map((w) => (
              <label key={w} className={radio(who === w)}>
                <input type="radio" name="who" checked={who === w} onChange={() => setWho(w)} className="mt-1 w-4 h-4" />
                <span>
                  <span className="block text-[14px] font-semibold text-ink">{w === 'both' ? 'Los dos' : WHO_TEXT[w]}</span>
                  <span className="block text-[13px] text-ink-2">{WHO_HINT[w]}</span>
                </span>
              </label>
            ))}
            {needsPedagogos && pedagogos && <PedagogosSeeing rows={pedagogos} busy={turningOn} onTurnOn={turnOn} />}
          </fieldset>
        )}

        <fieldset className="space-y-2">
          <legend className="text-[14px] font-semibold text-ink mb-2">{forCoordinators ? '¿A qué coordinadores?' : '¿A qué líderes?'}</legend>
          <label className="flex items-center gap-3 min-h-[36px] text-[14px] text-ink">
            <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} className="w-4 h-4" />
            {forCoordinators ? 'Todos los coordinadores de la campaña' : 'Todos los líderes de la campaña'}
          </label>
          <label className="flex items-center gap-3 min-h-[36px] text-[14px] text-ink">
            <input type="radio" name="scope" checked={scope === 'some'} onChange={() => setScope('some')} className="w-4 h-4" />
            {forCoordinators ? 'Solo unos coordinadores' : 'Solo los de unos coordinadores'}
          </label>
          {scope === 'some' && (
            <div className="rounded-card-sm border border-hairline p-3 space-y-2">
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setShown(50)
                }}
                placeholder="Buscar coordinador…"
                aria-label="Buscar coordinador"
                className="w-full h-10 rounded-card-sm border border-hairline bg-surface px-3 text-[14px]"
              />
              <p className="text-[12px] text-ink-2">
                {chosen.size === 0
                  ? 'Ninguno elegido todavía.'
                  : chosen.size === 1
                    ? '1 coordinador elegido.'
                    : `${chosen.size} coordinadores elegidos.`}
              </p>
              {!coordinators ? (
                <p className="text-[13px] text-ink-2">Cargando…</p>
              ) : (
                <ul className="max-h-56 overflow-y-auto divide-y divide-hairline">
                  {matches.slice(0, shown).map((c) => (
                    <li key={c.cedula}>
                      <label className="flex items-center gap-3 min-h-[40px] text-[14px] text-ink">
                        <input
                          type="checkbox"
                          checked={chosen.has(c.cedula)}
                          onChange={(e) =>
                            setChosen((prev) => {
                              const next = new Set(prev)
                              if (e.target.checked) next.add(c.cedula)
                              else next.delete(c.cedula)
                              return next
                            })
                          }
                          className="w-4 h-4"
                        />
                        {titleCaseName(c.name) || 'Sin nombre'}
                      </label>
                    </li>
                  ))}
                  {matches.length > shown && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setShown((n) => n + 100)}
                        className="w-full h-10 text-[13px] font-medium text-accent"
                      >
                        Ver más ({(matches.length - shown).toLocaleString('es-CO')})
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}
        </fieldset>

        <p className="rounded-card-sm bg-field px-3 py-2.5 text-[13px] text-ink">
          {forCoordinators
            ? 'La foto es obligatoria en cada registro. Mientras la actividad esté abierta, quien la registró puede cambiar su foto o su nota.'
            : 'La foto es obligatoria en cada entrega. Quien entrega puede cambiar su foto o su nota mientras la actividad esté abierta.'}
        </p>
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondary}>
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={busy} className={primary}>
            {busy ? 'Guardando…' : initial ? 'Guardar' : forCoordinators ? 'Crear y repartir' : 'Crear y abrir'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Si la entregan los pedagogos y ninguno (o no todos) ve «Actividades» en el celular: el aviso y
// «Prendérselas» ahí mismo (punto 87: sin tocar, cada pedagogo tiene «Solo Visitas»)
function PedagogosSeeing({ rows, busy, onTurnOn }) {
  const { active, blind } = blindPedagogos(rows)
  if (active === 0 || blind.length === 0) return null
  const none = blind.length === active
  return (
    <div role="alert" className="rounded-card-sm bg-amber-50 px-3 py-3 space-y-2">
      <p className="text-[14px] text-ink">
        {none ? (
          <>
            <strong className="font-semibold">Ningún pedagogo ve «Actividades» en su celular:</strong>{' '}
            {active === 1 ? 'tiene' : `los ${active} tienen`} «Solo Visitas». Así esta actividad no le sale a ninguno.
          </>
        ) : (
          <>
            <strong className="font-semibold">
              {blind.length === 1 ? '1 pedagogo no ve' : `${blind.length} pedagogos no ven`} «Actividades» en su celular
            </strong>{' '}
            (tienen «Solo Visitas»): a ellos no les sale.
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onTurnOn(blind)}
          disabled={busy}
          className="h-11 px-4 rounded-card-sm bg-ink text-white text-[14px] font-semibold disabled:opacity-50"
        >
          {busy ? 'Cambiando…' : blind.length === 1 ? 'Prendérselas' : `Prendérselas a los ${blind.length}`}
        </button>
        <span className="text-[13px] text-ink-2">o escoge a cuáles en Pedagogía › Asignaciones › «Qué ve cada pedagogo».</span>
      </div>
    </div>
  )
}

// ---- Una actividad ----

const VISTA_OF = { coordinators: null, deliverers: 'quien', leaders: 'lideres' }
const TAB_OF = { quien: 'deliverers', lideres: 'leaders' }

function ActivityDetail({ id, canEdit, canDownload, onBack }) {
  const [a, setA] = useState(null)
  const [error, setError] = useState('')
  // La pestaña va en la dirección (?vista=quien): «Atrás» vuelve a ella y se puede mandar el link
  const route = useHashRoute()
  const tab = TAB_OF[route.query.vista] ?? 'coordinators'
  const setTab = (next) => navigate({ path: ['actividades'], query: { ...route.query, vista: VISTA_OF[next] } }, { replace: true })
  const [editing, setEditing] = useState(false)
  const [version, setVersion] = useState(0)
  const [downloading, setDownloading] = useState(false)
  // Los filtros de la lista de líderes (también los ponen las otras pestañas al tocar una fila)
  const [filters, setFilters] = useState({
    state: 'delivered',
    coordinator: null,
    coordinatorName: '',
    byRole: '',
    by: null,
    byName: '',
    from: '',
    to: '',
    search: '',
  })
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(() => {
    api
      .get(`/activities/${id}`)
      .then((r) => {
        setA(r.data)
        setError('')
      })
      .catch((err) =>
        setError(err.response?.status === 404 ? 'Esa actividad ya no existe.' : err.response?.data?.message || 'No se pudo cargar.'),
      )
  }, [id])
  useEffect(() => {
    load()
  }, [load, version])

  const refresh = () => setVersion((v) => v + 1)

  async function toggle() {
    if (a.open) {
      const ok = await confirm({
        title: `¿Cerrar «${a.name}»?`,
        message:
          'Deja de salir en los celulares y ya no se puede entregar ni cambiar. Lo entregado, las fotos y el Excel quedan guardados. La puedes volver a abrir.',
        confirmLabel: 'Cerrar actividad',
      })
      if (!ok) return
    }
    try {
      await api.post(`/activities/${a.id}/${a.open ? 'close' : 'open'}`)
      refresh()
    } catch (err) {
      showError(a.open ? 'No se pudo cerrar la actividad' : 'No se pudo abrir la actividad', err)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `¿Borrar «${a.name}»?`,
      message: 'No tiene entregas: se borra del todo. Si ya tuviera entregas, se cierra en vez de borrarla.',
      confirmLabel: 'Borrar actividad',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/activities/${a.id}`)
      onBack()
    } catch (err) {
      showError('No se pudo borrar la actividad', err)
    }
  }

  async function download() {
    setDownloading(true)
    try {
      const res = await api.get(`/activities/${a.id}/export.xlsx`, { params: { state: 'all' }, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      const slug =
        fold(a.name)
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'actividad'
      link.download = `actividad_${slug}_${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el Excel de la actividad', err)
    } finally {
      setDownloading(false)
    }
  }

  if (error) {
    return (
      <div className="space-y-3">
        <BackLink onBack={onBack} />
        <p className={`${card} p-4 text-[14px] text-bad`}>{error}</p>
      </div>
    )
  }
  if (!a) return <p className="text-[14px] text-ink-2">Cargando…</p>
  const s = a.summary
  const showLeaders = (next) => {
    setFilters((f) => ({ ...f, ...next }))
    setTab('leaders')
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <BackLink onBack={onBack} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-[24px] font-bold tracking-title text-ink">{a.name}</h2>
            <StatePill open={a.open} />
            {a.target === 'coordinators' && <ForCoordinatorsPill />}
          </div>
          <p className="text-[14px] text-ink-2 mt-0.5">
            {[
              a.description,
              a.target === 'coordinators'
                ? a.self
                  ? 'cada coordinador también la puede registrar él mismo'
                  : 'la registran las pedagogas que repartas o la oficina'
                : `la entregan ${WHO_TEXT[a.who].toLowerCase()}`,
              a.scope === 'some' ? `solo ${countText(a.coordinators.length, 'coordinador', 'coordinadores')}` : null,
              deadlineText(a.deadline),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canDownload && (
            <button type="button" onClick={download} disabled={downloading} className={secondary}>
              {downloading ? 'Preparando el Excel…' : 'Descargar Excel'}
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => setEditing(true)} className={secondary}>
              Editar
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={toggle}
              className={a.open ? `${button} border border-red-200 bg-surface text-bad hover:bg-red-50` : secondary}
            >
              {a.open ? 'Cerrar actividad' : 'Volver a abrir'}
            </button>
          )}
          {canEdit && s.deliveries === 0 && (
            <button type="button" onClick={remove} className={`${button} text-bad hover:bg-red-50`}>
              Borrar
            </button>
          )}
        </div>
      </div>

      {a.target === 'coordinators' ? (
        <CoordinatorActivityBody a={a} canEdit={canEdit} version={version} onSummary={load} />
      ) : (
        <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Entregadas" value={progressText(s.delivered, s.total)} note={`${s.pct} % de los líderes`} />
        <Tile
          label="Faltan"
          value={s.missing.toLocaleString('es-CO')}
          note={s.missing > 0 ? `en ${countText(s.coordinatorsMissing, 'coordinador', 'coordinadores')}` : '¡A todos!'}
        />
        <Tile
          label="Las entregaron coordinadores"
          value={s.byCoordinators.toLocaleString('es-CO')}
          note={countText(s.coordinators, 'coordinador', 'coordinadores')}
        />
        <Tile
          label="Las entregaron pedagogos"
          value={s.byPedagogos.toLocaleString('es-CO')}
          note={countText(s.pedagogos, 'pedagogo', 'pedagogos')}
        />
      </div>
      {s.former > 0 && (
        <p className="rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink">
          {s.former === 1 ? '1 entrega es' : `${s.former} entregas son`} de líderes que ya no están (se eliminaron o ya no son de los
          coordinadores de esta actividad): sus fotos se guardan en «Ya no es líder» y en su ficha.
        </p>
      )}

      <Segmented
        label="Qué ver"
        value={tab}
        onChange={setTab}
        options={[
          ['coordinators', 'Por coordinador'],
          ['deliverers', 'Por quién entregó'],
          ['leaders', 'Líderes y fotos'],
        ]}
      />

      {tab === 'coordinators' && (
        <CoordinatorsTab
          a={a}
          version={version}
          onPick={(c, state) => showLeaders({ coordinator: c.cedula, coordinatorName: c.name, state, by: null, byName: '', byRole: '' })}
        />
      )}
      {tab === 'deliverers' && (
        <DeliverersTab
          a={a}
          version={version}
          onPick={(d) => showLeaders({ by: d.cedula, byName: d.name, byRole: '', state: 'delivered' })}
        />
      )}
      {tab === 'leaders' && (
        <LeadersTab a={a} filters={filters} setFilters={setFilters} canDelete={canEdit} version={version} onChanged={refresh} />
      )}
        </>
      )}

      {editing && (
        <ActivityFormSheet
          initial={a}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            refresh()
          }}
        />
      )}
    </div>
  )
}

function BackLink({ onBack }) {
  return (
    <button type="button" onClick={onBack} className="h-9 text-[14px] font-medium text-accent hover:underline">
      ‹ Actividades
    </button>
  )
}

function Tile({ label, value, note }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="font-display text-[22px] font-bold tracking-title text-ink leading-tight">{value}</p>
      {note && <p className="text-[12px] text-ink-2">{note}</p>}
    </div>
  )
}

function SearchInput({ value, onChange, placeholder }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-10 w-full sm:w-72 rounded-card-sm border border-hairline bg-surface px-3 text-[14px]"
    />
  )
}

function MoreButton({ state, onMore }) {
  const left = state.total - state.rows.length
  if (left <= 0) return null
  return (
    <button type="button" onClick={onMore} disabled={state.loading} className={`${secondary} w-full text-accent`}>
      {state.loading ? 'Cargando…' : `Ver más (${left.toLocaleString('es-CO')})`}
    </button>
  )
}

// Cómo va cada coordinador: los que más les falta primero
function CoordinatorsTab({ a, version, onPick }) {
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState('missing')
  const [state, more] = usePagedList(`/activities/${a.id}/coordinators`, { search, order }, version)
  const isPhone = useIsPhone()
  return (
    <section aria-label="Por coordinador" className={`${card} py-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar coordinador" />
        <label className="flex items-center gap-2 text-[14px] text-ink-2">
          Ordenar
          <select
            value={order}
            onChange={(e) => setOrder(e.target.value)}
            className="h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink"
          >
            <option value="missing">Los que más les falta</option>
            <option value="progress">Los más avanzados</option>
            <option value="name">Por nombre</option>
          </select>
        </label>
      </div>
      {state.error && <p className="px-4 text-[14px] text-bad">{state.error}</p>}
      {isPhone ? (
        // En el celular, una tarjeta por coordinador (la tabla escondía «Faltan» y el avance)
        <ul className="divide-y divide-hairline border-t border-hairline">
          {state.rows.map((c) => (
            <li key={c.cedula}>
              <button
                type="button"
                onClick={() => onPick(c, c.missing > 0 ? 'missing' : 'delivered')}
                className="w-full px-4 py-3 text-left space-y-1.5"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[15px] font-medium text-ink">{c.name ? titleCaseName(c.name) : 'Sin nombre'}</span>
                  <span className={`text-[13px] font-semibold ${c.missing === 0 ? 'text-ok' : 'text-warn'}`}>
                    {c.missing === 0 ? '¡Todos!' : `Faltan ${c.missing.toLocaleString('es-CO')}`}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="flex-1">
                    <ProgressBar value={c.pct} done={c.missing === 0} />
                  </span>
                  <span className="text-[12px] text-ink-2">
                    {progressText(c.delivered, c.total)} · {c.pct} %
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-[620px] w-full text-[14px]">
            <thead>
              <tr className="border-y border-hairline text-left text-[12px] uppercase tracking-wide text-ink-2">
                <th className="px-4 py-2 font-semibold">Coordinador</th>
                <th className="px-2 py-2 font-semibold">Líderes</th>
                <th className="px-2 py-2 font-semibold">Entregadas</th>
                <th className="px-2 py-2 font-semibold">Faltan</th>
                <th className="px-4 py-2 font-semibold w-[30%]">Avance</th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((c) => (
                <tr key={c.cedula} className="border-b border-hairline/60">
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onPick(c, c.missing > 0 ? 'missing' : 'delivered')}
                      className="font-medium text-ink hover:text-accent text-left"
                    >
                      {c.name ? titleCaseName(c.name) : 'Sin nombre'}
                    </button>
                  </td>
                  <td className="px-2 py-2.5">{c.total.toLocaleString('es-CO')}</td>
                  <td className="px-2 py-2.5">
                    <button type="button" onClick={() => onPick(c, 'delivered')} className="hover:text-accent hover:underline">
                      {c.delivered.toLocaleString('es-CO')}
                    </button>
                  </td>
                  <td className="px-2 py-2.5">
                    <button
                      type="button"
                      onClick={() => onPick(c, 'missing')}
                      className={`font-semibold hover:underline ${c.missing === 0 ? 'text-ok' : 'text-warn'}`}
                    >
                      {c.missing.toLocaleString('es-CO')}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <ProgressBar value={c.pct} done={c.missing === 0} />
                      </div>
                      <span className="w-10 text-right text-[13px] text-ink-2">{c.pct} %</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className="px-4 pt-3 text-[14px] text-ink-2">{search ? 'Ningún coordinador coincide.' : 'Esta actividad no tiene líderes.'}</p>
      )}
      <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-ink-2">
          {state.total > 0 && `${state.rows.length.toLocaleString('es-CO')} de ${state.total.toLocaleString('es-CO')} coordinadores. `}
          Toca un coordinador para ver sus líderes: los que faltan y los entregados.
        </p>
        <div className="w-full sm:w-auto">
          <MoreButton state={state} onMore={more} />
        </div>
      </div>
    </section>
  )
}

// Quién entregó y cuántas
function DeliverersTab({ a, version, onPick }) {
  const [search, setSearch] = useState('')
  const [state, more] = usePagedList(`/activities/${a.id}/deliverers`, { search }, version)
  return (
    <section aria-label="Por quién entregó" className={`${card} py-3`}>
      <div className="px-4 pb-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar quién entregó" />
      </div>
      {state.error && <p className="px-4 text-[14px] text-bad">{state.error}</p>}
      <ul className="divide-y divide-hairline border-t border-hairline">
        {state.rows.map((d) => (
          <li key={d.cedula}>
            <button
              type="button"
              onClick={() => onPick(d)}
              className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-field"
            >
              <span>
                <span className="block text-[15px] font-medium text-ink">{titleCaseName(d.name ?? '') || 'Sin nombre'}</span>
                <span className="block text-[12px] text-ink-2">
                  {d.roleText} · la última {whenText(d.lastAt)}
                </span>
              </span>
              <span className="text-[15px] font-semibold text-ink">
                {d.delivered.toLocaleString('es-CO')} {d.delivered === 1 ? 'entrega' : 'entregas'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className="px-4 pt-3 text-[14px] text-ink-2">{search ? 'Nadie coincide.' : 'Todavía nadie ha entregado.'}</p>
      )}
      <div className="px-4 pt-3">
        <MoreButton state={state} onMore={more} />
      </div>
    </section>
  )
}

// Los líderes con sus fotos: Entregadas, Faltan o «Ya no es líder», con filtros
function LeadersTab({ a, filters, setFilters, canDelete, version, onChanged }) {
  const s = a.summary
  const set = (patch) => setFilters((f) => ({ ...f, ...patch }))
  const params = {
    state: filters.state,
    coordinator: filters.coordinator || undefined,
    byRole: filters.state !== 'missing' ? filters.byRole || undefined : undefined,
    by: filters.state !== 'missing' ? filters.by || undefined : undefined,
    from: filters.state !== 'missing' ? filters.from || undefined : undefined,
    to: filters.state !== 'missing' ? filters.to || undefined : undefined,
    search: filters.search || undefined,
  }
  const [state, more, drop] = usePagedList(`/activities/${a.id}/leaders`, params, version, { pageSize: 24 })
  const [viewer, setViewer] = useState(null)
  const [removing, setRemoving] = useState(null)
  const { openPerson } = usePersonDetail() ?? {}
  const photos = state.rows.filter((r) => r.photoUrl)
  const filtered = !!(filters.coordinator || filters.byRole || filters.by || filters.from || filters.to || filters.search)

  const chips = [
    ['delivered', 'Entregadas', s.delivered],
    ['missing', 'Faltan', s.missing],
    ...(s.former > 0 || filters.state === 'former' ? [['former', 'Ya no es líder', s.former]] : []),
  ]
  return (
    <section aria-label="Líderes y fotos" className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Cuáles ver">
        {chips.map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filters.state === id}
            onClick={() => set({ state: id })}
            className={`h-10 px-4 rounded-full border text-[14px] ${filters.state === id ? 'bg-ink text-white border-ink font-semibold' : 'bg-surface border-hairline text-ink'}`}
          >
            {label} {n.toLocaleString('es-CO')}
          </button>
        ))}
      </div>

      <div className={`${card} p-3 flex flex-wrap items-end gap-3`}>
        <SearchInput value={filters.search} onChange={(v) => set({ search: v })} placeholder="Buscar líder por nombre o cédula" />
        {filters.coordinator && (
          <FilterTag
            text={`Coordinador: ${titleCaseName(filters.coordinatorName) || 'el elegido'}`}
            onClear={() => set({ coordinator: null, coordinatorName: '' })}
          />
        )}
        {filters.state !== 'missing' && (
          <>
            {filters.by ? (
              <FilterTag
                text={`La entregó: ${titleCaseName(filters.byName) || 'la persona elegida'}`}
                onClear={() => set({ by: null, byName: '' })}
              />
            ) : (
              <label className="text-[13px] text-ink-2">
                La entregó
                <select
                  value={filters.byRole}
                  onChange={(e) => set({ byRole: e.target.value })}
                  className="mt-1 block h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink"
                >
                  <option value="">Cualquiera</option>
                  <option value="coordinator">Un coordinador</option>
                  <option value="pedagogo">Un pedagogo</option>
                </select>
              </label>
            )}
            <label className="text-[13px] text-ink-2">
              Desde
              <input
                type="date"
                value={filters.from}
                onChange={(e) => set({ from: e.target.value })}
                className="mt-1 block h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink"
              />
            </label>
            <label className="text-[13px] text-ink-2">
              Hasta
              <input
                type="date"
                value={filters.to}
                onChange={(e) => set({ to: e.target.value })}
                className="mt-1 block h-10 rounded-card-sm border border-hairline bg-surface px-2 text-[14px] text-ink"
              />
            </label>
          </>
        )}
        {filtered && (
          <button
            type="button"
            onClick={() => set({ coordinator: null, coordinatorName: '', byRole: '', by: null, byName: '', from: '', to: '', search: '' })}
            className="h-10 px-3 text-[13px] font-medium text-accent"
          >
            Quitar filtros
          </button>
        )}
      </div>

      <p className="text-[13px] text-ink-2">
        {state.loading && state.rows.length === 0
          ? 'Cargando…'
          : `${state.total.toLocaleString('es-CO')} ${state.total === 1 ? 'líder' : 'líderes'}${filtered ? ' con estos filtros' : ''}.`}{' '}
        {filters.state === 'delivered' && state.total > 0 && 'Las más nuevas primero.'}
      </p>
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}

      {filters.state === 'missing' ? (
        <ul className={`${card} divide-y divide-hairline overflow-hidden`}>
          {state.rows.map((r) => (
            <li key={r.leaderCedula} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span>
                <button
                  type="button"
                  onClick={() => openPerson?.(r.leaderCedula)}
                  className="block text-[15px] font-medium text-ink hover:text-accent text-left"
                >
                  {titleCaseName(r.leaderName ?? '') || 'Sin nombre'}
                </button>
                <span className="block text-[12px] text-ink-2">
                  {[
                    r.coordinatorName ? `Líder de ${titleCaseName(r.coordinatorName)}` : null,
                    r.neighborhood ? `Barrio ${titleCaseName(r.neighborhood)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="text-[12px] font-semibold text-warn bg-amber-50 rounded-badge px-2 py-0.5">Falta</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {state.rows.map((r) => (
            <article key={r.id} className={`${card} overflow-hidden flex flex-col`}>
              <button
                type="button"
                onClick={() => setViewer(photos.findIndex((p) => p.id === r.id))}
                className="h-40 bg-field"
                aria-label={`Ver grande la foto de ${titleCaseName(r.leaderName ?? '')}`}
              >
                {r.thumbUrl ? (
                  <img src={r.thumbUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[12px] text-ink-2">Sin foto</span>
                )}
              </button>
              <div className="p-3 flex-1 flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => openPerson?.(r.leaderCedula)}
                  className="text-[15px] font-semibold text-ink hover:text-accent text-left"
                >
                  {titleCaseName(r.leaderName ?? '') || 'Sin nombre'}
                </button>
                <p className="text-[12px] text-ink-2">
                  {r.state === 'former' ? 'Ya no es líder' : null}
                  {r.state === 'former' && r.coordinatorName ? ' · era de ' : null}
                  {r.state !== 'former' && r.coordinatorName ? 'Líder de ' : null}
                  {r.coordinatorName ? titleCaseName(r.coordinatorName) : null}
                </p>
                <p className="text-[13px] text-ink mt-1">La entregó {byText(r.deliveredByName, r.deliveredByRole)}</p>
                <p className="text-[12px] text-ink-2">{whenText(r.deliveredAt)}</p>
                {r.note && <p className="text-[13px] text-ink italic mt-1">«{r.note}»</p>}
                {canDelete && (
                  <div className="mt-auto pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setRemoving(r)}
                      className="h-9 px-2 text-[13px] font-semibold text-bad hover:underline"
                    >
                      Borrar
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {!state.loading && state.rows.length === 0 && !state.error && (
        <p className={`${card} p-4 text-[14px] text-ink-2`}>
          {filtered
            ? 'Ninguno con estos filtros.'
            : filters.state === 'missing'
              ? '¡Listo! Ya la tienen todos los líderes.'
              : filters.state === 'former'
                ? 'No hay entregas de líderes que ya no estén.'
                : 'Todavía no hay entregas.'}
        </p>
      )}
      <MoreButton state={state} onMore={more} />

      {viewer !== null && viewer >= 0 && (
        <PhotoViewer
          photos={photos.map((p) => ({
            url: p.photoUrl,
            caption: `${titleCaseName(p.leaderName ?? '')} · ${deliveryCaption({ activityName: a.name, byName: p.deliveredByName, byRole: p.deliveredByRole, at: p.deliveredAt })}`,
          }))}
          index={viewer}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
        />
      )}
      {removing && (
        <RemoveDeliverySheet
          a={a}
          row={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            drop((x) => x.id === removing.id)
            setRemoving(null)
            showInfo(`Se borró la entrega de ${titleCaseName(removing.leaderName ?? '')}: vuelve a «Faltan».`)
            onChanged()
          }}
        />
      )}
    </section>
  )
}

function FilterTag({ text, onClear }) {
  return (
    <span className="inline-flex items-center gap-1 h-10 pl-3 pr-1 rounded-full bg-accent/10 text-[13px] text-accent font-medium">
      {text}
      <button type="button" onClick={onClear} aria-label={`Quitar el filtro ${text}`} className="w-8 h-8 rounded-full hover:bg-accent/15">
        ×
      </button>
    </span>
  )
}
