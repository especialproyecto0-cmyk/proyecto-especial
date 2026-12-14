import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { showError } from '../utils/notice.js'
import { parseHash } from '../utils/hashRoute.js'
import {
  ADMIN_FILTERS,
  currentUsername,
  KIND,
  PLATFORM_FILTERS,
  RANGES,
  adminTiles,
  deviceLine,
  groupByDay,
  historyParams,
  platformTiles,
  roleText,
  timeText,
  warnTag,
  whenText,
} from '../utils/sensitiveLog.js'
import { titleCaseName } from '../utils/homeSummary.js'

// El «Historial» de lo delicado (docs/contexto.md, punto 11): Admin › Administración › Historial
// (scope 'admin': su campaña, sin nada del Super Admin) y Super Admin › Seguridad (scope
// 'platform': todas las campañas, también lo suyo). Lista por día, de a 50, con el detalle al lado
// en el computador y en una ventana en el celular. Nadie puede borrar ni cambiar lo anotado.

const BIG = 1000
const n = (v) => (v ?? 0).toLocaleString('es-CO')

function useWide() {
  const query = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => window.matchMedia?.(query).matches ?? true)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const onChange = () => setWide(m.matches)
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [])
  return wide
}

function KindBadge({ kind }) {
  const k = KIND[kind] ?? KIND.config
  return <span className={`inline-block text-[12px] font-semibold px-2 py-0.5 rounded-md ${k.badge}`}>{k.label}</span>
}

function Tags({ tags }) {
  if (!tags?.length) return null
  return (
    <span className="flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <span
          key={t}
          className={`text-[13px] px-2.5 py-0.5 rounded-full ${warnTag(t) ? 'bg-amber-50 text-amber-900' : 'bg-field text-ink-2'}`}
        >
          {t}
        </span>
      ))}
    </span>
  )
}

// «Tú» en lo del mismo Super Admin que está mirando (puede haber más de uno)
const whoName = (e, platform) =>
  e.bySuperAdmin && platform && e.actorUsername && e.actorUsername === currentUsername()
    ? 'Tú'
    : (e.actorName ?? e.actorUsername ?? 'Alguien')
const whoRole = (e) => (e.bySuperAdmin ? 'Super Admin' : roleText(e.actorRole))

function EntryRow({ entry, platform, selected, onSelect }) {
  const device = deviceLine(entry.device)
  return (
    <button
      type="button"
      onClick={() => onSelect(entry.id)}
      aria-pressed={selected}
      className={`w-full text-left bg-surface rounded-card-sm border-2 px-4 py-3 flex gap-3 items-start transition-colors ${
        selected ? 'border-accent bg-blue-50/40' : 'border-transparent shadow-card-sm hover:bg-field'
      }`}
    >
      <span className="w-[68px] shrink-0 text-[14px] font-semibold text-ink pt-0.5">{timeText(entry.at)}</span>
      <span className="flex-1 min-w-0 space-y-1.5">
        <span className="flex flex-wrap items-center gap-2">
          <KindBadge kind={entry.kind} />
          <span className="text-[14px] text-ink-2">
            <b className="font-semibold text-ink">{whoName(entry, platform)}</b>
            {whoRole(entry) ? ` · ${whoRole(entry)}` : ''}
          </span>
        </span>
        {platform && entry.campaignName && <span className="block text-[13px] font-medium text-ink-2">{entry.campaignName}</span>}
        <span className="block text-[15px] font-medium text-ink leading-snug">{entry.title}</span>
        <Tags tags={entry.tags} />
        {device && <span className="block text-[13px] text-ink-2">{device}</span>}
      </span>
      <span aria-hidden="true" className="text-xl text-ink-2/60 shrink-0">
        ›
      </span>
    </button>
  )
}

function EntryDetail({ entry, platform, onOnlyWho, onClose, closeLabel = true }) {
  const rows = [
    ...(entry.facts ?? []),
    { k: 'Cuándo', v: whenText(entry.at) },
    ...(deviceLine(entry.device) ? [{ k: 'Desde', v: deviceLine(entry.device) }] : []),
    ...(platform && entry.campaignName ? [{ k: 'Campaña', v: entry.campaignName }] : []),
  ]
  const big = entry.kind === 'descarga' && (entry.hasPhone || entry.hasAddress) && (entry.people ?? 0) > BIG
  const who = whoName(entry, platform)
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <KindBadge kind={entry.kind} />
        {closeLabel && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar el detalle"
            className="w-11 h-11 rounded-full bg-field text-ink-2 hover:text-ink flex items-center justify-center"
          >
            ✕
          </button>
        )}
      </div>
      <h3 className="text-[19px] font-semibold text-ink leading-snug">{entry.title}</h3>
      <p className="text-[14px] text-ink-2">
        <b className="font-semibold text-ink">{who}</b>
        {whoRole(entry) ? ` · ${whoRole(entry)}` : ''}
      </p>
      <dl className="border-t border-hairline">
        {rows.map((r) => (
          <div key={`${r.k}-${r.v}`} className="py-2.5 border-b border-hairline">
            <dt className="text-[13px] text-ink-2">{r.k}</dt>
            <dd className="text-[15px] text-ink leading-snug break-words">{r.v}</dd>
          </div>
        ))}
      </dl>
      {big && !platform && (
        <p className="rounded-card-sm bg-amber-50 text-amber-900 text-[14px] leading-snug px-3.5 py-3">
          Lleva celulares o direcciones de {n(entry.people)} personas. Si no esperabas esta descarga, habla con {who}; si hace falta,
          cámbiale la clave en Credenciales (eso cierra todas sus sesiones).
        </p>
      )}
      {!platform && entry.actorUsername && (
        <button
          type="button"
          onClick={() => onOnlyWho(entry.actorUsername)}
          className="w-full min-h-11 rounded-card-sm border border-hairline bg-surface text-accent font-medium hover:bg-field"
        >
          Ver todo lo de {who}
        </button>
      )}
      <p className="text-[12px] text-ink-2">Esta anotación no se puede borrar ni cambiar.</p>
    </div>
  )
}

// Desde el aviso del Inicio: #/historial?ver=<id> abre esa acción (de los últimos 30 días)
const linkedId = () => Number(parseHash(window.location.hash).query.ver) || null

export default function HistoryView({ scope = 'admin' }) {
  const platform = scope === 'platform'
  const base = platform ? '/platform/history' : '/history'
  const wide = useWide()
  const [initialSelect] = useState(() => (platform ? null : linkedId()))
  const [filters, setFilters] = useState({
    kind: '',
    who: '',
    range: initialSelect ? '30' : '7',
    custom: {},
    q: '',
    campaignId: '',
    big: false,
  })
  const q = useDeferredValue(filters.q)
  const [reload, setReload] = useState(0)
  // Lo que llegó del servidor y para qué búsqueda: mientras llega lo nuevo, se sigue viendo lo de antes
  const [state, setState] = useState({ key: null, data: null, error: false })
  const [more, setMore] = useState(false)
  const [selectedId, setSelectedId] = useState(initialSelect)
  const [downloading, setDownloading] = useState(false)

  const params = useMemo(() => historyParams({ ...filters, q }), [filters, q])
  const key = `${base}|${JSON.stringify(params)}|${reload}`

  useEffect(() => {
    let cancelled = false
    api
      .get(base, { params })
      .then((res) => !cancelled && setState({ key, data: res.data, error: false }))
      .catch(() => !cancelled && setState((s) => ({ key, data: s.data, error: true })))
    return () => {
      cancelled = true
    }
  }, [base, params, key])

  const loading = state.key !== key
  const data = state.data
  const error = !loading && state.error
  const load = () => setReload((r) => r + 1)

  async function loadMore() {
    if (!data?.next) return
    setMore(true)
    try {
      const res = await api.get(base, { params: { ...params, before: data.next } })
      setState((st) => ({ ...st, data: { ...st.data, entries: [...st.data.entries, ...res.data.entries], next: res.data.next } }))
    } catch (err) {
      showError('No se pudieron traer las de antes', err)
    } finally {
      setMore(false)
    }
  }

  async function download() {
    setDownloading(true)
    try {
      const res = await api.get(`${base}/export.xlsx`, { params, responseType: 'blob' })
      const name = /filename="([^"]+)"/.exec(res.headers?.['content-disposition'] ?? '')?.[1] ?? 'historial.xlsx'
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el historial', err)
    } finally {
      setDownloading(false)
    }
  }

  const set = (patch) => setFilters((f) => ({ ...f, ...patch }))
  const entries = useMemo(() => data?.entries ?? [], [data])
  const groups = useMemo(() => groupByDay(entries), [entries])
  const selected = entries.find((e) => e.id === selectedId) ?? null
  const tiles = platform ? platformTiles(data?.summary) : adminTiles(data?.summary)
  const kinds = platform ? PLATFORM_FILTERS : ADMIN_FILTERS
  const rangeLabel = RANGES.find(([id]) => id === filters.range)?.[1] ?? ''
  const shown = entries.length
  const result = loading
    ? 'Buscando…'
    : `${shown === 1 ? '1 acción' : `${n(shown)}${data?.next ? ' o más' : ''} acciones`}${filters.range === 'custom' ? '' : ` · ${rangeLabel.toLowerCase()}`}`
  const onlyWho = (who) => {
    set({ who, kind: '' })
    if (!wide) setSelectedId(null)
  }
  const field = 'w-full min-h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink'
  const label = 'flex flex-col gap-1.5 text-[13px] text-ink-2 min-w-0'

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-[1_1_380px]">
          <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">
            {platform ? 'Historial de lo delicado' : 'Historial'}
          </h2>
          <p className="text-[15px] sm:text-[17px] text-ink-2 mt-1 max-w-[680px]">
            {platform
              ? 'Lo que ve cada Admin, de todas las campañas juntas, y además lo tuyo como soporte, que el Admin no ve. Nadie lo puede borrar ni cambiar.'
              : 'Quién descargó, borró, pasó o cambió permisos en la campaña, y desde qué equipo. Nadie lo puede borrar ni cambiar.'}
          </p>
        </div>
        <button
          type="button"
          onClick={download}
          disabled={downloading}
          className="min-h-11 px-4 rounded-card-sm border border-hairline bg-surface text-accent font-medium hover:bg-field disabled:opacity-50"
        >
          {downloading ? 'Preparando el Excel…' : 'Descargar el historial (Excel)'}
        </button>
      </header>

      <section aria-label="Últimos 7 días">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 px-1 mb-2">Últimos 7 días</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map((t) => {
            const pressed = filters.kind === t.kind
            return (
              <button
                key={t.kind}
                type="button"
                aria-pressed={pressed}
                onClick={() => set({ kind: pressed ? '' : t.kind })}
                className={`text-left bg-surface rounded-card shadow-card-sm px-4 py-3 border-2 ${pressed ? 'border-accent' : 'border-transparent'} hover:bg-field`}
              >
                <span className="block text-[13px] text-ink-2">{t.label}</span>
                <span className="block text-[26px] font-bold text-ink leading-tight">{data ? n(t.value) : '—'}</span>
                <span className="block text-[13px] text-ink-2 leading-snug">{t.sub}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label="Filtros" className="bg-surface rounded-card shadow-card-sm p-4 space-y-3">
        <div role="group" aria-label="Qué mostrar" className="flex flex-wrap gap-2">
          {kinds.map(([id, text]) => (
            <button
              key={id || 'todo'}
              type="button"
              aria-pressed={filters.kind === id}
              onClick={() => set({ kind: id })}
              className={`min-h-11 px-4 rounded-full border text-[14px] font-medium ${
                filters.kind === id ? 'bg-accent border-accent text-white' : 'bg-surface border-hairline text-ink hover:bg-field'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {platform ? (
            <label className={label}>
              Campaña
              <select value={filters.campaignId} onChange={(e) => set({ campaignId: e.target.value })} className={field}>
                <option value="">Todas las campañas</option>
                {(data?.campaigns ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.deleted ? ' (borrada)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className={label}>
              Quién
              <select value={filters.who} onChange={(e) => set({ who: e.target.value })} className={field}>
                <option value="">Todos</option>
                {(data?.actors ?? []).map((a) => (
                  <option key={a.username} value={a.username}>
                    {titleCaseName(a.name)}
                    {a.role ? ` · ${roleText(a.role)}` : ''}
                  </option>
                ))}
                {filters.who && !(data?.actors ?? []).some((a) => a.username === filters.who) && (
                  <option value={filters.who}>{filters.who}</option>
                )}
              </select>
            </label>
          )}
          <label className={label}>
            Fechas
            <select value={filters.range} onChange={(e) => set({ range: e.target.value })} className={field}>
              {RANGES.map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Buscar
            <input
              type="search"
              value={filters.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Nombre, informe o archivo"
              className={field}
            />
          </label>
        </div>
        {filters.range === 'custom' && (
          <div className="grid gap-3 grid-cols-2 sm:max-w-md">
            <label className={label}>
              Desde
              <input
                type="date"
                value={filters.custom.from ?? ''}
                onChange={(e) => set({ custom: { ...filters.custom, from: e.target.value } })}
                className={field}
              />
            </label>
            <label className={label}>
              Hasta
              <input
                type="date"
                value={filters.custom.to ?? ''}
                onChange={(e) => set({ custom: { ...filters.custom, to: e.target.value } })}
                className={field}
              />
            </label>
          </div>
        )}
        {platform && (
          <label className="flex items-center gap-3 min-h-11 text-[14px] text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={filters.big}
              onChange={(e) => set({ big: e.target.checked })}
              className="w-5 h-5 accent-[var(--color-accent)]"
            />
            Solo descargas de más de 1.000 personas con celular o dirección
          </label>
        )}
      </section>

      <p className="text-[14px] text-ink-2 px-1" aria-live="polite">
        {result}
      </p>

      {error ? (
        <p className="text-sm text-red-700 bg-red-50 rounded-card-sm px-4 py-3">
          No se pudo cargar el historial.{' '}
          <button type="button" onClick={load} className="underline font-medium">
            Intentar de nuevo
          </button>
        </p>
      ) : (
        <div className="lg:flex lg:items-start lg:gap-5">
          <section aria-label="Acciones" className="flex-1 min-w-0 space-y-5">
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className="text-[15px] font-semibold text-ink mb-2 px-1">{g.label}</h3>
                <ul className="space-y-2">
                  {g.entries.map((e) => (
                    <li key={e.id}>
                      <EntryRow entry={e} platform={platform} selected={e.id === selectedId} onSelect={setSelectedId} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {!loading && entries.length === 0 && (
              <p className="bg-surface rounded-card-sm border border-dashed border-hairline px-5 py-8 text-center text-[15px] text-ink-2">
                No hay acciones con esa búsqueda en estas fechas. Prueba con «Todo» o con más días.
              </p>
            )}
            {data?.next && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={more}
                  className="min-h-11 px-5 rounded-card-sm border border-hairline bg-surface text-accent font-medium hover:bg-field disabled:opacity-50"
                >
                  {more ? 'Trayendo…' : 'Ver las de antes'}
                </button>
              </div>
            )}
          </section>
          {wide && (
            <aside aria-label="Detalle de la acción" className="w-[400px] shrink-0 bg-surface rounded-card shadow-card-sm p-5 sticky top-4">
              {selected ? (
                <EntryDetail entry={selected} platform={platform} onOnlyWho={onlyWho} onClose={() => setSelectedId(null)} />
              ) : (
                <p className="text-[15px] text-ink-2 leading-relaxed">
                  Toca una acción para ver el detalle: qué informe, qué columnas, cuántas personas y desde qué equipo.
                </p>
              )}
            </aside>
          )}
        </div>
      )}

      {!wide && selected && (
        <Sheet title="Detalle de la acción" subtitle={whenText(selected.at)} onClose={() => setSelectedId(null)}>
          <EntryDetail entry={selected} platform={platform} onOnlyWho={onlyWho} closeLabel={false} />
        </Sheet>
      )}

      <p className="text-[13px] text-ink-2 leading-relaxed max-w-[780px] px-1">
        Se guarda mientras exista la campaña y un año más, aparte de los datos: no se pierde con «Borrar TODO» ni al restaurar un respaldo.
        No guarda cédulas ni direcciones de los afiliados: solo cuántas personas, qué columnas, quién, cuándo y desde qué equipo.
      </p>
    </div>
  )
}
