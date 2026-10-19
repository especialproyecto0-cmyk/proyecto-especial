import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useHashRoute, { navigate } from '../hooks/useHashRoute.js'
import { LogoutButton } from './AccountControls.jsx'
import { SearchBox, Segmented } from './assignmentsUi.jsx'
import DigitizerPlanilla from './DigitizerPlanilla.jsx'
import DigitizerMyWork from './DigitizerMyWork.jsx'
import { SCOPE_KEYS, SCOPE_LABELS, leaderHint, matchesPerson, splitLeaders } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'

// La pantalla del Digitador (ver backend-eve/src/digitizers): solo sus
// planillas — los líderes (o coordinadores) que el Admin le asignó — y el
// formulario para llenarlas. Nada de informes, exportes ni el resto de la base.
//   #/afiliados            sus líderes          #/afiliados/<cédula>  la planilla de ese líder
//   #/lideres              sus coordinadores    #/lideres/<cédula>    los líderes de ese coordinador
//   #/coordinadores        los coordinadores que él digita (por grupo)
//   #/trabajo              modo planilla: sus planillas por día, con su Excel
const SLUGS = { affiliates: 'afiliados', leaders: 'lideres', coordinators: 'coordinadores', work: 'trabajo' }
const TAB_LABELS = { ...SCOPE_LABELS, work: 'Mi trabajo' }
const LIST_STEP = 100

function DigitizerDashboard({ user, onLogout }) {
  useHeartbeat()
  const route = useHashRoute()
  const [me, setMe] = useState(null)
  const [error, setError] = useState('')
  const [leaders, setLeaders] = useState(null)
  const [coordinators, setCoordinators] = useState(null)

  const loadMe = useCallback(() => {
    api
      .get('/digitizer/me')
      .then((res) => setMe(res.data))
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar tu cuenta'))
  }, [])
  const loadLeaders = useCallback(() => {
    api.get('/digitizer/leaders').then((res) => setLeaders(res.data))
  }, [])
  const loadCoordinators = useCallback(() => {
    api.get('/digitizer/coordinators').then((res) => setCoordinators(res.data))
  }, [])

  useEffect(() => {
    loadMe()
  }, [loadMe])

  const scope = me?.scope
  useEffect(() => {
    if (scope?.affiliates) loadLeaders()
    if (scope?.leaders) loadCoordinators()
  }, [scope?.affiliates, scope?.leaders, loadLeaders, loadCoordinators])

  const kinds = scope ? SCOPE_KEYS.filter((k) => scope[k]) : []
  // "Mi trabajo": en modo planilla, o si ya tiene planillas de antes
  const tabs = [...kinds, ...(me && (me.mode === 'sheets' || me.hasSheets) ? ['work'] : [])]
  const [slug, target] = route.path
  const kind = tabs.find((k) => SLUGS[k] === slug) ?? tabs[0]

  function open(nextKind, cedula) {
    navigate({ path: [SLUGS[nextKind], cedula] }, { state: { fromList: true } })
  }
  function backToList() {
    if (window.history.state?.fromList) window.history.back()
    else navigate({ path: [SLUGS[kind]] }, { replace: true })
  }

  // Las cifras y las listas al día: un líder nuevo de un coordinador que le
  // tocó completo también sale en sus planillas de afiliados.
  function saved() {
    loadMe()
    if (scope?.affiliates && kind !== 'coordinators') loadLeaders()
    if (kind === 'leaders') loadCoordinators()
  }

  const name = me?.name ? titleCaseName(me.name) : (user?.username ?? '')
  const inPlanilla = (kind === 'affiliates' || kind === 'leaders') && target

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-hairline">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-display text-[19px] font-bold tracking-title text-ink leading-tight">Digitar</p>
            <p className="text-[12px] text-ink-2 truncate">
              {name}
              {me?.campaign ? ` · ${me.campaign}` : ''}
            </p>
          </div>
          <LogoutButton onLogout={onLogout} />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-3">
        {error && <p className="rounded-card bg-surface shadow-card-sm p-4 text-[14px] text-bad">{error}</p>}
        {!me && !error && <Loading />}

        {me && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:max-w-md">
              <Tile value={me.today} label="hoy" />
              <Tile value={me.total} label="en total" />
            </div>

            {kinds.length === 0 && (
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
                <LeaderPlanilla cedula={target} leaders={leaders} me={me} onBack={backToList} onSaved={saved} />
              ) : (
                <LeaderList leaders={leaders} onOpen={(cedula) => open('affiliates', cedula)} />
              ))}

            {kind === 'leaders' &&
              (target ? (
                <CoordinatorPlanilla cedula={target} coordinators={coordinators} onBack={backToList} onSaved={saved} />
              ) : (
                <CoordinatorList coordinators={coordinators} onOpen={(cedula) => open('leaders', cedula)} />
              ))}

            {kind === 'coordinators' && <GroupPlanilla onSaved={saved} />}

            {kind === 'work' && <DigitizerMyWork columns={me.columns} name={me.name} />}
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

function SectionTitle({ children }) {
  return <p className="pt-3 pb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2 border-b border-hairline">{children}</p>
}

// Sus líderes, por coordinador; los sueltos aparte. Tocar uno abre su planilla.
function LeaderList({ leaders, onOpen }) {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(LIST_STEP)
  if (!leaders) return <Loading />
  if (leaders.length === 0) {
    return <Empty title="Todavía no tienes planillas" text="Cuando te asignen un coordinador o un líder, aparecen aquí." />
  }

  const filtered = leaders.filter((l) => matchesPerson(l, query) || matchesPerson({ name: l.coordinatorName }, query))
  const visible = filtered.slice(0, shown)
  const { groups, loose } = splitLeaders(visible)
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4">
      <SearchBox value={query} onChange={setQuery} placeholder="Buscar líder…" />
      {filtered.length === 0 && <p className="text-[13px] text-ink-2 mt-3">Ningún líder con «{query}».</p>}
      {groups.map((g) => (
        <div key={g.coordinatorCedula}>
          <SectionTitle>Coord. {g.coordinatorName || '—'}</SectionTitle>
          <ul className="divide-y divide-hairline">
            {g.leaders.map((l) => (
              <Row key={l.cedula} title={l.name || l.cedula} hint={leaderHint(l)} count={l.affiliates} onClick={() => onOpen(l.cedula)} />
            ))}
          </ul>
        </div>
      ))}
      {loose.length > 0 && (
        <div>
          <SectionTitle>{groups.length ? 'Otros líderes que te tocan' : 'Tus líderes'}</SectionTitle>
          <ul className="divide-y divide-hairline">
            {loose.map((l) => (
              <Row
                key={l.cedula}
                title={l.name || l.cedula}
                hint={`Coord. ${l.coordinatorName || '—'} · ${leaderHint(l)}`}
                count={l.affiliates}
                onClick={() => onOpen(l.cedula)}
              />
            ))}
          </ul>
        </div>
      )}
      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + LIST_STEP)}
          className="mt-2 w-full h-10 text-[13px] font-medium text-accent"
        >
          Ver más ({(filtered.length - shown).toLocaleString('es-CO')})
        </button>
      )}
    </section>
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

function LeaderPlanilla({ cedula, leaders, me, onBack, onSaved }) {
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
      mode={me.mode}
      columns={me.columns}
      onSaved={onSaved}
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

function CoordinatorPlanilla({ cedula, coordinators, onBack, onSaved }) {
  if (!coordinators) return <Loading />
  const coordinator = coordinators.find((c) => c.cedula === cedula)
  if (!coordinator) return <NotYours onBack={onBack} text="Ese coordinador no está entre los tuyos." />
  const count = coordinator.leaders
  return (
    <DigitizerPlanilla
      key={cedula}
      kind="leaders"
      parent={cedula}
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
function GroupPlanilla({ onSaved }) {
  const [groups, setGroups] = useState(null)
  const [groupCode, setGroupCode] = useState('')

  useEffect(() => {
    api.get('/digitizer/groups').then((res) => {
      setGroups(res.data)
      if (res.data.length === 1) setGroupCode(res.data[0].code)
    })
  }, [])

  if (!groups) return <Loading />
  if (groups.length === 0)
    return <Empty title="Todavía no hay grupos" text="Los grupos los crea el Admin; cuando haya, aquí digitas sus coordinadores." />
  return (
    <DigitizerPlanilla
      kind="coordinators"
      parent={groupCode}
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
