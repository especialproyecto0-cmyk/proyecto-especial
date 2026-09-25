import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate } from '../utils/pedagogyUtils.js'

const TABS = [
  { id: 'rounds', label: 'Rondas' },
  { id: 'assignments', label: 'Asignaciones' },
  { id: 'history', label: 'Historial' },
]

function RoundsTab({ rounds, onCreated }) {
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  async function handleCreate() {
    if (!name.trim()) return
    setCreating(true)
    setError('')
    try {
      const res = await api.post('/affiliate-pedagogy/rounds', { name: name.trim() })
      onCreated(res.data)
      setName('')
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo crear la ronda')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Rondas de Pedagogía de Afiliados</p>
      <p className="text-xs text-gray-500 mb-3">
        Cada ronda es una vuelta completa de visitas — un Pedagogo asignado a una ronda ve a cada afiliado en blanco, sin ver la foto de rondas anteriores.
      </p>

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          placeholder="Nombre de la ronda (ej. Ronda 1)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <button
          onClick={handleCreate}
          disabled={creating || !name.trim()}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Crear
        </button>
      </div>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      {rounds.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no hay ninguna ronda creada.</p>
      ) : (
        <div className="space-y-1">
          {rounds.map((r) => (
            <div key={r.id} className="px-3 py-2 rounded border border-gray-100 text-sm text-gray-800">
              {r.name}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function LeaderPicker({ leaders, value, onChange, excludeCedulas }) {
  const [search, setSearch] = useState('')
  const trimmed = search.trim().toLowerCase()
  const matches = useMemo(() => {
    if (trimmed === '') return []
    return leaders
      .filter((l) => !excludeCedulas.includes(l.personCedula))
      .filter((l) => fullName(l.person).toLowerCase().includes(trimmed) || l.personCedula.includes(trimmed))
      .slice(0, 20)
  }, [leaders, trimmed, excludeCedulas])

  const selected = leaders.find((l) => l.personCedula === value)

  if (selected) {
    return (
      <div className="flex items-center justify-between border border-gray-300 rounded px-3 py-2 text-sm bg-gray-50">
        <span className="text-gray-800">{fullName(selected.person)} — CC {selected.personCedula}</span>
        <button onClick={() => onChange(null)} className="text-xs text-purple-600 hover:underline shrink-0 ml-2">
          Cambiar
        </button>
      </div>
    )
  }

  return (
    <div>
      <input
        type="text"
        placeholder="Buscar líder por nombre o cédula..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      {trimmed !== '' && (
        <div className="max-h-48 overflow-y-auto mt-1 border border-gray-200 rounded divide-y divide-gray-100">
          {matches.length === 0 ? (
            <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
          ) : (
            matches.map((l) => (
              <button
                key={l.personCedula}
                onClick={() => {
                  onChange(l.personCedula)
                  setSearch('')
                }}
                className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-50"
              >
                {fullName(l.person)} — CC {l.personCedula}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function AssignmentsTab({ rounds, pedagogos, leaders }) {
  const [roundId, setRoundId] = useState(rounds[0]?.id ?? null)
  const [assignments, setAssignments] = useState([])
  const [loading, setLoading] = useState(false)
  const [pedagogoCedula, setPedagogoCedula] = useState('')
  const [leaderCedula, setLeaderCedula] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function loadAssignments(id) {
    if (!id) return
    setLoading(true)
    api
      .get('/affiliate-pedagogy/assignments', { params: { roundId: id } })
      .then((res) => setAssignments(res.data))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!roundId) return
    Promise.resolve().then(() => setLoading(true))
    api
      .get('/affiliate-pedagogy/assignments', { params: { roundId } })
      .then((res) => setAssignments(res.data))
      .finally(() => setLoading(false))
  }, [roundId])

  async function handleAssign() {
    if (!roundId || !pedagogoCedula || !leaderCedula) return
    setSaving(true)
    setError('')
    try {
      await api.post('/affiliate-pedagogy/assignments', { roundId, pedagogoCedula, leaderCedula })
      setLeaderCedula(null)
      loadAssignments(roundId)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo asignar')
    } finally {
      setSaving(false)
    }
  }

  async function handleUnassign(id) {
    await api.delete(`/affiliate-pedagogy/assignments/${id}`)
    loadAssignments(roundId)
  }

  if (rounds.length === 0) {
    return <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-400">Primero crea una ronda en la pestaña "Rondas".</div>
  }

  const assignedCedulas = assignments.map((a) => a.leaderCedula)

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-3">Asignar líderes a Pedagogos, por ronda</p>

      <label className="text-xs text-gray-500 block mb-1">Ronda</label>
      <select
        value={roundId ?? ''}
        onChange={(e) => setRoundId(Number(e.target.value))}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      >
        {rounds.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>

      <div className="border border-gray-200 rounded-lg p-3 mb-4 space-y-3">
        <div>
          <label className="text-xs text-gray-500 block mb-1">Pedagogo</label>
          <select
            value={pedagogoCedula}
            onChange={(e) => setPedagogoCedula(e.target.value)}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Elige un pedagogo...</option>
            {pedagogos.map((p) => (
              <option key={p.personCedula} value={p.personCedula}>
                {fullName(p.person)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 block mb-1">Líder (completo, con todos sus afiliados)</label>
          <LeaderPicker leaders={leaders} value={leaderCedula} onChange={setLeaderCedula} excludeCedulas={assignedCedulas} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          onClick={handleAssign}
          disabled={saving || !pedagogoCedula || !leaderCedula}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Asignar
        </button>
      </div>

      <p className="text-sm text-gray-500 mb-2">Asignados en esta ronda:</p>
      {loading ? (
        <p className="text-sm text-gray-500">Cargando...</p>
      ) : assignments.length === 0 ? (
        <p className="text-sm text-gray-400">Todavía no hay nadie asignado en esta ronda.</p>
      ) : (
        <div className="space-y-1">
          {assignments.map((a) => (
            <div key={a.id} className="flex items-center justify-between px-3 py-2 rounded border border-gray-100 text-sm">
              <span className="text-gray-800">
                {fullName(a.leader?.person)} <span className="text-gray-400">(líder)</span> → {fullName(a.pedagogo)}
              </span>
              <button onClick={() => handleUnassign(a.id)} className="text-red-500 hover:underline text-xs shrink-0 ml-2">
                Quitar
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function HistoryTab() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [selected, setSelected] = useState(null)
  const [history, setHistory] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === '') {
      Promise.resolve().then(() => setResults([]))
      return
    }
    Promise.resolve().then(() => setSearching(true))
    const timeoutId = setTimeout(() => {
      api
        .get('/affiliate-pedagogy/affiliates/search', { params: { q: trimmed } })
        .then((res) => setResults(res.data))
        .finally(() => setSearching(false))
    }, 300)
    return () => clearTimeout(timeoutId)
  }, [query])

  function openAffiliate(affiliate) {
    setSelected(affiliate)
    setLoadingHistory(true)
    api
      .get(`/affiliate-pedagogy/affiliates/${affiliate.personCedula}/history`)
      .then((res) => setHistory(res.data))
      .finally(() => setLoadingHistory(false))
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Historial de un afiliado</p>
      <p className="text-xs text-gray-500 mb-3">Busca a un afiliado para ver su foto de cada ronda.</p>

      <input
        type="text"
        placeholder="Buscar por nombre o cédula..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {query.trim() !== '' && !selected && (
        <div className="max-h-56 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100 mb-3">
          {searching ? (
            <p className="text-sm text-gray-400 px-3 py-2">Buscando...</p>
          ) : results.length === 0 ? (
            <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
          ) : (
            results.map((a) => (
              <button key={a.personCedula} onClick={() => openAffiliate(a)} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                {fullName(a.person)} — CC {a.personCedula}
              </button>
            ))
          )}
        </div>
      )}

      {selected && (
        <div className="border border-gray-200 rounded-lg p-3">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-medium text-gray-800">
              {fullName(selected.person)} — CC {selected.personCedula}
            </p>
            <button
              onClick={() => {
                setSelected(null)
                setHistory([])
              }}
              className="text-xs text-purple-600 hover:underline shrink-0 ml-2"
            >
              Cerrar
            </button>
          </div>

          {loadingHistory ? (
            <p className="text-sm text-gray-500">Cargando...</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-gray-400">Todavía no tiene ninguna foto registrada.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {history.map((h) => (
                <div key={h.roundId} className="text-center">
                  <img src={h.url} alt={h.roundName} className="w-28 h-28 object-cover rounded border border-gray-200 mb-1" />
                  <p className="text-xs text-gray-700 font-medium">{h.roundName}</p>
                  <p className="text-xs text-gray-400">{formatDate(h.uploadedAt)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function AffiliatePedagogyAdminPanel() {
  const [tab, setTab] = useState('rounds')
  const [rounds, setRounds] = useState([])
  const [pedagogos, setPedagogos] = useState([])
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([api.get('/affiliate-pedagogy/rounds'), api.get('/affiliate-pedagogy/pedagogos'), api.get('/leaders')])
      .then(([roundsRes, pedagogosRes, leadersRes]) => {
        setRounds(roundsRes.data)
        setPedagogos(pedagogosRes.data)
        setLeaders(leadersRes.data)
      })
      .finally(() => setLoading(false))
  }, [])

  function handleRoundCreated(round) {
    setRounds((prev) => [...prev, round])
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <div className="flex gap-2 mb-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`text-sm px-3 py-1.5 rounded-full border ${
              tab === t.id ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-600 border-gray-300 hover:border-purple-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'rounds' && <RoundsTab rounds={rounds} onCreated={handleRoundCreated} />}
      {tab === 'assignments' && <AssignmentsTab rounds={rounds} pedagogos={pedagogos} leaders={leaders} />}
      {tab === 'history' && <HistoryTab />}
    </div>
  )
}

export default AffiliatePedagogyAdminPanel
