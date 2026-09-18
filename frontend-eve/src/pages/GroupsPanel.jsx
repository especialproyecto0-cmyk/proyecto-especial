import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'

function GroupsPanel() {
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    loadData()
  }, [])

  function loadData() {
    return Promise.all([api.get('/groups'), api.get('/coordinators')]).then(([groupsRes, coordsRes]) => {
      setGroups(groupsRes.data)
      setCoordinators(coordsRes.data)
      setLoading(false)
    })
  }

  const coordinatorCountByGroup = useMemo(() => {
    const counts = {}
    coordinators.forEach((c) => {
      if (c.groupCode) counts[c.groupCode] = (counts[c.groupCode] || 0) + 1
    })
    return counts
  }, [coordinators])

  const filtered = groups.filter(
    (g) => search === '' || g.name.toLowerCase().includes(search.toLowerCase()) || g.code.includes(search),
  )

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <StatCard label="Grupos" value={filtered.length} />
        <StatCard
          label="Coordinadores"
          value={filtered.reduce((sum, g) => sum + (coordinatorCountByGroup[g.code] || 0), 0)}
        />
      </div>

      <input
        type="text"
        placeholder="Buscar grupo..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Código</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Nombre</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Coordinadores</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((g) => (
              <tr
                key={g.code}
                onClick={() => setSelected(g)}
                className="border-t border-gray-100 hover:bg-gray-50 cursor-pointer"
              >
                <td className="px-4 py-3 text-gray-600">{g.code}</td>
                <td className="px-4 py-3 text-gray-800">{g.name}</td>
                <td className="px-4 py-3">
                  <span className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded text-xs font-medium">
                    {coordinatorCountByGroup[g.code] || 0}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filtered.length === 0 && (
        <p className="text-center text-gray-400 py-8">
          {groups.length === 0 ? 'No hay grupos creados todavía' : 'Nadie coincide con la búsqueda'}
        </p>
      )}

      {selected && (
        <EntityDetailModal
          title="Grupo"
          cedula={selected.code}
          cedulaLabel="Código"
          endpoint="/groups"
          initial={{ name: selected.name }}
          fields={[{ key: 'name', label: 'Nombre' }]}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null)
            loadData()
          }}
          onDeleted={() => {
            setSelected(null)
            loadData()
          }}
        />
      )}
    </div>
  )
}

function StatCard({ label, value }) {
  return (
    <div className="bg-white rounded-lg shadow p-4 text-center">
      <p className="text-2xl font-bold text-gray-800">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  )
}

export default GroupsPanel