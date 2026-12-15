import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate } from '../utils/pedagogyUtils.js'
import { CALL_RESULT_OPTIONS, CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'
import { titleCaseName } from '../utils/homeSummary.js'

const PAGE_SIZE = 40

function CallStatusBadge({ result }) {
  if (!result) {
    return <span className="text-xs px-2 py-0.5 rounded-full border bg-gray-100 text-gray-500 border-gray-300">Sin llamar</span>
  }
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${CALL_RESULT_CLASS[result]}`}>{CALL_RESULT_LABEL[result]}</span>
}

// Modal con el detalle del Afiliado — su cadena completa (Líder/Coordinador),
// el teléfono como link "tel:" para llamar de una vez, el historial de
// llamadas anteriores, y el formulario para registrar una nueva. Cada fila
// siempre muestra nombre + cédula antes de nada, para no confundir a dos
// personas que comparten el mismo número de teléfono.
function CallDetailModal({ affiliate, onClose, onRegistered }) {
  const [history, setHistory] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [result, setResult] = useState('')
  const [note, setNote] = useState('')
  const [callbackAt, setCallbackAt] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    Promise.resolve().then(() => setLoadingHistory(true))
    api
      .get(`/calls/affiliates/${affiliate.personCedula}/history`)
      .then((res) => setHistory(res.data))
      .finally(() => setLoadingHistory(false))
  }, [affiliate.personCedula])

  async function handleSubmit(e) {
    e.preventDefault()
    if (!result) return
    setSaving(true)
    setSaveError('')
    try {
      const response = await api.post('/calls', {
        personCedula: affiliate.personCedula,
        result,
        note: note.trim() || undefined,
        callbackAt: result === 'volver_a_llamar' && callbackAt ? callbackAt : undefined,
      })
      setHistory((h) => [{ ...response.data, caller: { firstName: 'Tú', lastName: '' } }, ...h])
      onRegistered(affiliate.personCedula, { result, calledAt: response.data.calledAt, callerName: 'Tú' })
      setResult('')
      setNote('')
      setCallbackAt('')
    } catch (err) {
      setSaveError(err.response?.data?.message || 'No se pudo registrar la llamada. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl p-5 max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 gap-2">
          <p className="font-semibold text-gray-800 text-lg">{titleCaseName(fullName(affiliate.person))}</p>
          <button onClick={onClose} className="text-sm text-purple-600 hover:underline shrink-0">
            Cerrar
          </button>
        </div>

        <div className="space-y-1 text-sm mb-4">
          <p className="text-gray-600">
            <span className="text-gray-400">Cédula:</span> {affiliate.personCedula}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Celular:</span>{' '}
            {affiliate.person.phone ? (
              <a href={`tel:${affiliate.person.phone}`} className="text-purple-600 font-medium hover:underline">
                {affiliate.person.phone}
              </a>
            ) : (
              'No registrado'
            )}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Dirección:</span> {affiliate.person.address || 'No registrada'}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Barrio:</span> {affiliate.person.neighborhood || 'No registrado'}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Líder:</span> {titleCaseName(affiliate.leaderName)}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Coordinador:</span> {titleCaseName(affiliate.coordinatorName)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="border border-gray-200 rounded-lg p-3 mb-4 bg-gray-50">
          <p className="text-sm font-medium text-gray-700 mb-2">Registrar llamada</p>
          <select
            value={result}
            onChange={(e) => setResult(e.target.value)}
            required
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">— Elegir resultado —</option>
            {CALL_RESULT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          {result === 'volver_a_llamar' && (
            <input
              type="datetime-local"
              value={callbackAt}
              onChange={(e) => setCallbackAt(e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          )}

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="Nota (opcional)"
            rows={2}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
          />

          <button
            type="submit"
            disabled={!result || saving}
            className="w-full bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Registrar llamada'}
          </button>
          {saveError && (
            <p className="text-sm text-red-600 mt-2" role="alert">
              {saveError}
            </p>
          )}
        </form>

        <p className="text-sm font-medium text-gray-700 mb-2">Historial</p>
        {loadingHistory ? (
          <p className="text-sm text-gray-500">Cargando...</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía nadie lo ha llamado.</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="border border-gray-100 rounded p-2">
                <div className="flex items-center justify-between mb-0.5">
                  <CallStatusBadge result={h.result} />
                  <span className="text-xs text-gray-400">{formatDate(h.calledAt)}</span>
                </div>
                <p className="text-xs text-gray-500">Llamó: {titleCaseName(fullName(h.caller))}</p>
                {h.note && <p className="text-xs text-gray-600 mt-1">{h.note}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Antes bajaba los 40 mil afiliados (~20 MB) para buscar en el teléfono; ahora
// el servidor busca y filtra (GET /calls/affiliates/page) y llega de a
// PAGE_SIZE, con "Cargar más". Se ve y se usa igual.
function LlamadorCallPanel() {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [options, setOptions] = useState([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [leaderFilter, setLeaderFilter] = useState('todos')
  const [selected, setSelected] = useState(null)
  // Solo ve los afiliados de lo que el Admin le asignó (null = no se sabe aún)
  const [hasAssignments, setHasAssignments] = useState(null)
  const requestId = useRef(0)

  useEffect(() => {
    Promise.all([
      api.get('/calls/affiliates/filter-options').then((res) => setOptions(res.data)),
      api
        .get('/calls/my-assignments')
        .then((res) => setHasAssignments(res.data.coordinators + res.data.leaders > 0))
        .catch(() => setHasAssignments(null)),
    ])
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(id)
  }, [search])

  const pageParams = useCallback(
    (offset) => ({ search: debouncedSearch, status: statusFilter, coordinatorCedula: coordinatorFilter, leaderCedula: leaderFilter, limit: PAGE_SIZE, offset }),
    [debouncedSearch, statusFilter, coordinatorFilter, leaderFilter],
  )

  // Primera página cada vez que cambia un filtro (requestId descarta respuestas viejas)
  useEffect(() => {
    const id = ++requestId.current
    Promise.resolve().then(() => {
      setSearching(true)
      setError('')
    })
    api
      .get('/calls/affiliates/page', { params: pageParams(0) })
      .then((res) => {
        if (id !== requestId.current) return
        setRows(res.data.rows)
        setTotal(res.data.total)
      })
      .catch(() => id === requestId.current && setError('No se pudo cargar la lista. Revisa tu conexión e intenta de nuevo.'))
      .finally(() => id === requestId.current && setSearching(false))
  }, [pageParams])

  async function loadMore() {
    const id = requestId.current
    setLoadingMore(true)
    try {
      const res = await api.get('/calls/affiliates/page', { params: pageParams(rows.length) })
      if (id === requestId.current) setRows((prev) => [...prev, ...res.data.rows])
    } catch {
      setError('No se pudo cargar más. Intenta de nuevo.')
    } finally {
      setLoadingMore(false)
    }
  }

  const coordinatorOptions = useMemo(() => {
    const map = new Map()
    for (const o of options) if (o.coordinatorCedula) map.set(o.coordinatorCedula, o.coordinatorName)
    return [...map.entries()].sort((x, y) => x[1].localeCompare(y[1]))
  }, [options])

  const leaderOptions = useMemo(() => {
    const map = new Map()
    for (const o of options) {
      if (coordinatorFilter !== 'todos' && o.coordinatorCedula !== coordinatorFilter) continue
      map.set(o.leaderCedula, o.leaderName)
    }
    return [...map.entries()].sort((x, y) => x[1].localeCompare(y[1]))
  }, [options, coordinatorFilter])

  function updateCoordinatorFilter(value) {
    setCoordinatorFilter(value)
    setLeaderFilter('todos')
  }

  const handleSearchChange = setSearch
  const handleStatusChange = setStatusFilter
  const handleLeaderChange = setLeaderFilter

  // Al registrar una llamada, se actualiza esa fila sin recargar la lista. Si
  // con su nuevo estado ya no cumple el filtro (ej. estaba en "Sin llamar"),
  // sale de la lista, igual que antes.
  function handleRegistered(personCedula, lastCall) {
    const stillMatches = statusFilter === 'todos' || statusFilter === lastCall.result
    if (stillMatches) {
      setRows((prev) => prev.map((a) => (a.personCedula === personCedula ? { ...a, lastCall } : a)))
    } else {
      setRows((prev) => prev.filter((a) => a.personCedula !== personCedula))
      setTotal((t) => Math.max(t - 1, 0))
    }
    setSelected((prev) => (prev && prev.personCedula === personCedula ? { ...prev, lastCall } : prev))
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>
  if (hasAssignments === false) {
    return (
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Llamadas</p>
        <p className="text-sm text-gray-500">Todavía no tienes coordinadores ni líderes asignados. Pídele al Admin que te asigne a quién llamar.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-800">Llamadas</h2>
        <p className="text-sm text-gray-500">Busca un Afiliado, mira su teléfono y registra qué pasó en la llamada.</p>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-wrap gap-2 mb-1">
          <input
            type="text"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Buscar por nombre, cédula, celular o barrio..."
            className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <select
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los estados</option>
            <option value="sin_llamar">Sin llamar</option>
            {CALL_RESULT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={coordinatorFilter}
            onChange={(e) => updateCoordinatorFilter(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Coordinadores</option>
            {coordinatorOptions.map(([cedula, name]) => (
              <option key={cedula} value={cedula}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={leaderFilter}
            onChange={(e) => handleLeaderChange(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="todos">Todos los Líderes</option>
            {leaderOptions.map(([cedula, name]) => (
              <option key={cedula} value={cedula}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-gray-400">{searching ? 'Buscando…' : `${total} afiliado(s) encontrados`}</p>
        {error && <p className="text-sm text-red-600 mt-1">{error}</p>}
      </div>

      <div className={`divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden bg-white ${searching ? 'opacity-60' : ''}`}>
        {rows.length === 0 && !searching ? (
          <p className="text-sm text-gray-400 p-4">Nadie coincide con ese filtro.</p>
        ) : (
          rows.map((a) => (
            <button
              key={a.personCedula}
              onClick={() => setSelected(a)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{titleCaseName(fullName(a.person))}</p>
                <p className="text-xs text-gray-400 truncate">
                  CC {a.personCedula} — Líder: {titleCaseName(a.leaderName)} — Coordinador: {titleCaseName(a.coordinatorName)}
                </p>
              </div>
              <CallStatusBadge result={a.lastCall?.result} />
            </button>
          ))
        )}
      </div>

      {!searching && rows.length < total && (
        <button onClick={loadMore} disabled={loadingMore} className="w-full text-sm text-purple-600 hover:underline py-2 disabled:opacity-60">
          {loadingMore ? 'Cargando…' : `Cargar más (${total - rows.length} restantes)`}
        </button>
      )}

      {selected && <CallDetailModal affiliate={selected} onClose={() => setSelected(null)} onRegistered={handleRegistered} />}
    </div>
  )
}

export default LlamadorCallPanel
