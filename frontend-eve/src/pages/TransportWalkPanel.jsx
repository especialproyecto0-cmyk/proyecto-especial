import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { useCensusOn } from '../hooks/campaignContext.js'
import NoCensusNotice from './NoCensusNotice.jsx'
import PersonLink from './PersonLink.jsx'
import Sheet from './Sheet.jsx'
import { Badge, Kpi, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import {
  calcOutlook,
  googleLine,
  metersText,
  progressText,
  REASONS,
  reasonOf,
  routeUrl,
  searchUrl,
  STATE_ORDER,
  THRESHOLDS,
  usdText,
  walkText,
  WALK_STATES,
} from '../utils/walkDistance.js'
import { searchMatcher } from '../utils/search.js'
import { keptKey } from '../utils/offlineData.js'
import { ownerOf, signedInUser } from '../utils/offlineQueue.js'

// Transporte › Distancia al puesto, a pie como en Google Maps (docs/contexto.md, punto 44;
// backend transport-walk.service.ts). Para toda la campaña o unos coordinadores: ubica cada
// casa, mide el camino a pie hasta su puesto y dice quién necesita transporte. Lo que Google
// no encontró exacto sale en «Revisa la dirección» (se corrige o se pone en el mapa). Antes de
// calcular dice cuánto queda gratis este mes o cuánto cuesta (lo decide el Super Admin).

const MapPointSheet = lazy(() => import('./MapPointSheet.jsx'))
const n = (value) => (value ?? 0).toLocaleString('es-CO')
// A quién escogió quien está adentro (lleva cédulas de coordinadores): con su dueño, se borra al salir y cuando entra
// otra persona (ver forgetKept). Antes quedaba en el equipo y le salía al siguiente (docs/contexto.md, punto 53, tema 12).
const storeKey = () => keptKey(ownerOf(signedInUser()), 'distancia')
const readStore = () => {
  try {
    return JSON.parse(localStorage.getItem(storeKey()) || '{}') ?? {}
  } catch {
    return {}
  }
}
const writeStore = (value) => {
  try {
    localStorage.setItem(storeKey(), JSON.stringify(value))
  } catch {
    // sin guardar: la próxima vez arranca como siempre
  }
}

// even: en el celular, las opciones del mismo ancho (dos columnas) en vez de amontonarse
function Segmented({ label, options, value, onChange, even = false }) {
  const layout = even ? 'grid w-full grid-cols-2 sm:flex sm:w-fit' : 'flex w-fit max-w-full flex-wrap'
  return (
    <div role="group" aria-label={label} className={`${layout} gap-1 rounded-card-sm bg-field p-1`}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 rounded-[9px] px-3 py-1 text-[13px] leading-tight ${value === o.id ? 'bg-surface font-semibold text-ink shadow-card-sm' : 'text-ink-2'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// Escoger coordinadores: los escogidos con ×, y un buscador para agregar
function CoordinatorPicker({ coordinators, chosen, onChange }) {
  const [query, setQuery] = useState('')
  const picked = chosen.map((c) => coordinators?.find((x) => x.cedula === c) ?? { cedula: c, name: c, affiliates: 0 })
  const q = query.trim()
  const match = q.length >= 2 ? searchMatcher(q) : null
  const matches = match ? (coordinators ?? []).filter((c) => !chosen.includes(c.cedula) && match(c.name, c.cedula)).slice(0, 8) : []
  const total = picked.reduce((s, c) => s + (c.affiliates ?? 0), 0)
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {picked.map((c) => (
          <span
            key={c.cedula}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface py-1 pl-3 pr-1 text-[13px]"
          >
            <b className="font-semibold">{titleCaseName(c.name)}</b> · {n(c.affiliates)}
            <button
              type="button"
              aria-label={`Quitar a ${titleCaseName(c.name)}`}
              onClick={() => onChange(chosen.filter((x) => x !== c.cedula))}
              className="h-7 w-7 rounded-full bg-field text-[15px] text-ink-2 hover:text-ink"
            >
              ×
            </button>
          </span>
        ))}
        {picked.length > 0 && (
          <span className="text-[13px] text-ink-2">
            {picked.length === 1 ? '1 coordinador' : `${n(picked.length)} coordinadores`} · {n(total)} afiliados
          </span>
        )}
      </div>
      <div className="relative max-w-md">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="+ Agregar coordinador"
          aria-label="Agregar coordinador"
          className={inputClass}
        />
        {matches.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-card-sm border border-hairline bg-surface shadow-card">
            {matches.map((c) => (
              <li key={c.cedula}>
                <button
                  type="button"
                  onClick={() => {
                    onChange([...chosen, c.cedula])
                    setQuery('')
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-[14px] hover:bg-field"
                >
                  <span>{titleCaseName(c.name)}</span>
                  <span className="text-[12px] text-ink-2">{n(c.affiliates)} afiliados</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// Mientras calcula: cómo va; si se detuvo, por qué
function JobCard({ job, readOnly, onPause }) {
  if (!job || (!job.running && !job.problem)) return null
  if (!job.running)
    return (
      <p role="status" className="rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">
        {job.problem}
      </p>
    )
  const geo = job.phase <= 1
  const done = geo ? job.geoDone : job.walkDone
  const total = geo ? job.geoTotal : job.walkTotal
  const pctDone = total ? Math.round((done / total) * 100) : 0
  return (
    <section aria-label="Calculando" className="space-y-2 rounded-card-sm border border-accent/30 bg-accent/5 px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
        <b>{geo ? 'Ubicando las casas' : 'Midiendo el camino a pie'}</b>
        <span>{progressText(done, total)}</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-2 overflow-hidden rounded-full bg-accent/15"
      >
        <span className="block h-full bg-accent" style={{ width: `${pctDone}%` }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-ink-2">Puedes salir de esta pantalla: sigue solo.</span>
        {!readOnly && (
          <button type="button" onClick={onPause} className={secondaryButton}>
            Pausar
          </button>
        )}
      </div>
    </section>
  )
}

// Antes de calcular: cuántos, lo gratis que queda y lo que cuesta
function CalcSheet({ summary, scopeText, onClose, onStart }) {
  const o = calcOutlook(summary)
  const [starting, setStarting] = useState(false)
  const c = summary?.counts ?? {}
  const skipped = (c.no_address ?? 0) + (c.no_census ?? 0) + (c.no_place ?? 0) + (c.check ?? 0)
  async function start() {
    setStarting(true)
    try {
      await onStart()
    } finally {
      setStarting(false)
    }
  }
  const free = o.cost === 0
  return (
    <Sheet title="Calcular la distancia a pie" subtitle={scopeText} onClose={onClose}>
      <div className="space-y-3">
        <dl className="divide-y divide-hairline rounded-card-sm border border-hairline">
          <div className="flex items-baseline gap-3 px-3.5 py-3">
            <dt className="min-w-0 flex-1">
              <b className="block text-[14px]">Ubicar las casas que faltan</b>
              <span className="text-[12px] text-ink-2">
                {n(o.toLocate)} · te quedan {n(o.free.geocode)} gratis este mes
              </span>
            </dt>
          </div>
          <div className="flex items-baseline gap-3 px-3.5 py-3">
            <dt className="min-w-0 flex-1">
              <b className="block text-[14px]">Medir el camino a pie hasta el puesto</b>
              <span className="text-[12px] text-ink-2">
                hasta {n(o.toMeasure)} · te quedan {n(o.free.route)} gratis este mes
              </span>
            </dt>
          </div>
          {skipped > 0 && (
            <div className="px-3.5 py-3">
              <b className="block text-[14px] text-ink-2">No se miden</b>
              <span className="text-[12px] text-ink-2">
                {n(skipped)}: sin dirección, sin puesto, con el puesto sin ubicar o para revisar la dirección. Salen aparte para
                corregirlos.
              </span>
            </div>
          )}
          <div className={`flex items-baseline gap-3 px-3.5 py-3 ${free ? 'bg-green-50' : 'bg-field'}`}>
            <dt className="flex-1 text-[15px] font-semibold">{free ? 'Cuesta' : 'Más o menos'}</dt>
            <dd className={`text-[20px] font-semibold ${free ? 'text-green-800' : 'text-ink'}`}>{usdText(o.cost)}</dd>
          </div>
        </dl>
        {o.nothing ? (
          <p className="rounded-card-sm bg-field px-3.5 py-2.5 text-[14px] text-ink-2">
            No hay nada nuevo que ubicar ni medir: lo ya medido no se vuelve a gastar.
          </p>
        ) : o.fits ? (
          <p className="rounded-card-sm bg-green-50 px-3.5 py-2.5 text-[14px] text-green-900">
            {o.mode === 'free' ? 'Todo entra en lo gratis de este mes.' : 'Todo entra en lo gratis y el tope de este mes.'}
          </p>
        ) : (
          <p className="rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">
            No alcanza para todo este mes: la app mide hasta donde alcance, se detiene sola y lo demás sigue el 1.º del mes siguiente (o cuando
            el Super Admin suba el tope). {o.mode === 'free' && 'No se cobra nada.'}
          </p>
        )}
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
          <li>Lo ya medido no se vuelve a gastar: solo se mide otra vez si cambia la dirección o el puesto.</li>
          <li>Puedes cerrar esto y seguir trabajando: sigue solo.</li>
          {!free && <li>Es el precio de lista de Google; la cuenta real puede variar un poco.</li>}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancelar
          </button>
          <button type="button" onClick={start} disabled={o.nothing || starting} className={primaryButton}>
            {starting ? 'Arrancando…' : free ? 'Calcular · gratis' : `Calcular · unos ${usdText(o.cost)}`}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// La lista de afiliados, de a 100 (en el celular, tarjetas)
function WalkList({ scope, threshold, counts, reloadKey, onPlaceHome, readOnly }) {
  const [state, setState] = useState('')
  const [leader, setLeader] = useState('')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [leaders, setLeaders] = useState([])
  const [data, setData] = useState(null)
  const detail = usePersonDetail()

  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])
  useEffect(() => {
    api
      .get('/transport/walk/leaders', { params: { coordinators: scope || undefined } })
      .then((r) => setLeaders(r.data))
      .catch(() => setLeaders([]))
  }, [scope])
  useEffect(() => {
    let alive = true
    api
      .get('/transport/walk/report', {
        params: {
          coordinators: scope || undefined,
          threshold,
          state: state || undefined,
          leader: leader || undefined,
          q: q || undefined,
          page,
        },
      })
      .then((r) => alive && setData(r.data))
      .catch((err) => alive && showError('No se pudo cargar la lista', err))
    return () => {
      alive = false
    }
  }, [scope, threshold, state, leader, q, page, reloadKey])

  const pick = (fn) => (value) => {
    fn(value)
    setPage(1)
  }
  const rows = data?.rows ?? []
  const from = data ? (data.page - 1) * data.pageSize + 1 : 0
  const to = data ? Math.min(data.total, data.page * data.pageSize) : 0
  const total = Object.values(counts ?? {}).reduce((s, v) => s + v, 0)
  const isCheck = state === 'check'

  return (
    <section aria-label="Afiliados" className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[200px] flex-col gap-1 text-[12px] text-ink-2">
          Líder
          <select value={leader} onChange={(e) => pick(setLeader)(e.target.value)} className={inputClass}>
            <option value="">Todos</option>
            {leaders.map((l) => (
              <option key={l.cedula} value={l.cedula}>
                {titleCaseName(l.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[12px] text-ink-2">
          Buscar
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
            placeholder="Nombre, cédula o dirección"
            className={inputClass}
          />
        </label>
      </div>
      <div role="group" aria-label="Cuáles ver" className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { id: '', label: 'Todos', count: total },
          ...STATE_ORDER.filter((s) => counts?.[s]).map((s) => ({ id: s, label: WALK_STATES[s].label, count: counts[s] })),
        ].map((c) => (
          <button
            key={c.id || 'all'}
            type="button"
            aria-pressed={state === c.id}
            onClick={() => pick(setState)(c.id)}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${state === c.id ? 'bg-ink font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
          >
            {c.label} {n(c.count)}
          </button>
        ))}
      </div>
      {isCheck && (
        <p className="rounded-card-sm bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
          Google no encontró la casa exacta: la puso en el centro de la calle, del barrio o de la ciudad. Mientras no se corrijan, no se
          miden ni cuentan como «necesita» o «no necesita». Las direcciones tipo «Mz 12 Lt 4» o «al lado de la tienda» casi nunca las
          encuentra: para esas, el mapa.
        </p>
      )}
      {!data ? (
        <p className="text-[14px] text-ink-2">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="text-[14px] text-ink-2">Nadie con ese filtro.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-card-sm border border-hairline md:block">
            <table className="w-full min-w-[960px] text-[13px]">
              <thead>
                <tr className="bg-field text-left text-[12px] font-semibold text-ink-2">
                  <th className="px-3 py-2">Afiliado</th>
                  <th className="px-3 py-2">Dirección</th>
                  <th className="px-3 py-2">Puesto</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right">A pie</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right">En línea recta</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.cedula} className="border-t border-hairline align-top">
                    <td className="min-w-[170px] px-3 py-2.5">
                      <PersonLink cedula={r.cedula} className="font-semibold">
                        {titleCaseName(r.name)}
                      </PersonLink>
                      <span className="block text-[12px] text-ink-2">líder {titleCaseName(r.leaderName)}</span>
                    </td>
                    <td className="min-w-[190px] px-3 py-2.5 text-ink-2">
                      {r.address || '—'}
                      {r.neighborhood && <span className="text-ink-2/70"> · {titleCaseName(r.neighborhood)}</span>}
                      {r.state === 'check' && (
                        <span className="block text-[12px] font-semibold text-[#8A4B00]">{REASONS[reasonOf(r)]}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-ink-2">
                      {r.place ? titleCaseName(r.place) : '—'}
                      {r.placeAddress && <span className="block text-[12px] text-ink-2/80">{r.placeAddress}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">{walkText(r.walkMeters, r.walkSeconds)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-ink-2">
                      {r.state === 'check' || r.state === 'no_place' ? '—' : metersText(r.straightMeters)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={WALK_STATES[r.state]?.tone}>{WALK_STATES[r.state]?.label ?? r.state}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <RowActions row={r} readOnly={readOnly} onPlaceHome={onPlaceHome} detail={detail} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-hairline md:hidden">
            {rows.map((r) => (
              <li key={r.cedula} className="space-y-1 py-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <PersonLink cedula={r.cedula} className="font-semibold">
                      {titleCaseName(r.name)}
                    </PersonLink>
                    <span className="block text-[12px] text-ink-2">
                      {r.address || 'Sin dirección'} · {r.place ? titleCaseName(r.place) : 'sin puesto'}
                    </span>
                    {r.placeAddress && <span className="block text-[12px] text-ink-2/80">Puesto: {r.placeAddress}</span>}
                  </div>
                  <Badge tone={WALK_STATES[r.state]?.tone}>{WALK_STATES[r.state]?.label ?? r.state}</Badge>
                </div>
                {r.walkMeters !== null && (
                  <p className="text-[13px]">
                    <b>{walkText(r.walkMeters, r.walkSeconds)}</b> a pie{' '}
                    <span className="text-ink-2">· {metersText(r.straightMeters)} en línea recta</span>
                  </p>
                )}
                {r.state === 'check' && <p className="text-[12px] font-semibold text-[#8A4B00]">{REASONS[reasonOf(r)]}</p>}
                <RowActions row={r} readOnly={readOnly} onPlaceHome={onPlaceHome} detail={detail} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
            <span>«Ver la ruta» abre Google Maps con el camino a pie. No cuesta.</span>
            <span className="flex items-center gap-2">
              Mostrando {n(from)}–{n(to)} de {n(data.total)}
              <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className={secondaryButton}>
                ‹
              </button>
              <button type="button" onClick={() => setPage((p) => p + 1)} disabled={to >= data.total} className={secondaryButton}>
                ›
              </button>
            </span>
          </div>
        </>
      )}
    </section>
  )
}

function RowActions({ row, readOnly, onPlaceHome, detail }) {
  const url = routeUrl(row.home, row.placePoint)
  if ((row.state === 'needs' || row.state === 'ok') && url)
    return (
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center text-[13px] font-semibold text-accent">
        Ver la ruta ↗
      </a>
    )
  if (row.state !== 'check' || readOnly) return null
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={() => onPlaceHome(row)}
        className="inline-flex min-h-9 items-center rounded-full bg-accent px-3.5 text-[13px] font-semibold text-white hover:bg-accent-hover"
      >
        Poner en el mapa
      </button>
      {detail && (
        <button
          type="button"
          onClick={() => detail.openPerson(row.cedula)}
          className="min-h-9 text-[13px] font-semibold text-accent hover:underline"
        >
          Corregir la dirección
        </button>
      )}
    </span>
  )
}

// Sin censo (el Super Admin se lo quitó a la campaña, punto 67) no hay puesto contra el que medir
export default function TransportWalkPanel(props) {
  return useCensusOn() ? (
    <WalkPanel {...props} />
  ) : (
    <NoCensusNotice because="Sin el cruce no se sabe a qué puesto va cada afiliado, por eso no se puede medir la distancia." />
  )
}

function WalkPanel({ readOnly = false, onOpenPlaces }) {
  const [mode, setMode] = useState(() => (readStore().mode === 'all' ? 'all' : 'some'))
  const [chosen, setChosen] = useState(() =>
    Array.isArray(readStore().chosen) ? readStore().chosen.filter((c) => typeof c === 'string') : [],
  )
  const [threshold, setThreshold] = useState(() => (THRESHOLDS.includes(readStore().threshold) ? readStore().threshold : 1000))
  const [coordinators, setCoordinators] = useState(null)
  const [summary, setSummary] = useState(null)
  const [calcOpen, setCalcOpen] = useState(false)
  const [placing, setPlacing] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => writeStore({ mode, chosen, threshold }), [mode, chosen, threshold])
  useEffect(() => {
    api
      .get('/transport/walk/coordinators')
      .then((r) => setCoordinators(r.data))
      .catch((err) => showError('No se pudieron cargar los coordinadores', err))
  }, [])

  const scope = mode === 'all' ? '' : chosen.join(',')
  const ready = mode === 'all' || chosen.length > 0
  const loadSummary = useCallback(() => {
    if (!ready) return Promise.resolve()
    return api
      .get('/transport/walk/summary', { params: { coordinators: scope || undefined, threshold } })
      .then((r) => setSummary({ ...r.data, scope }))
      .catch((err) => showError('No se pudo cargar la distancia al puesto', err))
  }, [ready, scope, threshold])
  useEffect(() => {
    loadSummary()
  }, [loadSummary])

  const current = ready && summary?.scope === scope ? summary : null
  const running = Boolean(current?.job?.running)
  useVisibleInterval(() => {
    if (running) loadSummary().then(() => setReloadKey((k) => k + 1))
  }, 3000)

  const allCount = (coordinators ?? []).reduce((s, c) => s + c.affiliates, 0)
  const names = chosen.map((c) => titleCaseName(coordinators?.find((x) => x.cedula === c)?.name ?? c))
  const scopeText =
    mode === 'all' ? `Toda la campaña · ${n(current?.total ?? allCount)} afiliados` : `${names.join(', ')} · ${n(current?.total)} afiliados`
  const counts = current?.counts
  const google = current?.google
  const canCalc = !readOnly && ready && google?.enabled && !running

  async function startCalc() {
    try {
      const r = await api.post('/transport/walk/calculate', { coordinators: mode === 'all' ? undefined : chosen })
      setCalcOpen(false)
      if (!r.data?.started) showSuccess('Ya hay un cálculo en curso para esta campaña: sigue solo.', 'Calculando')
      await loadSummary()
    } catch (err) {
      showError('No se pudo calcular', err)
    }
  }
  async function pause() {
    try {
      await api.post('/transport/walk/pause')
      await loadSummary()
    } catch (err) {
      showError('No se pudo pausar', err)
    }
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-[1_1_420px]">
            <h2 className="text-[18px] font-semibold text-ink">Distancia a pie al puesto</h2>
            <p className="text-[14px] text-ink-2">
              De la casa de cada afiliado a su puesto, caminando por las calles, como en Google Maps. Se mide una vez y otra vez solo si
              cambia la dirección o el puesto.
            </p>
          </div>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            {!readOnly && (
              <button type="button" onClick={() => setCalcOpen(true)} disabled={!canCalc} className={primaryButton}>
                {running ? 'Calculando…' : current ? `Calcular · ${n(current.total)} afiliados` : 'Calcular'}
              </button>
            )}
            {google && (
              <span className={`text-[12px] ${google.enabled ? 'font-semibold text-green-800' : 'text-bad'}`}>{googleLine(google)}</span>
            )}
          </div>
        </div>

        <div className="space-y-2 rounded-card-sm bg-field/60 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold">¿De quién?</span>
            <Segmented
              even
              label="De quién"
              value={mode}
              onChange={setMode}
              options={[
                { id: 'all', label: `Toda la campaña · ${n(allCount)}` },
                { id: 'some', label: 'Unos coordinadores' },
              ]}
            />
          </div>
          {mode === 'some' && <CoordinatorPicker coordinators={coordinators} chosen={chosen} onChange={setChosen} />}
        </div>

        {!ready && <p className="text-[14px] text-ink-2">Escoge uno o varios coordinadores para ver y calcular su distancia al puesto.</p>}
        {current && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
            <span>
              <b className="text-ink">{n(current.total)}</b> afiliados
            </span>
            <span>
              <b className="text-accent">{n(current.measured)}</b> medidos a pie
            </span>
            {counts.check > 0 && (
              <span>
                <b className="text-[#8A4B00]">{n(counts.check)}</b> revisa la dirección
              </span>
            )}
            {counts.pending > 0 && (
              <span>
                <b className="text-ink">{n(counts.pending)}</b> falta medir
              </span>
            )}
            {counts.no_address > 0 && (
              <span>
                <b className="text-ink">{n(counts.no_address)}</b> sin dirección
              </span>
            )}
            {counts.no_census > 0 && (
              <span>
                <b className="text-ink">{n(counts.no_census)}</b> sin puesto (no se han cruzado con el censo)
              </span>
            )}
            {counts.no_place > 0 && (
              <span>
                <b className="text-ink">{n(counts.no_place)}</b> con el puesto sin ubicar
              </span>
            )}
          </div>
        )}
        <JobCard job={current?.job} readOnly={readOnly} onPause={pause} />
      </section>

      {current && (
        <>
          <section className="flex flex-wrap items-center gap-3 rounded-card bg-surface p-4 shadow-card-sm">
            <span className="text-[14px] font-semibold">Necesita transporte si camina más de</span>
            <Segmented
              label="Límite"
              value={threshold}
              onChange={setThreshold}
              options={THRESHOLDS.map((t) => ({ id: t, label: metersText(t) }))}
            />
            <span className="text-[13px] text-ink-2">Cambiarlo no cuesta: la distancia ya está guardada.</span>
          </section>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              value={counts.needs}
              label={`necesitan transporte${current.measured ? ` · ${Math.round((counts.needs / current.measured) * 100)} % de los medidos` : ''}`}
              tone="bad"
            />
            <Kpi value={counts.ok} label="no necesitan" tone="ok" />
            <Kpi
              value={counts.check}
              label="revisa la dirección: Google no encontró la casa exacta"
              tone={counts.check ? 'warn' : undefined}
            />
            <button type="button" onClick={onOpenPlaces} className="grid text-left" disabled={!onOpenPlaces}>
              <Kpi value={counts.no_place} label="con el puesto sin ubicar ›" />
            </button>
          </div>
          <WalkList
            scope={scope}
            threshold={threshold}
            counts={counts}
            reloadKey={`${reloadKey}-${current.measured}-${counts.check}`}
            readOnly={readOnly}
            onPlaceHome={setPlacing}
          />
        </>
      )}

      {calcOpen && current && <CalcSheet summary={current} scopeText={scopeText} onClose={() => setCalcOpen(false)} onStart={startCalc} />}
      {placing && (
        <Suspense fallback={null}>
          <MapPointSheet
            title="Poner la casa en el mapa"
            subtitle={`${titleCaseName(placing.name)} · ${placing.address ?? ''}`}
            start={placing.home}
            approximate
            help="Busca la casa en el mapa (acerca con + y arrastra) y toca justo donde queda."
            note="El punto queda fijo para esta persona. Si después le cambian la dirección, vuelve a salir en «Revisa la dirección»."
            saveLabel="Guardar el punto"
            address={
              [placing.address, placing.neighborhood && titleCaseName(placing.neighborhood), placing.municipality && titleCaseName(placing.municipality)]
                .filter(Boolean)
                .join(' · ') || null
            }
            // Con la dirección limpia (la que se le manda a Google) y el municipio: con el barrio y el bloque, Google Maps
            // muestra una zona y no el punto (punto 81)
            search={placing.address ? searchUrl([placing.searchAddress ?? placing.address, placing.municipality, 'Colombia']) : null}
            onClose={() => setPlacing(null)}
            onSave={async (point) => {
              await api.patch(`/transport/walk/home/${encodeURIComponent(placing.cedula)}`, point)
              setPlacing(null)
              showSuccess('Queda puesta en el mapa. Se mide con el próximo «Calcular».', 'Listo')
              await loadSummary()
              setReloadKey((k) => k + 1)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
