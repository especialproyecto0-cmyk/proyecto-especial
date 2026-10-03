import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'
import { SortableHeader, EditButton } from './tableShared.jsx'
import PersonLink from './PersonLink.jsx'

// Con hasta 40 mil afiliados, pintar una <tr> por cada uno cuelga el navegador
// varios segundos (o más, en una PC lenta) — nadie se pone a hacer scroll por
// 40 mil filas de todas formas, para eso está el buscador. Se muestran de a
// PAGE_SIZE, con un botón para traer más.
const PAGE_SIZE = 200

function AffiliatesPanel({ initialLeaderFilter, readOnly = false }) {
  const [affiliates, setAffiliates] = useState([])
  const [leadersByCedula, setLeadersByCedula] = useState({})
  const [allLeaders, setAllLeaders] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const [search, setSearch] = useState('')
  const [leaderFilter, setLeaderFilter] = useState(initialLeaderFilter || 'todos')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [sortField, setSortField] = useState('name')
  const [sortDirection, setSortDirection] = useState('asc')

  // Si llegamos a este panel desde "ver afiliados" de otro líder, respetamos ese filtro.
  // Ajuste durante el render (no en un efecto) para no disparar un re-render extra.
  const [prevInitialLeaderFilter, setPrevInitialLeaderFilter] = useState(initialLeaderFilter)
  if (initialLeaderFilter !== prevInitialLeaderFilter) {
    setPrevInitialLeaderFilter(initialLeaderFilter)
    if (initialLeaderFilter) setLeaderFilter(initialLeaderFilter)
  }

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    setLoading(true)
    try {
      const [affiliatesRes, leadersRes] = await Promise.all([api.get('/affiliates'), api.get('/leaders')])
      setAffiliates(affiliatesRes.data)
      setAllLeaders(leadersRes.data)

      const map = {}
      leadersRes.data.forEach((l) => {
        map[l.personCedula] = `${l.person.firstName} ${l.person.lastName}`
      })
      setLeadersByCedula(map)
    } catch (err) {
      console.error('Error cargando afiliados', err)
    } finally {
      setLoading(false)
    }
  }

  const uniqueLeaders = useMemo(() => {
    const set = new Map()
    affiliates.forEach((a) => {
      const name = leadersByCedula[a.leaderCedula]
      if (name) set.set(a.leaderCedula, name)
    })
    return Array.from(set.entries())
  }, [affiliates, leadersByCedula])

  const filteredAffiliates = affiliates.filter((a) => {
    const fullName = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
    const matchesSearch = search === '' || fullName.includes(search.toLowerCase()) || a.personCedula.includes(search)
    const matchesLeader = leaderFilter === 'todos' || a.leaderCedula === leaderFilter
    const matchesStatus = statusFilter === 'todos' || a.photoStatus === statusFilter
    return matchesSearch && matchesLeader && matchesStatus
  })

  const sortedAffiliates = [...filteredAffiliates].sort((a, b) => {
    let valueA, valueB
    if (sortField === 'name') {
      valueA = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
      valueB = `${b.person.firstName} ${b.person.lastName}`.toLowerCase()
    } else if (sortField === 'cedula') {
      valueA = a.personCedula
      valueB = b.personCedula
    } else if (sortField === 'leader') {
      valueA = (leadersByCedula[a.leaderCedula] || '').toLowerCase()
      valueB = (leadersByCedula[b.leaderCedula] || '').toLowerCase()
    } else if (sortField === 'status') {
      valueA = a.photoStatus
      valueB = b.photoStatus
    }
    if (valueA < valueB) return sortDirection === 'asc' ? -1 : 1
    if (valueA > valueB) return sortDirection === 'asc' ? 1 : -1
    return 0
  })

  function handleSort(field) {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
    setVisibleCount(PAGE_SIZE) // vuelve a la página 1 al reordenar
  }

  // Cada filtro vuelve a la página 1 al cambiar — si no, uno podría quedar "en
  // la página 30" de una búsqueda que ahora solo tiene 3 resultados
  function updateSearch(value) {
    setSearch(value)
    setVisibleCount(PAGE_SIZE)
  }
  function updateLeaderFilter(value) {
    setLeaderFilter(value)
    setVisibleCount(PAGE_SIZE)
  }
  function updateStatusFilter(value) {
    setStatusFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando afiliados...</div>
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Afiliados</h2>

      <div className="flex gap-2 mb-4 flex-wrap">
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => updateSearch(e.target.value)}
          className="flex-1 min-w-40 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={leaderFilter}
          onChange={(e) => updateLeaderFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los líderes</option>
          {uniqueLeaders.map(([cedula, name]) => (
            <option key={cedula} value={cedula}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => updateStatusFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los estados</option>
          <option value="pending">Sin foto</option>
          <option value="uploaded">Por validar</option>
          <option value="approved">Validado</option>
          <option value="rejected">Rechazado</option>
        </select>
      </div>

      <p className="text-sm text-gray-500 mb-2">
        Mostrando {Math.min(visibleCount, sortedAffiliates.length)} de {sortedAffiliates.length} filtrados ({affiliates.length} en total)
      </p>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <SortableHeader label="Nombre" field="name" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <SortableHeader label="Cédula" field="cedula" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <th className="text-left px-4 py-3 font-medium text-gray-600">Teléfono</th>
              <SortableHeader label="Líder" field="leader" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <SortableHeader label="Estado" field="status" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              {!readOnly && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {sortedAffiliates.slice(0, visibleCount).map((a) => (
              <tr key={a.personCedula} className="border-t border-gray-100 hover:bg-gray-50">
                <td className="px-4 py-3 text-gray-800">
                  <PersonLink cedula={a.personCedula}>
                    {a.person.firstName} {a.person.lastName}
                  </PersonLink>
                </td>
                <td className="px-4 py-3 text-gray-600">{a.personCedula}</td>
                <td className="px-4 py-3 text-gray-600">{a.person.phone || '—'}</td>
                <td className="px-4 py-3 text-gray-600">
                  {leadersByCedula[a.leaderCedula] ? <PersonLink cedula={a.leaderCedula}>{leadersByCedula[a.leaderCedula]}</PersonLink> : '—'}
                </td>
                <td className="px-4 py-3">
                  <PhotoStatusBadge status={a.photoStatus} />
                </td>
                {!readOnly && (
                  <td className="px-4 py-3 text-right">
                    <EditButton onClick={() => setSelected(a)} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sortedAffiliates.length === 0 && (
        <p className="text-center text-gray-400 py-8">No se encontraron afiliados con ese filtro</p>
      )}

      {visibleCount < sortedAffiliates.length && (
        <button
          onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
          className="mt-3 w-full text-sm text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg py-2"
        >
          Ver más ({sortedAffiliates.length - visibleCount} restantes)
        </button>
      )}

      {selected && !readOnly && (
        <EntityDetailModal
          title="Afiliado"
          cedula={selected.personCedula}
          endpoint="/affiliates"
          initial={{
            firstName: selected.person.firstName,
            lastName: selected.person.lastName,
            phone: selected.person.phone,
            phone2: selected.person.phone2,
            email: selected.person.email,
            address: selected.person.address,
            neighborhood: selected.person.neighborhood,
            municipality: selected.person.municipality,
          }}
          fields={[
            { key: 'firstName', label: 'Nombres' },
            { key: 'lastName', label: 'Apellidos' },
            { key: 'phone', label: 'Teléfono celular' },
            { key: 'phone2', label: 'Teléfono fijo' },
            { key: 'email', label: 'Email' },
            { key: 'address', label: 'Dirección' },
            { key: 'neighborhood', label: 'Barrio' },
            { key: 'municipality', label: 'Ciudad' },
          ]}
          parent={{
            label: 'Líder',
            field: 'leaderCedula',
            value: selected.leaderCedula,
            options: allLeaders.map((l) => ({ value: l.personCedula, label: `${l.person.firstName} ${l.person.lastName}` })),
          }}
          extra={<VotingInfoBlock affiliate={selected} />}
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

// Datos que llena el cruce contra el censo (CensusService) — puesto, mesa,
// etc. Solo lectura a propósito: cambiarlos a mano no tendría sentido, salen
// siempre del cruce, así que se muestran aparte de los campos editables.
function VotingInfoBlock({ affiliate }) {
  const statusLabels = { found: 'Encontrado en censo', not_found: 'No encontrado en censo', not_crossed: 'Sin cruzar todavía' }
  const rows = [
    { label: 'Estado en censo', value: statusLabels[affiliate.crossStatus] || affiliate.crossStatus },
    { label: 'Departamento', value: affiliate.votingDepartment },
    { label: 'Municipio', value: affiliate.votingMunicipality },
    { label: 'Zona', value: affiliate.votingZone },
    { label: 'Localidad', value: affiliate.votingLocality },
    { label: 'Puesto de votación', value: affiliate.votingPlace },
    { label: 'Dirección del puesto', value: affiliate.votingAddress },
    { label: 'Mesa', value: affiliate.votingTable },
  ]

  return (
    <div>
      <p className="font-medium text-gray-800 mb-1">Censo y Votación</p>
      <p className="text-xs text-gray-400 mb-3">Lo calcula el cruce contra el censo — no se puede editar a mano.</p>
      <div className="grid grid-cols-2 gap-3">
        {rows.map((r) => (
          <div key={r.label}>
            <p className="text-xs text-gray-500">{r.label}</p>
            <p className="text-sm text-gray-800">{r.value || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function PhotoStatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', style: 'bg-red-100 text-red-700' },
    uploaded: { label: 'Por validar', style: 'bg-yellow-100 text-yellow-700' },
    approved: { label: '✓ Validado', style: 'bg-green-100 text-green-700' },
    rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
  }
  const { label, style } = config[status] || config.pending
  return <span className={`text-xs px-2 py-0.5 rounded font-medium ${style}`}>{label}</span>
}

export default AffiliatesPanel