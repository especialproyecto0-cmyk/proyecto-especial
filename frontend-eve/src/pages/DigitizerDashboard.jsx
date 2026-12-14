import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import { LogoutButton } from './AccountControls.jsx'
import { SearchBox, Segmented } from './assignmentsUi.jsx'
import DigitizerPlanilla from './DigitizerPlanilla.jsx'
import DigitizerMyWork from './DigitizerMyWork.jsx'
import VerifyHub from './VerifyHub.jsx'
import OfflineExcelPanel from './OfflineExcelPanel.jsx'
import { OfflineBanner, OfflinePill, OfflineReview } from './OfflineQueueBar.jsx'
import { DeviceReady, InstallCard } from './WorkOffline.jsx'
import useOfflineQueue from '../hooks/useOfflineQueue.js'
import useOpenGroups from '../hooks/useOpenGroups.js'
import { foldText } from '../utils/affiliateSearch.js'
import {
  FEW_COORDINATORS,
  SCOPE_KEYS,
  SCOPE_LABELS,
  coordinatorMeta,
  coordinatorSummaries,
  isStarted,
  lastWorked,
  leaderLine,
  matchesPerson,
  recentCoordinators,
  shareText,
} from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable, ownerOf, pendingText } from '../utils/offlineQueue.js'
import { getKept } from '../utils/offlineData.js'
import { searchMatcher } from '../utils/search.js'

// La pantalla del Digitador (ver backend-eve/src/digitizers): solo sus
// planillas — los líderes (o coordinadores) que el Admin le asignó — y el
// formulario para llenarlas. Nada de informes, exportes ni el resto de la base.
// Sin señal sigue digitando: se guarda en el equipo y se sube solo (useOfflineQueue).
//   #/afiliados            sus líderes          #/afiliados/<cédula>  la planilla de ese líder
//   #/lideres              sus coordinadores    #/lideres/<cédula>    los líderes de ese coordinador
//   #/coordinadores        los coordinadores que él digita (por grupo)
//   #/trabajo              modo planilla: sus planillas por día, con su Excel
//   #/sin-internet         la plantilla de Excel para digitar sin internet, y subirla
const SLUGS = { affiliates: 'afiliados', leaders: 'lideres', coordinators: 'coordinadores', verify: 'verificar', work: 'trabajo', offline: 'sin-internet' }
const TAB_LABELS = { ...SCOPE_LABELS, verify: 'Verificar', work: 'Mi trabajo', offline: 'Sin internet' }
const LIST_STEP = 100

function DigitizerDashboard({ user, onLogout }) {
  useHeartbeat()
  const route = useHashRoute()
  const [me, setMe] = useState(null)
  const [error, setError] = useState('')
  const [leaders, setLeaders] = useState(null)
  const [coordinators, setCoordinators] = useState(null)

  // Su cuenta y sus planillas se guardan en el equipo: sin señal se usa lo
  // guardado (ver utils/offlineData.js). Ya cargadas, un fallo no las borra.
  const hasMe = useRef(false)
  const loadMe = useCallback(() => {
    getKept(() => api.get('/digitizer/me'), 'me')
      .then((data) => {
        hasMe.current = true
        setMe(data)
        setError('')
      })
      .catch((err) => {
        if (hasMe.current) return
        setError(
          isUnreachable(err)
            ? 'Sin señal. La primera vez en este equipo necesitas internet para cargar tus planillas.'
            : err.response?.data?.message || 'No se pudo cargar tu cuenta',
        )
      })
  }, [])
  const loadLeaders = useCallback(() => {
    getKept(() => api.get('/digitizer/leaders'), 'leaders')
      .then(setLeaders)
      .catch(() => {})
  }, [])
  const loadCoordinators = useCallback(() => {
    getKept(() => api.get('/digitizer/coordinators'), 'coordinators')
      .then(setCoordinators)
      .catch(() => {})
  }, [])
  const [reviewing, setReviewing] = useState(false)

  useEffect(() => {
    loadMe()
  }, [loadMe])

  const scope = me?.scope
  useEffect(() => {
    if (scope?.affiliates) loadLeaders()
    if (scope?.leaders) loadCoordinators()
  }, [scope?.affiliates, scope?.leaders, loadLeaders, loadCoordinators])

  // Lo guardado sin señal: al entrar algo, las cifras y las listas al día
  const refresh = useCallback(() => {
    loadMe()
    if (scope?.affiliates) loadLeaders()
    if (scope?.leaders) loadCoordinators()
  }, [scope?.affiliates, scope?.leaders, loadMe, loadLeaders, loadCoordinators])
  const queue = useOfflineQueue(ownerOf(user), { onUploaded: refresh })

  const kinds = scope ? SCOPE_KEYS.filter((k) => scope[k]) : []
  // "Mi trabajo": en modo planilla, o si ya tiene planillas de antes
  // «Sin internet»: para quien digita afiliados
  // «Verificar»: lo que digitan los coordinadores que le asignaron (ver CoordinatorVerify) y
  // las campañas que el Super Admin le asignó para verificar antes de integrarlas (ver VerifyHub)
  const tabs = [
    ...kinds,
    ...(scope?.verify ? ['verify'] : []),
    ...(me && (me.mode === 'sheets' || me.hasSheets) ? ['work'] : []),
    ...(scope?.affiliates ? ['offline'] : []),
  ]
  const [slug, target] = route.path
  const kind = tabs.find((k) => SLUGS[k] === slug) ?? tabs[0]

  function open(nextKind, cedula) {
    navigate({ path: [SLUGS[nextKind], cedula] }, { state: { fromList: true } })
  }
  function backToList() {
    if (window.history.state?.fromList) window.history.back()
    else navigate({ path: [SLUGS[kind]] }, { replace: true })
  }

  // Al guardar (o borrar uno de su planilla, delta -1): las cifras de arriba
  // y, en la lista, solo ese líder o coordinador, en pantalla. La lista
  // entera se recalcula al volver a ella: con cientos de líderes, pedirla en
  // cada guardado pesaba. Un líder nuevo de un coordinador que le tocó
  // completo también sale, al volver, en sus planillas de afiliados.
  const stale = useRef({ leaders: false, coordinators: false })
  function saved(parent, delta = 1) {
    loadMe()
    const now = new Date().toISOString()
    if (kind === 'affiliates') {
      const direct = me?.mode !== 'sheets'
      setLeaders((prev) =>
        prev?.map((l) =>
          l.cedula === parent
            ? { ...l, mine: Math.max(0, l.mine + delta), affiliates: l.affiliates + (direct ? delta : 0), lastAt: delta > 0 ? now : l.lastAt }
            : l,
        ),
      )
      stale.current.leaders = true
    }
    if (kind === 'leaders') {
      setCoordinators((prev) => prev?.map((c) => (c.cedula === parent ? { ...c, leaders: c.leaders + delta, mine: c.mine + delta } : c)))
      stale.current = { leaders: true, coordinators: true }
    }
  }
  const inList = !target
  useEffect(() => {
    if (!inList) return
    if (kind === 'affiliates' && stale.current.leaders) {
      stale.current.leaders = false
      loadLeaders()
    }
    if (kind === 'leaders' && stale.current.coordinators) {
      stale.current.coordinators = false
      loadCoordinators()
    }
  }, [inList, kind, loadLeaders, loadCoordinators])

  const name = me?.name ? titleCaseName(me.name) : (user?.username ?? '')
  const inPlanilla = (kind === 'affiliates' || kind === 'leaders') && target

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-hairline">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-display text-[19px] font-bold tracking-title text-ink leading-tight">
              {kinds.length === 0 && scope?.verify ? 'Verificar' : 'Digitar'}
            </p>
            <p className="text-[12px] text-ink-2 truncate">
              {name}
              {me?.campaign ? ` · ${me.campaign}` : ''}
            </p>
          </div>
          <OfflinePill queue={queue} onOpen={() => setReviewing(true)} />
          <LogoutButton
            onLogout={onLogout}
            message={
              queue.pending.length > 0
                ? `Tienes ${pendingText(queue.pending.length)} sin subir. No se pierden: se suben cuando vuelvas a entrar con tu usuario en este equipo.`
                : undefined
            }
          />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-3">
        <OfflineBanner queue={queue} onOpen={() => setReviewing(true)} />
        {reviewing && <OfflineReview queue={queue} onClose={() => setReviewing(false)} />}
        {error && <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-bad">{error}</p>}
        {!me && !error && <Loading />}

        {me && (
          <>
            {kinds.length > 0 && (
              <div className={`grid gap-2 sm:gap-3 ${scope?.affiliates && leaders?.length ? 'grid-cols-3 lg:max-w-2xl' : 'grid-cols-2 lg:max-w-md'}`}>
                <Tile value={me.today} label="hoy" />
                <Tile value={me.total} label="en total" />
                {scope?.affiliates && leaders?.length > 0 && <LeadersTile leaders={leaders} />}
              </div>
            )}

            {/* Instalar EVE (abre sin internet): en las listas, no encima del formulario
                (en «Sin internet» ya está, con el estado del equipo) */}
            {!inPlanilla && kind !== 'offline' && kind !== 'verify' && <InstallCard />}

            {kinds.length === 0 && !scope?.verify && (
              <Empty title="Tu cuenta no tiene nada para digitar" text="Pídele a quien te creó la cuenta que revise qué puedes digitar." />
            )}

            {tabs.length > 1 && !inPlanilla && (
              <Segmented
                label="Qué digitar"
                options={tabs.map((k) => [k, TAB_LABELS[k]])}
                value={kind}
                onChange={(k) => navigate({ path: [SLUGS[k]] }, { replace: true })}
              />
            )}

            {kind === 'affiliates' &&
              (target ? (
                <LeaderPlanilla cedula={target} leaders={leaders} me={me} queue={queue} onBack={backToList} onSaved={saved} />
              ) : (
                <LeaderList leaders={leaders} onOpen={(cedula) => open('affiliates', cedula)} />
              ))}

            {kind === 'leaders' &&
              (target ? (
                <CoordinatorPlanilla cedula={target} coordinators={coordinators} queue={queue} onBack={backToList} onSaved={saved} />
              ) : (
                <CoordinatorList coordinators={coordinators} onOpen={(cedula) => open('leaders', cedula)} />
              ))}

            {kind === 'coordinators' && <GroupPlanilla queue={queue} onSaved={saved} />}

            {kind === 'verify' && <VerifyHub />}

            {kind === 'work' && <DigitizerMyWork columns={me.columns} name={me.name} />}

            {kind === 'offline' && (
              <>
                <DeviceReady owner={ownerOf(user)} needs={['me', 'leaders']} />
                <OfflineExcelPanel name={me.name} campaign={me.campaign ?? ''} />
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}

function Loading() {
  return (
    <div className="flex justify-center py-16">
      <div className="animate-spin h-8 w-8 border-4 border-purple-600 border-t-transparent rounded-full"></div>
    </div>
  )
}

function Tile({ value, label }) {
  return (
    <div className="rounded-card bg-surface shadow-card-sm px-4 py-3">
      <p className="font-display text-[26px] font-semibold tracking-title text-ink leading-tight">
        {Number(value ?? 0).toLocaleString('es-CO')}
      </p>
      <p className="text-[13px] text-ink-2">{label}</p>
    </div>
  )
}

// Cuántos líderes le tocan y en cuántos ya empezó
function LeadersTile({ leaders }) {
  const started = leaders.filter(isStarted).length
  return (
    <div className="rounded-card bg-surface shadow-card-sm px-4 py-3">
      <p className="font-display text-[26px] font-semibold tracking-title text-ink leading-tight">{leaders.length.toLocaleString('es-CO')}</p>
      <p className="text-[13px] text-ink-2">{leaders.length === 1 ? 'líder te toca' : 'líderes te tocan'}</p>
      <div aria-hidden="true" className="h-1 rounded-full bg-hairline overflow-hidden mt-1.5">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round((started / leaders.length) * 100)}%` }} />
      </div>
      <p className="text-[12px] text-ink-2 mt-1">empezaste {started.toLocaleString('es-CO')}</p>
    </div>
  )
}

function Empty({ title, text }) {
  return (
    <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
      <p className="text-[16px] font-semibold text-ink">{title}</p>
      <p className="text-[14px] text-ink-2 mt-1">{text}</p>
    </div>
  )
}

// Una fila de la lista: nombre, una pista debajo, el número a la derecha y ›
function Row({ title, hint, count, onClick }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="w-full flex items-center gap-3 py-3 text-left hover:bg-field/60 -mx-2 px-2 rounded-card-sm"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold text-ink break-words">{title}</span>
          <span className="block text-[13px] text-ink-2">{hint}</span>
        </span>
        <span className={`text-[18px] font-semibold tabular-nums ${count ? 'text-accent' : 'text-ink-2/50'}`}>
          {Number(count).toLocaleString('es-CO')}
        </span>
        <span aria-hidden="true" className="text-ink-2/60 text-xl leading-none">
          ›
        </span>
      </button>
    </li>
  )
}

const STATUS = [
  ['all', 'Todos'],
  ['todo', 'Sin empezar'],
  ['started', 'Empezados'],
]
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50'

// Sus líderes, por coordinador. Arriba «Seguir donde quedaste»; se filtran
// por coordinador, por si ya empezó y buscando. Tocar uno abre su planilla.
// Con pocos coordinadores (hasta FEW_COORDINATORS) se eligen con botones (en
// el celular) o en la lista de al lado (en el computador); con más, con un
// selector que tiene buscador y «Donde trabajaste hace poco», y en «Todos»
// cada coordinador va plegado (abiertos los que ya empezó, o al buscar).
function LeaderList({ leaders, onOpen }) {
  const [query, setQuery] = useState('')
  const [coordinator, setCoordinator] = useState('all')
  const [status, setStatus] = useState('all')
  const openGroups = useOpenGroups()
  if (!leaders) return <Loading />
  if (leaders.length === 0) {
    return <Empty title="Todavía no tienes planillas" text="Cuando te asignen un coordinador o un líder, aparecen aquí." />
  }

  const summaries = coordinatorSummaries(leaders)
  const many = summaries.length > FEW_COORDINATORS
  const byCoordinator = new Map(summaries.map((g) => [g.coordinatorCedula, g]))
  const pickedCoordinator = byCoordinator.has(coordinator) ? coordinator : 'all'
  const inCoordinator = pickedCoordinator === 'all' ? leaders : leaders.filter((l) => l.coordinatorCedula === pickedCoordinator)
  const counts = {
    all: inCoordinator.length,
    todo: inCoordinator.filter((l) => !isStarted(l)).length,
    started: inCoordinator.filter(isStarted).length,
  }
  const searching = query.trim() !== ''
  const filtered = inCoordinator.filter(
    (l) =>
      (status === 'all' || (status === 'started') === isStarted(l)) &&
      (matchesPerson(l, query) || matchesPerson({ name: l.coordinatorName }, query)),
  )
  const groups = coordinatorSummaries(filtered).map((g) => ({
    key: g.coordinatorCedula ?? 'sin',
    full: byCoordinator.get(g.coordinatorCedula),
    leaders: filtered.filter((l) => l.coordinatorCedula === g.coordinatorCedula),
  }))
  // Plegables: con muchos coordinadores, viendo todos
  const foldable = many && pickedCoordinator === 'all'
  const last = lastWorked(leaders)
  const filters = [
    { key: 'all', label: 'Todos', count: leaders.length, sub: `empezaste ${leaders.filter(isStarted).length}` },
    ...summaries.map((g) => ({
      key: g.coordinatorCedula,
      label: g.coordinatorName || 'Sin coordinador',
      count: g.count,
      sub: many ? coordinatorMeta(g) : `${shareText(g)} · empezaste ${g.started}`,
    })),
  ]
  const recent = new Set(recentCoordinators(leaders))
  const emptyText = searching
    ? `Ningún líder con «${query.trim()}».`
    : status === 'todo'
      ? 'Ya empezaste en todos estos líderes.'
      : 'Todavía no has digitado en ninguno de estos líderes.'

  return (
    <div className="space-y-3">
      {last && (
        <section aria-label="Seguir donde quedaste" className="rounded-card bg-surface shadow-card-sm p-4 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[12rem]">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">Seguir donde quedaste</p>
            <p className="text-[17px] font-semibold text-ink break-words mt-0.5">{titleCaseName(last.name) || last.cedula}</p>
            <p className="text-[13px] text-ink-2">
              Coord. {titleCaseName(last.coordinatorName) || '—'} · {leaderLine(last)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpen(last.cedula)}
            className={`h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover grow sm:grow-0 ${FOCUS}`}
          >
            Abrir su planilla ›
          </button>
        </section>
      )}

      <div className="lg:flex lg:items-start lg:gap-3">
        {!many && summaries.length > 1 && (
          <aside aria-label="Coordinadores" className="hidden lg:block w-72 shrink-0 rounded-card bg-surface shadow-card-sm p-3">
            <p className="px-2 pt-1 pb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Coordinadores</p>
            <ul className="space-y-0.5">
              {filters.map((f) => {
                const active = f.key === pickedCoordinator
                return (
                  <li key={f.key}>
                    <button
                      type="button"
                      onClick={() => setCoordinator(f.key)}
                      aria-pressed={active}
                      className={`w-full flex items-center gap-2 min-h-14 px-3 py-2 rounded-card-sm text-left ${FOCUS} ${active ? 'bg-purple-50 text-purple-700' : 'text-ink hover:bg-field'}`}
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[15px] font-semibold break-words">{f.label}</span>
                        <span className={`block text-[13px] ${active ? 'text-purple-700' : 'text-ink-2'}`}>{f.sub}</span>
                      </span>
                      <span className="text-[15px] font-semibold tabular-nums">{f.count.toLocaleString('es-CO')}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </aside>
        )}

        <section aria-label="Tus líderes" className="flex-1 min-w-0 rounded-card bg-surface shadow-card-sm p-4">
          {!many && summaries.length > 1 && (
            <div role="group" aria-label="Coordinador" className="lg:hidden flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 mb-3">
              {filters.map((f) => {
                const active = f.key === pickedCoordinator
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setCoordinator(f.key)}
                    aria-pressed={active}
                    className={`shrink-0 h-10 px-3.5 rounded-full text-[14px] font-medium whitespace-nowrap border ${FOCUS} ${active ? 'bg-accent border-accent text-white' : 'bg-surface border-hairline text-ink'}`}
                  >
                    {f.label} · {f.count.toLocaleString('es-CO')}
                  </button>
                )
              })}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            {many && <CoordinatorPicker filters={filters} recent={recent} value={pickedCoordinator} onChange={setCoordinator} />}
            <div role="group" aria-label="Qué mostrar" className="grid grid-cols-3 gap-1 rounded-card-sm bg-field p-1 sm:w-80 shrink-0">
              {STATUS.map(([key, label]) => {
                const active = status === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatus(key)}
                    aria-pressed={active}
                    className={`min-h-11 px-1 rounded-[9px] text-[13px] leading-tight ${FOCUS} ${active ? 'bg-surface text-ink font-semibold shadow-card-sm' : 'text-ink-2 font-medium'}`}
                  >
                    {label}
                    <span className="block text-[12px] tabular-nums">{counts[key].toLocaleString('es-CO')}</span>
                  </button>
                )
              })}
            </div>
            <div className="flex-1 min-w-[12rem]">
              <SearchBox value={query} onChange={setQuery} placeholder="Buscar líder o cédula…" />
            </div>
          </div>

          {filtered.length === 0 && <p className="text-[15px] text-ink-2 text-center pt-8 pb-4">{emptyText}</p>}
          <div className={foldable ? 'mt-3 rounded-card-sm border border-hairline divide-y divide-hairline overflow-hidden' : ''}>
            {groups.map((g) => {
              const byDefault = searching || g.full.started > 0
              return (
                <LeaderGroup
                  key={`${pickedCoordinator}-${status}-${g.key}`}
                  summary={g.full}
                  leaders={g.leaders}
                  foldable={foldable}
                  open={!foldable || openGroups.isOpen(g.key, byDefault)}
                  onToggle={() => openGroups.toggle(g.key, byDefault)}
                  onOpen={onOpen}
                />
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}

// Un coordinador en la lista: su nombre con cuántos le tocan y, abierto, sus
// líderes (de a LIST_STEP). foldable: se abre y se cierra tocando el nombre.
function LeaderGroup({ summary, leaders, foldable, open, onToggle, onOpen }) {
  const [shown, setShown] = useState(LIST_STEP)
  const name = titleCaseName(summary.coordinatorName) || 'Sin coordinador'
  return (
    <div>
      {foldable ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={`w-full flex items-center gap-3 px-3 min-h-14 py-2 text-left bg-surface hover:bg-field/60 ${FOCUS}`}
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold text-ink truncate">{name}</span>
            <span className="block text-[13px] text-ink-2">{coordinatorMeta(summary)}</span>
          </span>
          <span aria-hidden="true" className={`text-ink-2/70 text-xl leading-none transition-transform ${open ? 'rotate-90' : ''}`}>
            ›
          </span>
        </button>
      ) : (
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 pt-4 pb-1 border-b border-hairline">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{name}</p>
          <p className="text-[12px] text-ink-2">{coordinatorMeta(summary)}</p>
        </div>
      )}
      {open && (
        <ul className={`divide-y divide-hairline ${foldable ? 'border-t border-hairline bg-field/40 px-3' : ''}`}>
          {leaders.slice(0, shown).map((l) => (
            <LeaderRow key={l.cedula} leader={l} onClick={() => onOpen(l.cedula)} />
          ))}
          {leaders.length > shown && (
            <li>
              <button type="button" onClick={() => setShown((n) => n + LIST_STEP)} className="w-full h-11 text-[14px] font-medium text-accent">
                Ver más ({(leaders.length - shown).toLocaleString('es-CO')})
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

// Elegir coordinador cuando son muchos: un botón que abre un panel con
// buscador, «Donde trabajaste hace poco» y todos de la A a la Z. En el
// computador sale debajo del botón; en el celular, desde abajo de la pantalla.
function CoordinatorPicker({ filters, recent, value, onChange }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const buttonRef = useRef(null)
  const current = filters.find((f) => f.key === value) ?? filters[0]

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function close() {
    setOpen(false)
    setQuery('')
    buttonRef.current?.focus()
  }
  function choose(key) {
    onChange(key)
    close()
  }

  const q = foldText(query.trim())
  const [all, ...coordinators] = filters
  const match = searchMatcher(query)
  const matching = match ? coordinators.filter((f) => match(f.label)) : coordinators
  const recentOnes = q ? [] : coordinators.filter((f) => recent.has(f.key)).sort((a, b) => [...recent].indexOf(a.key) - [...recent].indexOf(b.key))
  // En el computador, el buscador recibe el cursor; en el celular no (abriría el teclado tapando la lista)
  const focusSearch = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 640px)').matches

  const option = (f) => {
    const active = f.key === value
    return (
      <li key={f.key}>
        <button
          type="button"
          onClick={() => choose(f.key)}
          aria-pressed={active}
          className={`w-full flex items-center gap-3 px-4 min-h-12 py-2 text-left ${FOCUS} ${active ? 'bg-purple-50 text-purple-700' : 'text-ink hover:bg-field'}`}
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold truncate">{f.label}</span>
            <span className={`block text-[13px] ${active ? 'text-purple-700' : 'text-ink-2'}`}>{f.sub}</span>
          </span>
          {active && (
            <span aria-hidden="true" className="text-[16px]">
              ✓
            </span>
          )}
        </button>
      </li>
    )
  }

  return (
    <div className="relative sm:w-72 min-w-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`w-full h-11 px-3.5 rounded-card-sm border border-hairline bg-surface flex items-center gap-2 text-left ${FOCUS}`}
      >
        <span className="text-[13px] text-ink-2 shrink-0">Coordinador:</span>
        <span className="flex-1 min-w-0 text-[15px] font-semibold text-ink truncate">{current.label}</span>
        <span aria-hidden="true" className="text-ink-2 text-[12px]">
          ▼
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30 sm:bg-transparent" onClick={close} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Elegir coordinador"
            className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] flex flex-col rounded-t-card bg-surface shadow-card sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-96 sm:max-h-[60vh] sm:rounded-card"
          >
            <div className="flex items-center gap-2 p-3 border-b border-hairline">
              <div className="flex-1 min-w-0">
                <SearchBox value={query} onChange={setQuery} placeholder="Buscar coordinador…" autoFocus={focusSearch} />
              </div>
              <button type="button" onClick={close} className={`h-11 px-3 text-[15px] text-accent sm:hidden ${FOCUS}`}>
                Cerrar
              </button>
            </div>
            <div className="overflow-y-auto pb-2">
              {!q && <ul className="pt-1">{option(all)}</ul>}
              {recentOnes.length > 0 && (
                <>
                  <p className="px-4 pt-3 pb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Donde trabajaste hace poco</p>
                  <ul>{recentOnes.map(option)}</ul>
                </>
              )}
              <p className="px-4 pt-3 pb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                {q ? `${matching.length.toLocaleString('es-CO')} con «${query.trim()}»` : `Todos los coordinadores (${coordinators.length})`}
              </p>
              {matching.length === 0 ? (
                <p className="px-4 py-3 text-[15px] text-ink-2">Ningún coordinador con ese nombre.</p>
              ) : (
                <ul>{matching.map(option)}</ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// Un líder: nombre, sus afiliados y lo suyo, y si ya empezó
function LeaderRow({ leader: l, onClick }) {
  const started = isStarted(l)
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="w-full flex items-center gap-2.5 py-3 text-left hover:bg-field/60 -mx-2 px-2 rounded-card-sm"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold text-ink break-words">{titleCaseName(l.name) || l.cedula}</span>
          <span className="block text-[13px] text-ink-2">{leaderLine(l)}</span>
        </span>
        <span
          className={`shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 ${started ? 'bg-purple-50 text-purple-700' : 'bg-field text-ink-2'}`}
        >
          {started ? 'Empezado' : 'Sin empezar'}
        </span>
        <span aria-hidden="true" className="text-ink-2/60 text-xl leading-none">
          ›
        </span>
      </button>
    </li>
  )
}

// Para quien digita líderes: sus coordinadores
function CoordinatorList({ coordinators, onOpen }) {
  const [query, setQuery] = useState('')
  if (!coordinators) return <Loading />
  if (coordinators.length === 0) {
    return <Empty title="Todavía no tienes coordinadores" text="Cuando te asignen un coordinador, aquí digitas sus líderes." />
  }
  const filtered = coordinators.filter((c) => matchesPerson(c, query))
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4">
      {coordinators.length > 6 && <SearchBox value={query} onChange={setQuery} placeholder="Buscar coordinador…" />}
      <ul className="divide-y divide-hairline">
        {filtered.map((c) => (
          <Row
            key={c.cedula}
            title={c.name || c.cedula}
            hint={
              c.mine ? `tú: ${c.mine} ${c.mine === 1 ? 'líder' : 'líderes'}` : c.leaders ? 'todavía no digitas aquí' : 'sin líderes aún'
            }
            count={c.leaders}
            onClick={() => onOpen(c.cedula)}
          />
        ))}
      </ul>
    </section>
  )
}

// Arriba de la planilla: de quién es y cómo volver a la lista
function PlanillaHeader({ label, title, detail, onBack }) {
  return (
    <div className="rounded-card bg-accent text-white p-4 shadow-card-sm">
      <button type="button" onClick={onBack} className="-ml-1 h-8 px-1 text-[13px] font-medium text-white/85 hover:text-white">
        ‹ Cambiar planilla
      </button>
      <p className="text-[12px] text-white/75 mt-1">{label}</p>
      <p className="text-[19px] font-semibold leading-tight break-words">{title}</p>
      {detail && <p className="text-[13px] text-white/80 mt-0.5">{detail}</p>}
    </div>
  )
}

function NotYours({ onBack, text }) {
  return (
    <div className="rounded-card bg-surface shadow-card-sm p-6 text-center">
      <p className="text-[15px] text-ink">{text}</p>
      <button type="button" onClick={onBack} className="mt-3 h-10 px-4 rounded-full bg-field text-[14px] font-medium text-ink">
        Ver mis planillas
      </button>
    </div>
  )
}

function LeaderPlanilla({ cedula, leaders, me, queue, onBack, onSaved }) {
  if (!leaders) return <Loading />
  const leader = leaders.find((l) => l.cedula === cedula)
  if (!leader) return <NotYours onBack={onBack} text="Ese líder no está entre los tuyos." />
  const count = leader.affiliates
  const inSheets = me.mode === 'sheets'
  return (
    <DigitizerPlanilla
      key={cedula}
      kind="affiliates"
      parent={cedula}
      parentName={leader.name}
      mode={me.mode}
      columns={me.columns}
      queue={queue}
      onSaved={onSaved}
      requiredFields={me.requiredFields}
      header={
        <PlanillaHeader
          label="Planilla de"
          title={leader.name || cedula}
          detail={`Coord. ${leader.coordinatorName || '—'} · ${count.toLocaleString('es-CO')} ${count === 1 ? 'afiliado' : 'afiliados'}${inSheets ? ' en la base' : ''}`}
          onBack={onBack}
        />
      }
    />
  )
}

function CoordinatorPlanilla({ cedula, coordinators, queue, onBack, onSaved }) {
  if (!coordinators) return <Loading />
  const coordinator = coordinators.find((c) => c.cedula === cedula)
  if (!coordinator) return <NotYours onBack={onBack} text="Ese coordinador no está entre los tuyos." />
  const count = coordinator.leaders
  return (
    <DigitizerPlanilla
      key={cedula}
      kind="leaders"
      parent={cedula}
      parentName={coordinator.name}
      queue={queue}
      onSaved={onSaved}
      header={
        <PlanillaHeader
          label="Líderes de"
          title={coordinator.name || cedula}
          detail={`${count.toLocaleString('es-CO')} ${count === 1 ? 'líder' : 'líderes'}`}
          onBack={onBack}
        />
      }
    />
  )
}

// Para quien digita coordinadores: escoge el grupo y digita
function GroupPlanilla({ queue, onSaved }) {
  const [groups, setGroups] = useState(null)
  const [groupCode, setGroupCode] = useState('')

  useEffect(() => {
    getKept(() => api.get('/digitizer/groups'), 'groups')
      .then((data) => {
        setGroups(data)
        if (data.length === 1) setGroupCode(data[0].code)
      })
      .catch(() => {})
  }, [])

  if (!groups) return <Loading />
  if (groups.length === 0)
    return <Empty title="Todavía no hay grupos" text="Los grupos los crea el Admin; cuando haya, aquí digitas sus coordinadores." />
  return (
    <DigitizerPlanilla
      kind="coordinators"
      parent={groupCode}
      parentName={groups.find((g) => g.code === groupCode)?.name ?? ''}
      queue={queue}
      onSaved={onSaved}
      header={
        <div className="rounded-card bg-surface shadow-card-sm p-4">
          <label className="text-xs text-gray-500 block">
            Grupo del coordinador *
            <select
              value={groupCode}
              onChange={(e) => setGroupCode(e.target.value)}
              className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="">Escoge el grupo…</option>
              {groups.map((g) => (
                <option key={g.code} value={g.code}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      }
    />
  )
}

export default DigitizerDashboard
