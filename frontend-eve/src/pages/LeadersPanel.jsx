import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'
import ClaimsReport from './ClaimsReport.jsx'
import { SortableHeader, StatCard, EditButton } from './tableShared.jsx'
import PersonLink from './PersonLink.jsx'

// Igual que en Afiliados: con muchos líderes, pintarlos todos de una cuelga
// el navegador un rato — se muestran de a PAGE_SIZE con un botón "Ver más".
const PAGE_SIZE = 200

// initialCoordinatorFilter: opcional — si viene de "ver líderes" de un coordinador puntual,
// arranca ya filtrado por él
function LeadersPanel({ initialCoordinatorFilter, onViewAffiliates, readOnly = false }) {
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [coordinatorsByCedula, setCoordinatorsByCedula] = useState({})
  const [allCoordinators, setAllCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const [search, setSearch] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState(initialCoordinatorFilter || 'todos')
  const [sortField, setSortField] = useState('name')
  const [sortDirection, setSortDirection] = useState('asc')

  // Si llegamos a este panel desde "ver líderes" de otro coordinador, respetamos ese filtro.
  // Ajuste durante el render (no en un efecto) para no disparar un re-render extra.
  const [prevInitialCoordinatorFilter, setPrevInitialCoordinatorFilter] = useState(initialCoordinatorFilter)
  if (initialCoordinatorFilter !== prevInitialCoordinatorFilter) {
    setPrevInitialCoordinatorFilter(initialCoordinatorFilter)
    if (initialCoordinatorFilter) setCoordinatorFilter(initialCoordinatorFilter)
  }

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    setLoading(true)
    try {
      const [leadersRes, affiliatesRes, coordsRes] = await Promise.all([
        api.get('/leaders'),
        api.get('/affiliates'),
        api.get('/coordinators'),
      ])
      setLeaders(leadersRes.data)
      setAffiliates(affiliatesRes.data)
      setAllCoordinators(coordsRes.data)

      const map = {}
      coordsRes.data.forEach((c) => {
        map[c.personCedula] = `${c.person.firstName} ${c.person.lastName}`
      })
      setCoordinatorsByCedula(map)
    } catch (err) {
      console.error('Error cargando líderes', err)
    } finally {
      setLoading(false)
    }
  }

  const affiliateCountByLeader = useMemo(() => {
    const counts = {}
    affiliates.forEach((a) => {
      counts[a.leaderCedula] = (counts[a.leaderCedula] || 0) + 1
    })
    return counts
  }, [affiliates])

  const uniqueCoordinators = useMemo(() => {
    const set = new Map()
    leaders.forEach((l) => {
      const name = coordinatorsByCedula[l.coordinatorCedula]
      if (name) set.set(l.coordinatorCedula, name)
    })
    return Array.from(set.entries())
  }, [leaders, coordinatorsByCedula])

  const filteredLeaders = leaders.filter((l) => {
    const fullName = `${l.person.firstName} ${l.person.lastName}`.toLowerCase()
    const matchesSearch = search === '' || fullName.includes(search.toLowerCase()) || l.personCedula.includes(search)
    const matchesCoordinator = coordinatorFilter === 'todos' || l.coordinatorCedula === coordinatorFilter
    return matchesSearch && matchesCoordinator
  })

  const sortedLeaders = [...filteredLeaders].sort((a, b) => {
    let valueA, valueB
    if (sortField === 'name') {
      valueA = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
      valueB = `${b.person.firstName} ${b.person.lastName}`.toLowerCase()
    } else if (sortField === 'cedula') {
      valueA = a.personCedula
      valueB = b.personCedula
    } else if (sortField === 'coordinator') {
      valueA = (coordinatorsByCedula[a.coordinatorCedula] || '').toLowerCase()
      valueB = (coordinatorsByCedula[b.coordinatorCedula] || '').toLowerCase()
    } else if (sortField === 'affiliates') {
      valueA = affiliateCountByLeader[a.personCedula] || 0
      valueB = affiliateCountByLeader[b.personCedula] || 0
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

  // Cada filtro vuelve a la página 1 al cambiar
  function updateSearch(value) {
    setSearch(value)
    setVisibleCount(PAGE_SIZE)
  }
  function updateCoordinatorFilter(value) {
    setCoordinatorFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando líderes...</div>
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Líderes</h2>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <StatCard label="Líderes" value={filteredLeaders.length} />
        <StatCard
          label="Afiliados totales"
          value={filteredLeaders.reduce((sum, l) => sum + (affiliateCountByLeader[l.personCedula] || 0), 0)}
        />
      </div>

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => updateSearch(e.target.value)}
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={coordinatorFilter}
          onChange={(e) => updateCoordinatorFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los coordinadores</option>
          {uniqueCoordinators.map(([cedula, name]) => (
            <option key={cedula} value={cedula}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <p className="text-sm text-gray-500 mb-2">
        Mostrando {Math.min(visibleCount, sortedLeaders.length)} de {sortedLeaders.length} filtrados ({leaders.length} en total)
      </p>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <SortableHeader label="Nombre" field="name" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <SortableHeader label="Cédula" field="cedula" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <th className="text-left px-4 py-3 font-medium text-gray-600">Teléfono</th>
              <SortableHeader label="Coordinador" field="coordinator" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              <SortableHeader label="Afiliados" field="affiliates" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
              {!readOnly && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {sortedLeaders.slice(0, visibleCount).map((l) => (
              <tr key={l.personCedula} className="border-t border-gray-100 hover:bg-gray-50">
                <td className="px-4 py-3 text-gray-800">
                  <PersonLink cedula={l.personCedula}>
                    {l.person.firstName} {l.person.lastName}
                  </PersonLink>
                </td>
                <td className="px-4 py-3 text-gray-600">{l.personCedula}</td>
                <td className="px-4 py-3 text-gray-600">{l.person.phone || '—'}</td>
                <td className="px-4 py-3 text-gray-600">
                  {coordinatorsByCedula[l.coordinatorCedula] ? (
                    <PersonLink cedula={l.coordinatorCedula}>{coordinatorsByCedula[l.coordinatorCedula]}</PersonLink>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => onViewAffiliates(l.personCedula, `${l.person.firstName} ${l.person.lastName}`)}
                    className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-xs font-medium hover:bg-blue-200"
                  >
                    {affiliateCountByLeader[l.personCedula] || 0} ver →
                  </button>
                </td>
                {!readOnly && (
                  <td className="px-4 py-3 text-right">
                    <EditButton onClick={() => setSelected(l)} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sortedLeaders.length === 0 && (
        <p className="text-center text-gray-400 py-8">No se encontraron líderes con ese filtro</p>
      )}

      {visibleCount < sortedLeaders.length && (
        <button
          onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
          className="mt-3 w-full text-sm text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg py-2"
        >
          Ver más ({sortedLeaders.length - visibleCount} restantes)
        </button>
      )}

      {selected && !readOnly && (
        <EntityDetailModal
          title="Líder"
          cedula={selected.personCedula}
          endpoint="/leaders"
          initial={{
            firstName: selected.person.firstName,
            lastName: selected.person.lastName,
            phone: selected.person.phone,
            phone2: selected.person.phone2,
            email: selected.person.email,
            address: selected.person.address,
            neighborhood: selected.person.neighborhood,
            municipality: selected.person.municipality,
            birthDate: selected.person.birthDate,
            sex: selected.person.sex,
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
            { key: 'sex', label: 'Sexo' },
            { key: 'birthDate', label: 'Fecha de nacimiento', type: 'date' },
          ]}
          parent={{
            label: 'Coordinador',
            field: 'coordinatorCedula',
            value: selected.coordinatorCedula,
            options: allCoordinators.map((c) => ({ value: c.personCedula, label: `${c.person.firstName} ${c.person.lastName}` })),
            moveHint: '— con todos sus afiliados',
          }}
          extra={
            <ClaimsReport
              scope="leader"
              cedula={selected.personCedula}
              entityName={`${selected.person.firstName} ${selected.person.lastName}`}
            />
          }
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

export default LeadersPanel