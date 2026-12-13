import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import EntityDetailModal from './EntityDetailModal.jsx'
import ClaimsReport from './ClaimsReport.jsx'
import { SortableHeader, StatCard, EditButton, MobileSortBar, MobileRowCard } from './tableShared.jsx'
import { pageSizeForScreen } from '../utils/screen.js'
import useIsPhone from '../hooks/useIsPhone.js'
import PersonLink from './PersonLink.jsx'
import { ENTITY_EDIT, initialValues, parentProps, DATA_CHANGED_EVENT } from '../utils/entityEdit.js'
import { cedulaSortKey } from '../utils/cedulaOrder.js'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Mismo criterio que Afiliados/Líderes: se muestran de a PAGE_SIZE.
const PAGE_SIZE = pageSizeForScreen(200)

function CoordinatorsPanel({ onViewLeaders, readOnly = false }) {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  // Afiliados por líder, contados en el servidor (antes se bajaban los 40 mil
  // afiliados solo para sumarlos por coordinador aquí).
  const [affiliateCounts, setAffiliateCounts] = useState([])
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const phone = useIsPhone()

  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('todos')
  const [sortField, setSortField] = useState('name')
  const [sortDirection, setSortDirection] = useState('asc')

  useEffect(() => {
    loadData()
    // Si se edita o borra a alguien desde su ficha, la tabla se pone al día sola.
    window.addEventListener(DATA_CHANGED_EVENT, loadData)
    return () => window.removeEventListener(DATA_CHANGED_EVENT, loadData)
  }, [])

  async function loadData() {
    setLoading(true)
    try {
      // 4 peticiones en paralelo, una sola vez, en vez de ir pidiendo líder por líder
      const [coordsRes, leadersRes, countsRes, groupsRes] = await Promise.all([
        api.get('/coordinators'),
        api.get('/leaders'),
        api.get('/affiliates/counts-by-leader'),
        api.get('/groups'),
      ])
      setCoordinators(coordsRes.data)
      setLeaders(leadersRes.data)
      setAffiliateCounts(countsRes.data)
      setGroups(groupsRes.data)
    } catch (err) {
      console.error('Error cargando datos', err)
    } finally {
      setLoading(false)
    }
  }

  // Mapa: cédula de líder -> cédula de coordinador (para poder sumar afiliados por coordinador)
  const coordinatorByLeaderCedula = useMemo(() => {
    const map = {}
    leaders.forEach((l) => {
      map[l.personCedula] = l.coordinatorCedula
    })
    return map
  }, [leaders])

  // Conteos por coordinador, calculados una sola vez a partir de las listas completas
  const countsByCoordinator = useMemo(() => {
    const counts = {}
    coordinators.forEach((c) => {
      counts[c.personCedula] = { leaders: 0, affiliates: 0 }
    })
    leaders.forEach((l) => {
      if (counts[l.coordinatorCedula]) counts[l.coordinatorCedula].leaders++
    })
    affiliateCounts.forEach((c) => {
      const coordCedula = coordinatorByLeaderCedula[c.leaderCedula]
      if (coordCedula && counts[coordCedula]) counts[coordCedula].affiliates += c.total
    })
    return counts
  }, [coordinators, leaders, affiliateCounts, coordinatorByLeaderCedula])

  // Lista de grupos únicos, para el filtro
  const uniqueGroups = useMemo(() => {
    const groups = new Map()
    coordinators.forEach((c) => {
      if (c.groupCode) groups.set(c.groupCode, c.group?.name || c.groupCode)
    })
    return Array.from(groups.entries())
  }, [coordinators])

  // Aplicamos búsqueda + filtro de grupo
  const filteredCoordinators = coordinators.filter((c) => {
    const matchesSearch = matchesWords(search, c.person.firstName, c.person.lastName, c.personCedula)
    const matchesGroup = groupFilter === 'todos' || c.groupCode === groupFilter
    return matchesSearch && matchesGroup
  })

  // Y luego el orden, según la columna que el usuario haya elegido
  const sortedCoordinators = [...filteredCoordinators].sort((a, b) => {
    let valueA, valueB

    if (sortField === 'name') {
      valueA = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
      valueB = `${b.person.firstName} ${b.person.lastName}`.toLowerCase()
    } else if (sortField === 'cedula') {
      // Como número: «1, 2, 10» y no «1, 10, 2»
      valueA = cedulaSortKey(a.personCedula)
      valueB = cedulaSortKey(b.personCedula)
    } else if (sortField === 'group') {
      valueA = (a.group?.name || a.groupCode || '').toLowerCase()
      valueB = (b.group?.name || b.groupCode || '').toLowerCase()
    } else if (sortField === 'leaders') {
      valueA = countsByCoordinator[a.personCedula]?.leaders || 0
      valueB = countsByCoordinator[b.personCedula]?.leaders || 0
    } else if (sortField === 'affiliates') {
      valueA = countsByCoordinator[a.personCedula]?.affiliates || 0
      valueB = countsByCoordinator[b.personCedula]?.affiliates || 0
    }

    if (valueA < valueB) return sortDirection === 'asc' ? -1 : 1
    if (valueA > valueB) return sortDirection === 'asc' ? 1 : -1
    return 0
  })

  function handleSort(field) {
    if (sortField === field) {
      // Si ya estaba ordenando por esta columna, invierte la dirección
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
  function updateGroupFilter(value) {
    setGroupFilter(value)
    setVisibleCount(PAGE_SIZE)
  }

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando coordinadores...</div>
  }

  // Totales según lo que está FILTRADO ahora mismo (búsqueda + grupo), no el total global del sistema
  const filteredTotalLeaders = filteredCoordinators.reduce((sum, c) => sum + (countsByCoordinator[c.personCedula]?.leaders || 0), 0)
  const filteredTotalAffiliates = filteredCoordinators.reduce((sum, c) => sum + (countsByCoordinator[c.personCedula]?.affiliates || 0), 0)

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Coordinadores</h2>

      {/* Tarjetas resumen — reflejan el filtro activo (búsqueda + grupo), no el total del sistema */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <StatCard label="Coordinadores" value={filteredCoordinators.length} />
        <StatCard label="Líderes" value={filteredTotalLeaders} />
        <StatCard label="Afiliados" value={filteredTotalAffiliates} />
      </div>

      {/* Buscador y filtro */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => updateSearch(e.target.value)}
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={groupFilter}
          onChange={(e) => updateGroupFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los grupos</option>
          {uniqueGroups.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <p className="text-sm text-gray-500 mb-2">
        Mostrando {Math.min(visibleCount, sortedCoordinators.length).toLocaleString('es-CO')} de {sortedCoordinators.length.toLocaleString('es-CO')} filtrados ({coordinators.length.toLocaleString('es-CO')} en
        total)
      </p>

      <MobileSortBar
        fields={[
          { field: 'name', label: 'Nombre' },
          { field: 'cedula', label: 'Cédula' },
          { field: 'group', label: 'Grupo' },
          { field: 'leaders', label: 'Líderes' },
          { field: 'affiliates', label: 'Afiliados' },
        ]}
        sortField={sortField}
        sortDirection={sortDirection}
        onSort={handleSort}
      />
      {phone && (
        <div className="space-y-2">
          {sortedCoordinators.slice(0, visibleCount).map((c) => {
            const counts = countsByCoordinator[c.personCedula] || {
              leaders: 0,
              affiliates: 0,
            }
            return (
              <MobileRowCard
                key={c.personCedula}
                title={
                  <PersonLink cedula={c.personCedula}>
                    {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
                  </PersonLink>
                }
                action={!readOnly && <EditButton onClick={() => setSelected(c)} />}
              >
                <p>
                  CC {c.personCedula}
                  {c.person.phone && ` · Tel ${c.person.phone}`}
                </p>
                <p>Grupo: {c.group?.name || c.groupCode || '—'}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    onClick={() => onViewLeaders(c.personCedula)}
                    className="bg-purple-100 text-purple-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-purple-200"
                  >
                    {counts.leaders} líderes — ver →
                  </button>
                  <span className="bg-blue-100 text-blue-700 px-3 py-1.5 rounded text-sm font-medium">{counts.affiliates} afiliados</span>
                </div>
              </MobileRowCard>
            )
          })}
        </div>
      )}

      {!phone && (
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <SortableHeader label="Nombre" field="name" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <SortableHeader label="Cédula" field="cedula" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <th className="text-left px-4 py-3 font-medium text-gray-600">Teléfono</th>
                <SortableHeader label="Grupo" field="group" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <SortableHeader label="Líderes" field="leaders" sortField={sortField} sortDirection={sortDirection} onSort={handleSort} />
                <SortableHeader
                  label="Afiliados"
                  field="affiliates"
                  sortField={sortField}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                {!readOnly && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody>
              {sortedCoordinators.slice(0, visibleCount).map((c) => {
                const counts = countsByCoordinator[c.personCedula] || {
                  leaders: 0,
                  affiliates: 0,
                }
                return (
                  <tr key={c.personCedula} className="border-t border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-800">
                      <PersonLink cedula={c.personCedula}>
                        {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
                      </PersonLink>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{c.personCedula}</td>
                    <td className="px-4 py-3 text-gray-600">{c.person.phone || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{c.group?.name || c.groupCode || '—'}</td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => onViewLeaders(c.personCedula)}
                        className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded text-xs font-medium hover:bg-purple-200"
                      >
                        {counts.leaders} ver →
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-xs font-medium">{counts.affiliates}</span>
                    </td>
                    {!readOnly && (
                      <td className="px-4 py-3 text-right">
                        <EditButton onClick={() => setSelected(c)} />
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {sortedCoordinators.length === 0 && <p className="text-center text-gray-400 py-8">No se encontraron coordinadores con ese filtro</p>}

      {visibleCount < sortedCoordinators.length && (
        <button
          onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
          className="mt-3 w-full text-sm text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg py-2"
        >
          Ver más ({sortedCoordinators.length - visibleCount} restantes)
        </button>
      )}

      {selected && !readOnly && (
        <EntityDetailModal
          title={ENTITY_EDIT.coordinator.title}
          cedula={selected.personCedula}
          endpoint={ENTITY_EDIT.coordinator.endpoint}
          initial={initialValues('coordinator', selected.person)}
          fields={ENTITY_EDIT.coordinator.fields}
          parent={parentProps('coordinator', selected.groupCode, groups)}
          extra={
            <ClaimsReport
              scope="coordinator"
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

// Encabezado de tabla clicable, con flecha indicando la columna y dirección activa
export default CoordinatorsPanel
