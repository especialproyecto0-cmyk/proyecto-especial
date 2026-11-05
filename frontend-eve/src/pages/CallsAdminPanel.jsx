import { useState, useEffect, useMemo, lazy, Suspense } from 'react'
import api from '../api/axios.js'
import { formatDate } from '../utils/pedagogyUtils.js'
import { CALL_RESULT_OPTIONS, CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'
import PersonLink from './PersonLink.jsx'
import CallAssignmentsTab from './CallAssignmentsTab.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { pageSizeForScreen } from '../utils/screen.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showInfo } from '../utils/notice.js'
import { plural } from '../utils/plural.js'

const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))

const PAGE_SIZE = pageSizeForScreen(50)

function CallResultBadge({ result }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${CALL_RESULT_CLASS[result]}`}>{CALL_RESULT_LABEL[result]}</span>
}

// canDelete: solo el Admin borra registros (el Supervisor solo consulta).
function CallsHistoryTab({ canDelete }) {
  // Preguntas y código de seguridad en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [calls, setCalls] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [resultFilter, setResultFilter] = useState('todos')
  const [callerFilter, setCallerFilter] = useState('todos')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [downloading, setDownloading] = useState(false)
  // Llamadas marcadas para borrar en bloque (se limpia al cambiar los filtros)
  const [selected, setSelected] = useState(() => new Set())
  const phone = useIsPhone()

  function loadCalls() {
    setLoading(true)
    return api
      .get('/calls')
      .then((res) => setCalls(res.data))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    Promise.resolve().then(() => loadCalls())
  }, [])

  const callerOptions = useMemo(() => {
    const map = new Map()
    for (const c of calls) map.set(c.callerCedula, c.callerName)
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [calls])

  const coordinatorOptions = useMemo(() => {
    const map = new Map()
    for (const c of calls) if (c.coordinatorCedula) map.set(c.coordinatorCedula, c.coordinatorName)
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [calls])

  const filtered = calls.filter((c) => {
    const term = search.trim().toLowerCase()
    const matchesSearch = term === '' || c.affiliateName.toLowerCase().includes(term) || c.personCedula.includes(term)
    const matchesResult = resultFilter === 'todos' || c.result === resultFilter
    const matchesCaller = callerFilter === 'todos' || c.callerCedula === callerFilter
    const matchesCoordinator = coordinatorFilter === 'todos' || c.coordinatorCedula === coordinatorFilter
    const calledDate = c.calledAt.slice(0, 10)
    const matchesFrom = !dateFrom || calledDate >= dateFrom
    const matchesTo = !dateTo || calledDate <= dateTo
    return matchesSearch && matchesResult && matchesCaller && matchesCoordinator && matchesFrom && matchesTo
  })

  const visible = filtered.slice(0, visibleCount)

  function resetPage(setter) {
    return (value) => {
      setter(value)
      setVisibleCount(PAGE_SIZE)
      setSelected(new Set())
    }
  }

  const hasFilters =
    search.trim() !== '' || resultFilter !== 'todos' || callerFilter !== 'todos' || coordinatorFilter !== 'todos' || dateFrom || dateTo
  const allVisibleSelected = visible.length > 0 && visible.every((c) => selected.has(c.id))

  function toggleOne(id) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleVisible() {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const c of visible) {
        if (allVisibleSelected) next.delete(c.id)
        else next.add(c.id)
      }
      return next
    })
  }

  // Borrado en bloque: las marcadas, o todas las que deja ver el filtro. Se
  // manda la lista exacta de lo que se ve; el servidor guarda un respaldo antes.
  async function handleBulkDelete(ids, what) {
    if (ids.length === 0) return
    const n = ids.length.toLocaleString('es-CO')
    const data = await confirm({
      title: `¿Borrar ${n} ${what}?`,
      message: 'No se puede deshacer (antes se guarda un respaldo automático).',
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.post('/calls/bulk-delete', { ids, specialCode }).then((r) => r.data),
      done: (d) => `Se borraron ${plural(d.deleted, 'llamada', 'llamadas')}.`,
    })
    if (!data) return
    const gone = new Set(ids)
    setCalls((prev) => prev.filter((c) => !gone.has(c.id)))
    setSelected(new Set())
  }

  async function handleDelete(id) {
    const done = await confirm({
      title: '¿Borrar este registro de llamada?',
      message: 'No se puede deshacer.',
      confirmLabel: 'Borrar',
      danger: true,
      busyLabel: 'Borrando…',
      action: () => api.delete(`/calls/${id}`),
    })
    if (!done) return
    setCalls((prev) => prev.filter((c) => c.id !== id))
    setSelected((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  async function handleExport() {
    if (filtered.length === 0) {
      showInfo('No hay llamadas para exportar con ese filtro')
      return
    }
    setDownloading(true)
    try {
      const rows = filtered.map((c) => ({
        CEDULA: c.personCedula,
        NOMBRE: c.affiliateName,
        TELEFONO: c.affiliatePhone ?? '',
        RESULTADO: CALL_RESULT_LABEL[c.result],
        NOTA: c.note ?? '',
        FECHA: formatDate(c.calledAt),
        LLAMADO_POR: c.callerName,
        LIDER: c.leaderName ?? '',
        COORDINADOR: c.coordinatorName ?? '',
      }))
      const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
      exportToExcel(rows, 'Llamadas', `llamadas_${todayStamp()}.xlsx`)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-wrap gap-2 mb-1">
          <input
            type="text"
            value={search}
            onChange={(e) => resetPage(setSearch)(e.target.value)}
            placeholder="Buscar por nombre o cédula..."
            className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <select
            value={resultFilter}
            onChange={(e) => resetPage(setResultFilter)(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los resultados</option>
            {CALL_RESULT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={callerFilter}
            onChange={(e) => resetPage(setCallerFilter)(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Llamadores</option>
            {callerOptions.map(([cedula, name]) => (
              <option key={cedula} value={cedula}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={coordinatorFilter}
            onChange={(e) => resetPage(setCoordinatorFilter)(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Coordinadores</option>
            {coordinatorOptions.map(([cedula, name]) => (
              <option key={cedula} value={cedula}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => resetPage(setDateFrom)(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => resetPage(setDateTo)(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
        </div>
        {canDelete && filtered.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-2 mb-1">
            <button
              onClick={() => handleBulkDelete([...selected], 'llamada(s) marcada(s)')}
              disabled={selected.size === 0}
              className="text-xs border border-red-300 text-red-700 rounded px-3 py-1.5 hover:bg-red-50 disabled:opacity-40"
            >
              Borrar marcadas ({selected.size.toLocaleString('es-CO')})
            </button>
            <button
              onClick={() =>
                handleBulkDelete(
                  filtered.map((c) => c.id),
                  hasFilters ? 'llamada(s) — todas las del filtro' : 'llamada(s) — TODAS las del historial',
                )
              }
              className="text-xs border border-red-300 text-red-700 rounded px-3 py-1.5 hover:bg-red-50 disabled:opacity-40"
            >
              {hasFilters ? 'Borrar todas las filtradas' : 'Borrar todas'} ({filtered.length.toLocaleString('es-CO')})
            </button>
          </div>
        )}
        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-400">{filtered.length} llamada(s)</p>
          <div className="flex gap-2">
            <button onClick={loadCalls} className="text-xs text-purple-600 hover:underline">
              Actualizar lista
            </button>
            <button
              onClick={handleExport}
              disabled={downloading}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {downloading ? 'Preparando...' : 'Ver Excel'}
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500 text-center py-8">Cargando...</p>
      ) : phone ? (
        // Celular: tarjetas (la tabla de 7 columnas se cortaba a los lados)
        <div className="space-y-2">
          {visible.map((c) => (
            <div key={c.id} className="bg-white rounded-lg shadow px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                {canDelete && (
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() => toggleOne(c.id)}
                    aria-label={`Marcar la llamada a ${c.affiliateName}`}
                    className="mt-1 h-4 w-4 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <PersonLink cedula={c.personCedula} className="font-medium">
                    {c.affiliateName}
                  </PersonLink>
                  <p className="text-xs text-gray-400">CC {c.personCedula}</p>
                </div>
                <CallResultBadge result={c.result} />
              </div>
              {c.note && <p className="text-sm text-gray-600 mt-1">{c.note}</p>}
              <p className="text-xs text-gray-500 mt-1">
                {c.leaderName ? <PersonLink cedula={c.leaderCedula}>{c.leaderName}</PersonLink> : 'Sin afiliado'}
                {c.coordinatorName && (
                  <>
                    {' · '}
                    <PersonLink cedula={c.coordinatorCedula} className="text-gray-500">
                      {c.coordinatorName}
                    </PersonLink>
                  </>
                )}
              </p>
              <div className="flex items-center justify-between gap-2 mt-1">
                <p className="text-xs text-gray-400">
                  {c.callerName} · {formatDate(c.calledAt)}
                </p>
                {canDelete && (
                  <button onClick={() => handleDelete(c.id)} className="text-sm text-red-600 border border-red-200 rounded px-3 py-1">
                    Borrar
                  </button>
                )}
              </div>
            </div>
          ))}
          {visible.length === 0 && <p className="text-sm text-gray-400 text-center py-8">No hay llamadas con ese filtro</p>}
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 text-xs border-b border-gray-200">
                {canDelete && (
                  <th className="pl-3 py-2 w-6">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleVisible}
                      aria-label="Marcar todas las que se ven"
                      className="h-4 w-4"
                    />
                  </th>
                )}
                <th className="px-3 py-2 font-medium">Afiliado</th>
                <th className="px-3 py-2 font-medium">Resultado</th>
                <th className="px-3 py-2 font-medium">Nota</th>
                <th className="px-3 py-2 font-medium">Líder / Coordinador</th>
                <th className="px-3 py-2 font-medium">Llamó</th>
                <th className="px-3 py-2 font-medium">Fecha</th>
                {canDelete && <th className="px-3 py-2 font-medium"></th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} className={`border-b border-gray-100 ${selected.has(c.id) ? 'bg-red-50/40' : ''}`}>
                  {canDelete && (
                    <td className="pl-3 py-2">
                      <input
                        type="checkbox"
                        checked={selected.has(c.id)}
                        onChange={() => toggleOne(c.id)}
                        aria-label={`Marcar la llamada a ${c.affiliateName}`}
                        className="h-4 w-4"
                      />
                    </td>
                  )}
                  <td className="px-3 py-2 text-gray-800">
                    <PersonLink cedula={c.personCedula}>{c.affiliateName}</PersonLink>
                    <span className="block text-xs text-gray-400">CC {c.personCedula}</span>
                  </td>
                  <td className="px-3 py-2">
                    <CallResultBadge result={c.result} />
                  </td>
                  <td className="px-3 py-2 text-gray-600 max-w-xs truncate" title={c.note ?? ''}>
                    {c.note ?? '—'}
                  </td>
                  <td className="px-3 py-2 text-gray-600 text-xs">
                    {c.leaderName ? <PersonLink cedula={c.leaderCedula}>{c.leaderName}</PersonLink> : 'Sin afiliado'}
                    {c.coordinatorName && (
                      <span className="block">
                        <PersonLink cedula={c.coordinatorCedula} className="text-gray-500">
                          {c.coordinatorName}
                        </PersonLink>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-gray-600">{c.callerName}</td>
                  <td className="px-3 py-2 text-gray-400 text-xs">{formatDate(c.calledAt)}</td>
                  {canDelete && (
                    <td className="px-3 py-2">
                      <button onClick={() => handleDelete(c.id)} className="text-xs text-red-600 hover:underline">
                        Borrar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && <p className="text-sm text-gray-400 text-center py-8">No hay llamadas con ese filtro</p>}
        </div>
      )}

      {visibleCount < filtered.length && (
        <button onClick={() => setVisibleCount((c) => c + PAGE_SIZE)} className="w-full text-sm text-purple-600 hover:underline py-2">
          Cargar más ({filtered.length - visibleCount} restantes)
        </button>
      )}
    </div>
  )
}

// canEdit: el Admin asigna, sube Excel y borra; el Supervisor solo mira el
// historial y las asignaciones.
function CallsAdminPanel({ canEdit = true }) {
  const [subTab, setSubTab] = useState('history')
  const tabs = [['history', 'Historial'], ['assignments', 'Asignaciones'], ...(canEdit ? [['upload', 'Subir Excel']] : [])]

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Llamadas</h2>

      <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit max-w-full overflow-x-auto">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setSubTab(id)}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors whitespace-nowrap ${
              subTab === id ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'history' && <CallsHistoryTab canDelete={canEdit} />}

      {subTab === 'assignments' && <CallAssignmentsTab canEdit={canEdit} />}

      {canEdit && subTab === 'upload' && (
        <Suspense fallback={<p className="text-sm text-gray-500">Cargando...</p>}>
          <ExcelUploadCard
            title="Subir resultados de llamadas hechas por fuera del sistema"
            endpoint="/calls/bulk-upload"
            requiredColumns={['CEDULA', 'RESULTADO']}
            optionalColumns={['NOTA']}
          />
          <p className="text-xs text-gray-400 mt-2">
            RESULTADO acepta el texto tal cual sale en el sistema (ej. "No contestó", "Confirmado — sí apoya", etc.) — si no coincide con
            ninguno, esa fila sale marcada como error.
          </p>
        </Suspense>
      )}
    </div>
  )
}

export default CallsAdminPanel
