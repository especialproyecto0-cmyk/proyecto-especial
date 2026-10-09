import { useState, useEffect, useMemo, lazy, Suspense } from 'react'
import api from '../api/axios.js'
import { formatDate } from '../utils/pedagogyUtils.js'
import { CALL_RESULT_OPTIONS, CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'
import PersonLink from './PersonLink.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { pageSizeForScreen } from '../utils/screen.js'

const ExcelUploadCard = lazy(() => import('./ExcelUploadCard.jsx'))

const PAGE_SIZE = pageSizeForScreen(50)

function CallResultBadge({ result }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${CALL_RESULT_CLASS[result]}`}>{CALL_RESULT_LABEL[result]}</span>
}

// canDelete: solo el Admin borra registros (el Supervisor solo consulta).
function CallsHistoryTab({ canDelete }) {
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
    }
  }

  async function handleDelete(id) {
    if (!confirm('¿Borrar este registro de llamada? No se puede deshacer.')) return
    try {
      await api.delete(`/calls/${id}`)
      setCalls((prev) => prev.filter((c) => c.id !== id))
    } catch (err) {
      alert(err.response?.data?.message || 'Error al borrar')
    }
  }

  async function handleExport() {
    if (filtered.length === 0) {
      alert('No hay llamadas para exportar con ese filtro')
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
                <div className="min-w-0">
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
                <tr key={c.id} className="border-b border-gray-100">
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

// canEdit: el Admin sube Excel y borra; el Supervisor solo ve el historial.
function CallsAdminPanel({ canEdit = true }) {
  const [subTab, setSubTab] = useState('history')

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Llamadas</h2>

      {canEdit && (
        <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit">
          <button
            onClick={() => setSubTab('history')}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              subTab === 'history' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Historial
          </button>
          <button
            onClick={() => setSubTab('upload')}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              subTab === 'upload' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Subir Excel
          </button>
        </div>
      )}

      {(subTab === 'history' || !canEdit) && <CallsHistoryTab canDelete={canEdit} />}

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
