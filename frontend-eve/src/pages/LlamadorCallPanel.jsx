import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate } from '../utils/pedagogyUtils.js'
import { CALL_RESULT_OPTIONS, CALL_RESULT_LABEL, CALL_RESULT_CLASS } from '../utils/callUtils.js'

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
      alert(err.response?.data?.message || 'Error al registrar la llamada')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl p-5 max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 gap-2">
          <p className="font-semibold text-gray-800 text-lg">{fullName(affiliate.person)}</p>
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
            <span className="text-gray-400">Líder:</span> {affiliate.leaderName}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Coordinador:</span> {affiliate.coordinatorName}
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
                <p className="text-xs text-gray-500">Llamó: {fullName(h.caller)}</p>
                {h.note && <p className="text-xs text-gray-600 mt-1">{h.note}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function LlamadorCallPanel() {
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [coordinatorFilter, setCoordinatorFilter] = useState('todos')
  const [leaderFilter, setLeaderFilter] = useState('todos')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    api.get('/calls/affiliates').then((res) => {
      setAffiliates(res.data)
      setLoading(false)
    })
  }, [])

  const coordinatorOptions = useMemo(() => {
    const map = new Map()
    for (const a of affiliates) {
      if (a.coordinatorCedula) map.set(a.coordinatorCedula, a.coordinatorName)
    }
    return [...map.entries()].sort((x, y) => x[1].localeCompare(y[1]))
  }, [affiliates])

  const leaderOptions = useMemo(() => {
    const map = new Map()
    for (const a of affiliates) {
      if (coordinatorFilter !== 'todos' && a.coordinatorCedula !== coordinatorFilter) continue
      map.set(a.leaderCedula, a.leaderName)
    }
    return [...map.entries()].sort((x, y) => x[1].localeCompare(y[1]))
  }, [affiliates, coordinatorFilter])

  function updateCoordinatorFilter(value) {
    setCoordinatorFilter(value)
    setLeaderFilter('todos')
    setVisibleCount(PAGE_SIZE)
  }

  function handleSearchChange(value) {
    setSearch(value)
    setVisibleCount(PAGE_SIZE)
  }

  function handleStatusChange(value) {
    setStatusFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  function handleLeaderChange(value) {
    setLeaderFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  const filtered = affiliates.filter((a) => {
    const term = search.trim().toLowerCase()
    const matchesSearch =
      term === '' ||
      fullName(a.person).toLowerCase().includes(term) ||
      a.personCedula.includes(term) ||
      (a.person.phone ?? '').includes(term) ||
      (a.person.neighborhood ?? '').toLowerCase().includes(term)
    const matchesStatus =
      statusFilter === 'todos' ? true : statusFilter === 'sin_llamar' ? !a.lastCall : a.lastCall?.result === statusFilter
    const matchesCoordinator = coordinatorFilter === 'todos' || a.coordinatorCedula === coordinatorFilter
    const matchesLeader = leaderFilter === 'todos' || a.leaderCedula === leaderFilter
    return matchesSearch && matchesStatus && matchesCoordinator && matchesLeader
  })

  const visible = filtered.slice(0, visibleCount)

  function handleRegistered(personCedula, lastCall) {
    setAffiliates((prev) => prev.map((a) => (a.personCedula === personCedula ? { ...a, lastCall } : a)))
    setSelected((prev) => (prev && prev.personCedula === personCedula ? { ...prev, lastCall } : prev))
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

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
        <p className="text-xs text-gray-400">{filtered.length} afiliado(s) encontrados</p>
      </div>

      <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden bg-white">
        {visible.length === 0 ? (
          <p className="text-sm text-gray-400 p-4">Nadie coincide con ese filtro.</p>
        ) : (
          visible.map((a) => (
            <button
              key={a.personCedula}
              onClick={() => setSelected(a)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{fullName(a.person)}</p>
                <p className="text-xs text-gray-400 truncate">
                  CC {a.personCedula} — Líder: {a.leaderName} — Coordinador: {a.coordinatorName}
                </p>
              </div>
              <CallStatusBadge result={a.lastCall?.result} />
            </button>
          ))
        )}
      </div>

      {visibleCount < filtered.length && (
        <button
          onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
          className="w-full text-sm text-purple-600 hover:underline py-2"
        >
          Cargar más ({filtered.length - visibleCount} restantes)
        </button>
      )}

      {selected && <CallDetailModal affiliate={selected} onClose={() => setSelected(null)} onRegistered={handleRegistered} />}
    </div>
  )
}

export default LlamadorCallPanel
