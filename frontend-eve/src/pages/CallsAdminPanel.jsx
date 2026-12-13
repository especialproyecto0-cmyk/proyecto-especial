import { useState, useEffect, useMemo, lazy, Suspense } from 'react'
import api from '../api/axios.js'
import { formatDate } from '../utils/pedagogyUtils.js'
import { CALL_RESULT_OPTIONS, CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'
import PersonLink from './PersonLink.jsx'
import CallAssignmentsTab from './CallAssignmentsTab.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { pageSizeForScreen } from '../utils/screen.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showInfo } from '../utils/notice.js'
import usePagedList from '../hooks/usePagedList.js'
import { plural } from '../utils/plural.js'
import { titleCaseName } from '../utils/homeSummary.js'

const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))

const PAGE_SIZE = pageSizeForScreen(50)

function CallResultBadge({ result }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${CALL_RESULT_CLASS[result]}`}>{CALL_RESULT_LABEL[result]}</span>
}

// canDelete: solo el Admin borra registros (el Supervisor solo consulta).
// Por páginas (docs/contexto.md, punto 58): el servidor filtra, ordena y cuenta, y llega
// una página. Antes bajaba todas las llamadas (71 mil: 13 s) y filtraba aquí.
function CallsHistoryTab({ canDelete }) {
  // Preguntas y código de seguridad en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [search, setSearch] = useState('')
  const [resultFilter, setResultFilter] = useState('todos')
  const [callerFilter, setCallerFilter] = useState('todos')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [version, setVersion] = useState(0)
  const [downloading, setDownloading] = useState(false)
  // Llamadas marcadas para borrar en bloque (se limpia al cambiar los filtros)
  const [selected, setSelected] = useState(() => new Set())
  // Quiénes han llamado y los coordinadores, para los filtros
  const [options, setOptions] = useState({ callers: [], coordinators: [] })
  const phone = useIsPhone()

  const params = useMemo(
    () => ({
      search: search.trim(),
      result: resultFilter,
      callerCedula: callerFilter,
      coordinatorCedula: coordinatorFilter,
      dateFrom,
      dateTo,
    }),
    [search, resultFilter, callerFilter, coordinatorFilter, dateFrom, dateTo],
  )
  const [page, loadMore, drop] = usePagedList('/calls', params, version, { pageSize: PAGE_SIZE })
  const visible = page.rows
  const total = page.total
  const loading = page.loading && visible.length === 0

  useEffect(() => {
    api
      .get('/calls/history-options')
      .then((res) => setOptions(res.data))
      .catch(() => {})
  }, [version])

  function reload() {
    setSelected(new Set())
    setVersion((v) => v + 1)
  }

  function resetPage(setter) {
    return (value) => {
      setter(value)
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

  // Borrar las marcadas: se manda la lista exacta; el servidor guarda un respaldo antes.
  async function handleDeleteSelected() {
    const ids = [...selected]
    if (ids.length === 0) return
    const data = await confirm({
      title: `¿Borrar ${plural(ids.length, 'llamada marcada', 'llamadas marcadas')}?`,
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
    drop((c) => gone.has(c.id))
    setSelected(new Set())
  }

  // Borrar todas las del filtro: el servidor borra las que cumplen los filtros, solo si
  // siguen siendo las que se ven (si alguien registró o borró llamadas, pide revisar).
  async function handleDeleteFiltered() {
    if (total === 0) return
    const data = await confirm({
      title: hasFilters
        ? `¿Borrar las ${plural(total, 'llamada', 'llamadas')} del filtro?`
        : `¿Borrar TODAS las llamadas del historial (${total.toLocaleString('es-CO')})?`,
      message: 'No se puede deshacer (antes se guarda un respaldo automático).',
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.post('/calls/bulk-delete', { filter: params, expected: total, specialCode }).then((r) => r.data),
      done: (d) => `Se borraron ${plural(d.deleted, 'llamada', 'llamadas')}.`,
    })
    if (!data) return
    reload()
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
    drop((c) => c.id === id)
    setSelected((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  // El Excel con los filtros de ahora: lo arma el servidor, de a partes (punto 58)
  async function handleExport() {
    if (total === 0) {
      showInfo('No hay llamadas para exportar con ese filtro')
      return
    }
    setDownloading(true)
    try {
      const res = await api.get('/calls/export.xlsx', { params, responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      // Con la fecha de hoy en Colombia, como el nombre que pone el servidor (que la pantalla no siempre puede leer)
      link.download = `llamadas_${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      showError('No se pudo descargar el Excel de llamadas', err)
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
            aria-label="Buscar por nombre o cédula"
            className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <select
            value={resultFilter}
            onChange={(e) => resetPage(setResultFilter)(e.target.value)}
            aria-label="Resultado"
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
            aria-label="Quién llamó"
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Llamadores</option>
            {options.callers.map(({ cedula, name }) => (
              <option key={cedula} value={cedula}>
                {titleCaseName(name)}
              </option>
            ))}
          </select>
          <select
            value={coordinatorFilter}
            onChange={(e) => resetPage(setCoordinatorFilter)(e.target.value)}
            aria-label="Coordinador"
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Coordinadores</option>
            {options.coordinators.map(({ cedula, name }) => (
              <option key={cedula} value={cedula}>
                {titleCaseName(name)}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => resetPage(setDateFrom)(e.target.value)}
            aria-label="Desde"
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => resetPage(setDateTo)(e.target.value)}
            aria-label="Hasta"
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
        </div>
        {canDelete && total > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-2 mb-1">
            <button
              onClick={handleDeleteSelected}
              disabled={selected.size === 0}
              className="text-xs border border-red-300 text-red-700 rounded px-3 py-1.5 hover:bg-red-50 disabled:opacity-40"
            >
              Borrar marcadas ({selected.size.toLocaleString('es-CO')})
            </button>
            <button
              onClick={handleDeleteFiltered}
              className="text-xs border border-red-300 text-red-700 rounded px-3 py-1.5 hover:bg-red-50 disabled:opacity-40"
            >
              {hasFilters ? 'Borrar todas las filtradas' : 'Borrar todas'} ({total.toLocaleString('es-CO')})
            </button>
          </div>
        )}
        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-500" aria-live="polite">
            {page.loading && visible.length === 0 ? 'Buscando…' : plural(total, 'llamada', 'llamadas')}
          </p>
          <div className="flex gap-2">
            <button onClick={reload} className="text-xs text-purple-600 hover:underline">
              Actualizar lista
            </button>
            <button
              onClick={handleExport}
              disabled={downloading}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              {downloading ? 'Preparando el Excel…' : 'Descargar Excel'}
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
                    {titleCaseName(c.affiliateName)}
                  </PersonLink>
                  <p className="text-xs text-gray-400">CC {c.personCedula}</p>
                </div>
                <CallResultBadge result={c.result} />
              </div>
              {c.note && <p className="text-sm text-gray-600 mt-1">{c.note}</p>}
              <p className="text-xs text-gray-500 mt-1">
                {c.leaderName ? <PersonLink cedula={c.leaderCedula}>{titleCaseName(c.leaderName)}</PersonLink> : 'Sin afiliado'}
                {c.coordinatorName && (
                  <>
                    {' · '}
                    <PersonLink cedula={c.coordinatorCedula} className="text-gray-500">
                      {titleCaseName(c.coordinatorName)}
                    </PersonLink>
                  </>
                )}
              </p>
              <div className="flex items-center justify-between gap-2 mt-1">
                <p className="text-xs text-gray-400">
                  {titleCaseName(c.callerName)} · {formatDate(c.calledAt)}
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
                    <PersonLink cedula={c.personCedula}>{titleCaseName(c.affiliateName)}</PersonLink>
                    <span className="block text-xs text-gray-400">CC {c.personCedula}</span>
                  </td>
                  <td className="px-3 py-2">
                    <CallResultBadge result={c.result} />
                  </td>
                  <td className="px-3 py-2 text-gray-600 max-w-xs truncate" title={c.note ?? ''}>
                    {c.note ?? '—'}
                  </td>
                  <td className="px-3 py-2 text-gray-600 text-xs">
                    {c.leaderName ? <PersonLink cedula={c.leaderCedula}>{titleCaseName(c.leaderName)}</PersonLink> : 'Sin afiliado'}
                    {c.coordinatorName && (
                      <span className="block">
                        <PersonLink cedula={c.coordinatorCedula} className="text-gray-500">
                          {titleCaseName(c.coordinatorName)}
                        </PersonLink>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-gray-600">{titleCaseName(c.callerName)}</td>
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

      {page.error && <p className="text-sm text-red-600 text-center py-2">{page.error}</p>}
      {visible.length < total && (
        <button
          onClick={loadMore}
          disabled={page.loading}
          className="w-full text-sm text-purple-600 hover:underline py-2 disabled:text-gray-400 disabled:no-underline"
        >
          {page.loading ? 'Cargando…' : `Cargar más (${(total - visible.length).toLocaleString('es-CO')} restantes)`}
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
