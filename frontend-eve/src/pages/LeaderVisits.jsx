import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import useShowMore from '../hooks/useShowMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { StatusBadge } from './pedagogyShared.jsx'
import {
  VISIT_STATUS_LABEL,
  VISIT_STATUSES,
  filterVisits,
  visitsLoadError,
  withCurrentStatus,
  statusCounts,
  visitFilterOptions,
  visitExcelRows,
  visitAsLeader,
  leaderName,
  coordinatorName,
  pedagogoName,
} from '../utils/leaderVisits.js'

const EMPTY_FILTERS = { pedagogo: '', group: '', coordinator: '', from: '', to: '', q: '' }
const when = (value) => new Date(value).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })

// Todas las visitas de los Pedagogos a los Líderes, con filtros y Excel con
// toda la relación. Es la pestaña "Visitas", y también "Marcados para
// eliminar" / "Pendientes por volver a ver" (lockedStatus: ya filtradas).
// onOpen(leader): abre la ficha de notas del líder (la misma de siempre).
function LeaderVisits({ lockedStatus = null, onOpen, intro, excelName = 'visitas-pedagogia' }) {
  const [mode, setMode] = useState('latest')
  const [visits, setVisits] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState('all')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [showFilters, setShowFilters] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .get('/pedagogy/visits', { params: { mode } })
      .then((res) => !cancelled && setVisits(res.data))
      .catch((err) => !cancelled && setError(visitsLoadError(err)))
    return () => {
      cancelled = true
    }
  }, [mode, attempt])

  function reload(nextMode = mode) {
    setError('')
    setVisits(null)
    setMode(nextMode)
    setAttempt((n) => n + 1)
  }

  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))
  const all = visits ?? []
  const options = visitFilterOptions(all)
  const filteredExceptStatus = filterVisits(all, filters)
  const counts = statusCounts(filteredExceptStatus)
  const activeStatus = lockedStatus ?? (status === 'all' ? '' : status)
  const filtered = lockedStatus
    ? withCurrentStatus(filteredExceptStatus, lockedStatus)
    : activeStatus
      ? filteredExceptStatus.filter((v) => v.status === activeStatus)
      : filteredExceptStatus
  const activeFilterCount = Object.values(filters).filter(Boolean).length
  const { visible, remaining, showMore } = useShowMore(filtered, `${mode}|${activeStatus}|${JSON.stringify(filters)}`, 30)

  async function handleExport() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const suffix = mode === 'all' ? '-historial' : ''
    exportToExcel(visitExcelRows(filtered), 'Visitas', `${excelName}${suffix}-${todayStamp()}.xlsx`)
  }

  const chips = [
    { id: 'all', label: 'Todas', count: counts.all },
    ...VISIT_STATUSES.map((s) => ({ id: s, label: VISIT_STATUS_LABEL[s], count: counts[s] })),
  ]
  const inputClass =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {intro && <p className="text-xs text-gray-500 mb-3">{intro}</p>}

      <div className="inline-flex rounded-lg bg-gray-100 p-1 mb-3" role="radiogroup" aria-label="Qué visitas ver">
        {[
          { id: 'latest', label: 'Última visita de cada líder' },
          { id: 'all', label: 'Todas las visitas' },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mode === m.id}
            onClick={() => m.id !== mode && reload(m.id)}
            className={`text-xs sm:text-sm px-3 py-1.5 rounded-md ${mode === m.id ? 'bg-white shadow text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {!lockedStatus && <FilterChips options={chips} active={status} onSelect={setStatus} className="mb-3" />}

      <div className="flex flex-col sm:flex-row gap-2 mb-2">
        <input
          type="text"
          value={filters.q}
          onChange={set('q')}
          placeholder="Buscar líder, cédula o comentario..."
          aria-label="Buscar en las visitas"
          className={`${inputClass} sm:flex-1`}
        />
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className="text-sm border border-gray-300 text-gray-700 px-3 py-2 rounded hover:bg-gray-50"
        >
          Filtros{activeFilterCount - (filters.q ? 1 : 0) > 0 ? ` (${activeFilterCount - (filters.q ? 1 : 0)})` : ''}
        </button>
      </div>

      {showFilters && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-3 p-3 bg-gray-50 rounded">
          <select value={filters.pedagogo} onChange={set('pedagogo')} className={inputClass} aria-label="Pedagogo">
            <option value="">Todos los pedagogos</option>
            {options.pedagogos.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select value={filters.group} onChange={set('group')} className={inputClass} aria-label="Grupo">
            <option value="">Todos los grupos</option>
            {options.groups.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select value={filters.coordinator} onChange={set('coordinator')} className={inputClass} aria-label="Coordinador">
            <option value="">Todos los coordinadores</option>
            {options.coordinators.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label className="text-xs text-gray-500">
            Desde
            <input type="date" value={filters.from} onChange={set('from')} className={inputClass} aria-label="Desde" />
          </label>
          <label className="text-xs text-gray-500">
            Hasta
            <input type="date" value={filters.to} onChange={set('to')} className={inputClass} aria-label="Hasta" />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              disabled={activeFilterCount === 0}
              className="text-sm text-gray-500 hover:text-gray-700 px-2 py-2 disabled:opacity-40"
            >
              Quitar filtros
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mb-3 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => reload()} className="text-sm text-red-700 underline shrink-0 self-start sm:self-auto">
            Reintentar
          </button>
        </div>
      )}
      {!visits && !error && <p className="text-sm text-gray-400">Cargando visitas...</p>}

      {visits && (
        <>
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs text-gray-500">
              {filtered.length.toLocaleString('es-CO')} {mode === 'all' ? 'visitas' : 'líderes'}
            </p>
            {filtered.length > 0 && (
              <button onClick={handleExport} className="text-sm bg-green-600 text-white px-3 py-1.5 rounded hover:bg-green-700">
                Descargar Excel
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {visible.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onOpen?.(visitAsLeader(v))}
                className="w-full text-left border border-gray-100 rounded px-3 py-2 hover:bg-gray-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm text-gray-800 min-w-0">
                    {leaderName(v)} <span className="text-xs text-gray-400">CC {v.leaderCedula}</span>
                  </p>
                  <StatusBadge status={v.status} />
                </div>
                <p className="text-xs text-gray-500">
                  Coord. {coordinatorName(v)}
                  {v.groupName ? ` · ${v.groupName}` : ''}
                </p>
                <p className="text-xs text-gray-500">
                  Lo vio <span className="text-gray-700">{pedagogoName(v)}</span> · {when(v.createdAt)}
                  {mode === 'latest' && v.visitCount > 1 ? ` · ${v.visitCount} visitas` : ''}
                </p>
                {v.notes && <p className="text-xs text-gray-700 mt-0.5 line-clamp-2">“{v.notes}”</p>}
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="text-sm text-gray-400">
                {all.length === 0 ? 'Todavía no hay visitas.' : 'Ninguna visita coincide con estos filtros.'}
              </p>
            )}
          </div>
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </>
      )}
    </div>
  )
}

export default LeaderVisits
