import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { showError, showInfo } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { removalBody } from '../utils/removalReasons.js'
import Sheet from './Sheet.jsx'
import RemovalReasonPicker from './RemovalReasonPicker.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { TriCheckbox } from './ListControls.jsx'
import {
  EMPTY_FILTERS,
  HOW_OPTIONS,
  REASON_FILTER_OPTIONS,
  REMOVED_PAGE,
  REMOVED_TABS,
  SOURCE_OPTIONS,
  TAB_HELP,
  activeFilters,
  afterText,
  defaultTab,
  excelFileName,
  namesPreview,
  nowText,
  personName,
  removedParams,
  removedWhen,
  removedWhy,
  rowChip,
} from '../utils/removedAffiliates.js'

const n = (x) => (x ?? 0).toLocaleString('es-CO')
const NO_MARKS = new Map()
const CHIP = {
  warn: 'bg-orange-50 text-orange-900',
  info: 'bg-blue-50 text-blue-900',
  muted: 'bg-field text-ink-2',
}
const SELECT =
  'h-11 rounded-full border border-hairline bg-surface px-3 text-[14px] text-ink min-w-0 w-full sm:w-auto focus:outline-none focus:ring-2 focus:ring-accent/40'

// Validación › Afiliados eliminados (punto 77; antes «Volvieron a entrar», ADR 0008): los afiliados que se
// eliminaron uno por uno, en tres pestañas: por revisar (entraron directo sin que nadie los viera),
// volvieron a entrar (por cualquier camino) y siguen eliminados. Con buscador, filtros, el Excel de lo
// que se ve y «Eliminar otra vez» a varios (con el código de seguridad y un respaldo antes).
// Quien digita no ve nada de esto. La lista va de a 30 desde el servidor.
export default function RemovedAffiliatesPanel({ onCountChange }) {
  const { openPerson } = usePersonDetail()
  const [confirm, confirmDialog] = useConfirm()
  const isPhone = useIsPhone()
  const [tab, setTab] = useState(null)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [showFilters, setShowFilters] = useState(false)
  const [coordinators, setCoordinators] = useState(null)
  // Lo que respondió el servidor, con la llave de lo que se pidió (pestaña, filtros y búsqueda): si la
  // llave cambió, todavía no llegó lo nuevo («Cargando…»). Lo marcado también va con su llave.
  const [result, setResult] = useState(null) // { key, data } | { key, error }
  const [counts, setCounts] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState(null)
  const [notice, setNotice] = useState('')
  const [marks, setMarks] = useState({ key: '', map: NO_MARKS })
  const [removing, setRemoving] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [reload, setReload] = useState(0)

  // Lo que se escribe en el buscador se pide al dejar de escribir
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  // Al abrir: la pestaña de «Por revisar» si hay alguno
  useEffect(() => {
    if (tab) return
    api
      .get('/affiliate-removals/count')
      .then((res) => setTab(defaultTab(res.data.pending ?? 0)))
      .catch(() => setTab('volvieron'))
  }, [tab])

  // Los coordinadores para el filtro, al abrir los filtros
  useEffect(() => {
    if (coordinators || !(showFilters || !isPhone)) return
    api
      .get('/coordinators')
      .then((res) =>
        setCoordinators(
          (res.data ?? [])
            .map((c) => ({
              value: c.personCedula,
              label: titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`) || c.personCedula,
            }))
            .sort((a, b) => a.label.localeCompare(b.label, 'es')),
        ),
      )
      .catch(() => setCoordinators([]))
  }, [coordinators, showFilters, isPhone])

  const params = useMemo(() => (tab ? removedParams(tab, filters, query) : null), [tab, filters, query])
  const key = params ? `${JSON.stringify(params)}#${reload}` : ''
  const current = result?.key === key ? result : null
  const data = current?.data ?? null
  const error = current?.error ?? ''
  const selected = marks.key === key ? marks.map : NO_MARKS
  const setSelected = (fn) => setMarks((m) => ({ key, map: fn(m.key === key ? m.map : NO_MARKS) }))
  // La página de ahora, con lo que se recibió (más páginas o lo que ya se decidió)
  const setData = (fn) => setResult((r) => (r?.key === key && r.data ? { key, data: fn(r.data) } : r))

  const fetchPage = useCallback(
    (offset) => api.get('/affiliate-removals/list', { params: { ...params, limit: REMOVED_PAGE, offset } }).then((res) => res.data),
    [params],
  )

  useEffect(() => {
    if (!key) return
    let alive = true
    fetchPage(0)
      .then((page) => {
        if (!alive) return
        setResult({ key, data: page })
        setCounts(page.counts)
        onCountChange?.(page.counts?.revisar ?? 0)
      })
      .catch(() => alive && setResult({ key, error: 'No se pudo cargar la lista. Revisa la conexión e inténtalo otra vez.' }))
    return () => {
      alive = false
    }
  }, [fetchPage, key, onCountChange])

  async function loadMore() {
    setLoadingMore(true)
    try {
      const page = await fetchPage(data.rows.length)
      setData((prev) => ({ ...page, rows: [...prev.rows, ...page.rows.filter((r) => !prev.rows.some((p) => p.id === r.id))] }))
    } catch (err) {
      showError('No se pudieron cargar más', err)
    } finally {
      setLoadingMore(false)
    }
  }

  function changeTab(next) {
    setNotice('')
    setTab(next)
  }
  function setFilter(key, value) {
    setFilters((f) => ({ ...f, [key]: value }))
  }

  // Ya decidido (Por revisar): sale de la lista y del número del menú
  function dropDecided(row, text) {
    setData((prev) => ({ ...prev, rows: prev.rows.filter((r) => r.id !== row.id), total: Math.max(0, prev.total - 1) }))
    setCounts((c) => {
      const next = c ? { ...c, revisar: Math.max(0, c.revisar - 1) } : c
      if (next) onCountChange?.(next.revisar)
      return next
    })
    setNotice(text)
  }

  async function keep(row) {
    setBusy(row.id)
    setNotice('')
    try {
      await api.post(`/affiliate-removals/returns/${row.id}/keep`)
      dropDecided(row, `Listo: ${titleCaseName(personName(row))} sigue como afiliado.`)
    } catch (err) {
      showError('No se pudo guardar', err)
    } finally {
      setBusy(null)
    }
  }

  async function removeOne(row) {
    const ok = await confirm({
      title: `¿Eliminar otra vez a ${titleCaseName(personName(row))}?`,
      message: 'Deja de ser afiliado y queda en «Siguen eliminados» con el mismo motivo de antes.',
      confirmLabel: 'Eliminar otra vez',
      danger: true,
    })
    if (!ok) return
    setBusy(row.id)
    setNotice('')
    try {
      const { data: res } = await api.post(`/affiliate-removals/returns/${row.id}/remove`)
      dropDecided(
        row,
        res.removed ? `Listo: ${titleCaseName(personName(row))} se eliminó otra vez.` : `${titleCaseName(personName(row))} ya no estaba como afiliado: sale de la lista.`,
      )
    } catch (err) {
      showError('No se pudo eliminar', err)
    } finally {
      setBusy(null)
    }
  }

  const rows = data?.rows ?? []
  const total = data?.total ?? 0
  const canMark = tab !== 'siguen'
  const pageState =
    rows.length === 0
      ? 'none'
      : rows.every((r) => selected.has(r.cedula))
        ? 'all'
        : rows.some((r) => selected.has(r.cedula))
          ? 'some'
          : 'none'

  function toggle(row) {
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(row.cedula)) next.delete(row.cedula)
      else next.set(row.cedula, row)
      return next
    })
  }
  function togglePage() {
    setSelected((prev) => {
      const next = new Map(prev)
      if (pageState === 'all') for (const r of rows) next.delete(r.cedula)
      else for (const r of rows) next.set(r.cedula, r)
      return next
    })
  }

  // Eliminar otra vez a los marcados: primero el motivo (en esta ventana), después el código
  async function removeMarked({ same, reason, note }) {
    const marked = [...selected.values()]
    setRemoving(null)
    const result = await confirm({
      title: `¿Eliminar otra vez a ${n(marked.length)} ${marked.length === 1 ? 'afiliado' : 'afiliados'}?`,
      message: 'Antes se guarda un respaldo. Queda en el Historial y cada uno pasa a «Siguen eliminados».',
      confirmLabel: `Eliminar a ${marked.length === 1 ? '1' : `los ${n(marked.length)}`}`,
      danger: true,
      code: true,
      busyLabel: 'Eliminando…',
      action: (specialCode) =>
        api
          .post('/affiliate-removals/remove-again', {
            cedulas: marked.map((r) => r.cedula),
            same,
            ...(same ? {} : removalBody(reason, note)),
            specialCode,
          })
          .then((r) => r.data),
      done: (res) =>
        [
          `Se ${res.removed === 1 ? 'eliminó otra vez 1 afiliado' : `eliminaron otra vez ${n(res.removed)} afiliados`}.`,
          res.skipped ? `${n(res.skipped)} ya no ${res.skipped === 1 ? 'estaba' : 'estaban'} como afiliado: no se tocaron.` : null,
        ]
          .filter(Boolean)
          .join('\n'),
    })
    if (!result) return
    setReload((r) => r + 1)
  }

  // El Excel de lo que se ve (la pestaña con sus filtros): lo arma el servidor, de a partes
  async function downloadExcel() {
    if (total === 0) {
      showInfo('No hay nadie para bajar con esos filtros')
      return
    }
    setDownloading(true)
    try {
      const res = await api.get('/affiliate-removals/export.xlsx', { params, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = excelFileName(tab)
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el Excel', err)
    } finally {
      setDownloading(false)
    }
  }

  const filtersOn = tab ? activeFilters(tab, filters) : 0
  const filterControls = (
    <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
      <select aria-label="Motivo" value={filters.reason} onChange={(e) => setFilter('reason', e.target.value)} className={SELECT}>
        <option value="">Motivo: todos</option>
        {REASON_FILTER_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <select aria-label="Se eliminó en" value={filters.source} onChange={(e) => setFilter('source', e.target.value)} className={SELECT}>
        <option value="">Se eliminó en: todo</option>
        {SOURCE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {tab !== 'siguen' && (
        <select aria-label="Cómo volvió" value={filters.how} onChange={(e) => setFilter('how', e.target.value)} className={SELECT}>
          <option value="">Cómo volvió: todos</option>
          {HOW_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="Coordinador"
        value={filters.coordinator}
        onChange={(e) => setFilter('coordinator', e.target.value)}
        className={SELECT}
      >
        <option value="">Coordinador: todos</option>
        {(coordinators ?? []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-[13px] text-ink-2">
        {tab === 'siguen' ? 'Se eliminó desde' : 'Desde'}
        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilter('from', e.target.value)}
          className="h-11 rounded-full border border-hairline bg-surface px-3 text-[14px] text-ink"
        />
      </label>
      <label className="flex items-center gap-2 text-[13px] text-ink-2">
        hasta
        <input
          type="date"
          value={filters.to}
          onChange={(e) => setFilter('to', e.target.value)}
          className="h-11 rounded-full border border-hairline bg-surface px-3 text-[14px] text-ink"
        />
      </label>
      {filtersOn > 0 && (
        <button
          type="button"
          onClick={() => setFilters(EMPTY_FILTERS)}
          className="h-11 px-4 rounded-full text-[14px] font-medium text-accent hover:bg-field"
        >
          Quitar filtros
        </button>
      )}
    </div>
  )

  return (
    <div className="min-w-0 space-y-4 pb-24 sm:pb-6 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Afiliados eliminados</h2>
          <p className="text-[15px] text-ink-2 mt-1 max-w-3xl">
            Los afiliados que se eliminaron uno por uno (Pedagogía, su ficha o una lista de cédulas). Los que se fueron al borrar a su líder
            o a su coordinador no salen aquí.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadExcel}
          disabled={downloading || !data}
          className="h-11 px-4 rounded-full border border-hairline bg-surface text-[14px] font-semibold text-ink hover:bg-field disabled:opacity-50"
        >
          {downloading ? 'Preparando…' : '⬇ Excel de esta vista'}
        </button>
      </div>

      {tab && (
        <Segmented
          label="Afiliados eliminados"
          value={tab}
          onChange={changeTab}
          options={REMOVED_TABS.map((t) => [t.id, counts ? `${t.label} (${n(counts[t.id])})` : t.label])}
        />
      )}
      {tab && <p className="text-[14px] text-ink max-w-3xl">{TAB_HELP[tab]}</p>}

      <div className="bg-surface rounded-card shadow-card-sm p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, cédula, líder o quién lo digitó"
            aria-label="Buscar en Afiliados eliminados"
            className="flex-1 min-w-[200px] h-11 rounded-full bg-field px-4 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          {isPhone && (
            <button
              type="button"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((v) => !v)}
              className="h-11 px-4 rounded-full border border-hairline text-[14px] font-semibold text-ink"
            >
              Filtros{filtersOn ? ` · ${filtersOn}` : ''}
            </button>
          )}
        </div>
        {(!isPhone || showFilters) && filterControls}

        {notice && (
          <p role="status" className="rounded-card-sm bg-green-50 px-4 py-2.5 text-[14px] text-green-900">
            {notice}
          </p>
        )}

        {canMark && selected.size > 0 && !isPhone && (
          <div className="flex flex-wrap items-center gap-3 rounded-card-sm bg-blue-50 px-3 py-2.5">
            <span className="flex-1 text-[14px] font-semibold text-blue-900">
              {selected.size === 1 ? '1 marcado' : `${n(selected.size)} marcados`}
            </span>
            <button
              type="button"
              onClick={() => setSelected(() => NO_MARKS)}
              className="h-10 px-3 rounded-full text-[14px] font-medium text-accent hover:bg-white/60"
            >
              Quitar marcas
            </button>
            <button
              type="button"
              onClick={() => setRemoving({ same: true, reason: '', note: '' })}
              className="h-10 px-4 rounded-full bg-red-600 text-white text-[14px] font-semibold hover:bg-red-700"
            >
              Eliminar otra vez ({n(selected.size)})
            </button>
          </div>
        )}

        {error ? (
          <p className="px-1 py-3 text-[15px] text-ink">{error}</p>
        ) : !data ? (
          <p className="px-1 py-3 text-[15px] text-ink-2">Cargando…</p>
        ) : rows.length === 0 ? (
          <p className="px-1 py-3 text-[15px] text-ink-2">
            {query || filtersOn
              ? 'Nadie con esa búsqueda o esos filtros.'
              : tab === 'revisar'
                ? 'No queda nadie por revisar. Si alguien vuelve a digitar a un afiliado que se había eliminado, sale aquí.'
                : tab === 'volvieron'
                  ? 'Nadie que se haya eliminado ha vuelto a entrar.'
                  : 'No hay eliminados que sigan afuera.'}
          </p>
        ) : (
          <div>
            {canMark && !isPhone && (
              <label className="flex items-center gap-3 px-2 py-2 border-b border-hairline text-[13px] font-medium text-ink-2">
                <TriCheckbox
                  state={pageState}
                  onChange={togglePage}
                  label="Marcar a todos los de la lista"
                  className="accent-blue-600 w-[18px] h-[18px]"
                />
                Marcar a los {n(rows.length)} de la lista
              </label>
            )}
            <ul className="divide-y divide-hairline">
              {rows.map((r) => {
                const chip = rowChip(r, tab)
                const on = selected.has(r.cedula)
                return (
                  <li
                    key={r.id}
                    data-testid="removed-row"
                    className={`grid grid-cols-[auto,minmax(0,1fr)] sm:grid-cols-[auto,minmax(0,1fr),minmax(0,1.3fr),minmax(0,1.3fr),auto] gap-x-3 gap-y-1.5 px-2 py-3 ${on ? 'bg-blue-50/60' : ''}`}
                  >
                    <span className="flex items-start pt-0.5">
                      {canMark ? (
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(r)}
                          aria-label={`Marcar a ${personName(r)}`}
                          className="w-[18px] h-[18px] accent-blue-600"
                        />
                      ) : (
                        <span className="w-[18px]" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openPerson(r.cedula)}
                        className="text-left text-[15px] font-semibold text-ink hover:underline"
                      >
                        {personName(r)}
                      </button>
                      <p className="text-[12.5px] text-ink-2">CC {r.cedula}</p>
                    </div>
                    <div className="col-start-2 sm:col-start-auto min-w-0 text-[13px] leading-snug">
                      <p>
                        <span className="sm:hidden font-semibold">Se eliminó: </span>
                        {removedWhen(r)}
                      </p>
                      {removedWhy(r) && <p className="text-ink-2">{removedWhy(r)}</p>}
                    </div>
                    <div className="col-start-2 sm:col-start-auto min-w-0 text-[13px] leading-snug space-y-1">
                      <span className={`inline-block rounded-badge px-2 py-0.5 text-[12px] font-semibold ${CHIP[chip.tone]}`}>
                        {chip.text}
                      </span>
                      {afterText(r, tab) && <p className="text-ink">{afterText(r, tab)}</p>}
                      {nowText(r, tab) && <p className="text-ink-2">{nowText(r, tab)}</p>}
                    </div>
                    <div className="col-start-2 sm:col-start-auto flex flex-wrap gap-2 sm:justify-end">
                      {tab === 'revisar' && (
                        <>
                          <button
                            type="button"
                            disabled={busy === r.id}
                            onClick={() => keep(r)}
                            className="h-10 px-4 rounded-full border border-hairline text-[13.5px] font-semibold text-ink hover:bg-field disabled:opacity-50"
                          >
                            Dejarlo
                          </button>
                          <button
                            type="button"
                            disabled={busy === r.id}
                            onClick={() => removeOne(r)}
                            className="h-10 px-4 rounded-full border border-red-200 bg-red-50 text-[13.5px] font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                          >
                            Eliminar otra vez
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-ink-2">
            <span>{rows.length < total ? `${n(rows.length)} de ${n(total)}` : `${n(total)} ${total === 1 ? 'persona' : 'personas'}`}</span>
            {rows.length < total && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={loadMore}
                className="h-10 px-4 rounded-full border border-hairline text-[14px] font-semibold text-accent hover:bg-field disabled:opacity-50"
              >
                {loadingMore ? 'Cargando…' : `Ver ${n(Math.min(REMOVED_PAGE, total - rows.length))} más`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* En el celular, la barra de los marcados va abajo, a mano */}
      {canMark && selected.size > 0 && isPhone && (
        <div className="fixed inset-x-3 bottom-3 z-40 flex items-center gap-3 rounded-card bg-surface p-3 shadow-[0_-2px_16px_rgba(0,0,0,0.15)]">
          <span className="flex-1 text-[14px] font-semibold text-ink">
            {selected.size === 1 ? '1 marcado' : `${n(selected.size)} marcados`}
          </span>
          <button
            type="button"
            onClick={() => setRemoving({ same: true, reason: '', note: '' })}
            className="h-11 px-4 rounded-full bg-red-600 text-white text-[14px] font-semibold"
          >
            Eliminar otra vez
          </button>
        </div>
      )}

      {removing && (
        <Sheet
          title={`¿Eliminar otra vez a ${selected.size === 1 ? '1 afiliado' : `${n(selected.size)} afiliados`}?`}
          subtitle="Dejan de ser afiliados de su líder. La persona queda en EVE sin rol, como al eliminarla desde su ficha."
          onClose={() => setRemoving(null)}
        >
          <p className="mt-2 text-[14px] text-ink">{namesPreview([...selected.values()])}</p>
          <fieldset className="mt-4 space-y-2">
            <legend className="text-[14px] font-semibold text-ink mb-2">Motivo</legend>
            <label
              className={`flex items-center gap-3 min-h-11 px-3 rounded-card-sm border cursor-pointer ${removing.same ? 'border-accent bg-blue-50' : 'border-hairline'}`}
            >
              <input
                type="radio"
                name="motivo"
                checked={removing.same}
                onChange={() => setRemoving((s) => ({ ...s, same: true }))}
                className="w-[18px] h-[18px] accent-blue-600"
              />
              <span className="text-[14px] text-ink">El mismo de la vez pasada (cada uno con el suyo)</span>
            </label>
            <label
              className={`flex items-center gap-3 min-h-11 px-3 rounded-card-sm border cursor-pointer ${!removing.same ? 'border-accent bg-blue-50' : 'border-hairline'}`}
            >
              <input
                type="radio"
                name="motivo"
                checked={!removing.same}
                onChange={() => setRemoving((s) => ({ ...s, same: false }))}
                className="w-[18px] h-[18px] accent-blue-600"
              />
              <span className="text-[14px] text-ink">Otro motivo para todos</span>
            </label>
            {!removing.same && (
              <div className="pt-1">
                <RemovalReasonPicker
                  many={selected.size > 1}
                  reason={removing.reason}
                  note={removing.note}
                  onReason={(reason) => setRemoving((s) => ({ ...s, reason }))}
                  onNote={(note) => setRemoving((s) => ({ ...s, note }))}
                />
              </div>
            )}
          </fieldset>
          <p className="mt-4 rounded-card-sm bg-field px-3 py-2.5 text-[13px] text-ink">
            En el paso siguiente se pide el código de seguridad de la campaña. Antes de eliminar se guarda un respaldo.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setRemoving(null)}
              className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => removeMarked(removing)}
              className="flex-1 h-11 rounded-full bg-red-600 text-white text-[15px] font-semibold"
            >
              Seguir
            </button>
          </div>
        </Sheet>
      )}

      {confirmDialog}
    </div>
  )
}
