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

// Igual que en Afiliados: con muchos líderes, pintarlos todos de una cuelga
// el navegador un rato — se muestran de a PAGE_SIZE con un botón "Ver más".
const PAGE_SIZE = pageSizeForScreen(200)

// initialCoordinatorFilter: opcional — si viene de "ver líderes" de un coordinador puntual,
// arranca ya filtrado por él
function LeadersPanel({ initialCoordinatorFilter, onViewAffiliates, readOnly = false }) {
  const [leaders, setLeaders] = useState([])
  // Afiliados por líder, contados en el servidor (antes se bajaban los 40 mil
  // afiliados solo para contarlos aquí).
  const [affiliateCounts, setAffiliateCounts] = useState([])
  const [coordinatorsByCedula, setCoordinatorsByCedula] = useState({})
  const [allCoordinators, setAllCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const phone = useIsPhone()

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
    // Si se edita o borra a alguien desde su ficha, la tabla se pone al día sola.
    window.addEventListener(DATA_CHANGED_EVENT, loadData)
    return () => window.removeEventListener(DATA_CHANGED_EVENT, loadData)
  }, [])

  async function loadData() {
    setLoading(true)
    try {
      const [leadersRes, countsRes, coordsRes] = await Promise.all([
        api.get('/leaders'),
        api.get('/affiliates/counts-by-leader'),
        api.get('/coordinators'),
      ])
      setLeaders(leadersRes.data)
      setAffiliateCounts(countsRes.data)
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

  const affiliateCountByLeader = useMemo(() => Object.fromEntries(affiliateCounts.map((c) => [c.leaderCedula, c.total])), [affiliateCounts])

  const uniqueCoordinators = useMemo(() => {
    const set = new Map()
    leaders.forEach((l) => {
      const name = coordinatorsByCedula[l.coordinatorCedula]
      if (name) set.set(l.coordinatorCedula, name)
    })
    return Array.from(set.entries())
  }, [leaders, coordinatorsByCedula])

  const filteredLeaders = leaders.filter((l) => {
    const matchesSearch = matchesWords(search, l.person.firstName, l.person.lastName, l.personCedula)
    const matchesCoordinator = coordinatorFilter === 'todos' || l.coordinatorCedula === coordinatorFilter
    return matchesSearch && matchesCoordinator
  })

  const sortedLeaders = [...filteredLeaders].sort((a, b) => {
    let valueA, valueB
    if (sortField === 'name') {
      valueA = `${a.person.firstName} ${a.person.lastName}`.toLowerCase()
      valueB = `${b.person.firstName} ${b.person.lastName}`.toLowerCase()
    } else if (sortField === 'cedula') {
      // Como número: «1, 2, 10» y no «1, 10, 2»
      valueA = cedulaSortKey(a.personCedula)
      valueB = cedulaSortKey(b.personCedula)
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

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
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
              {titleCaseName(name)}
            </option>
          ))}
        </select>
      </div>

      <p className="text-sm text-gray-500 mb-2">
        Mostrando {Math.min(visibleCount, sortedLeaders.length).toLocaleString('es-CO')} de {sortedLeaders.length.toLocaleString('es-CO')} filtrados ({leaders.length.toLocaleString('es-CO')} en total)
      </p>

      <MobileSortBar
        fields={[
          { field: 'name', label: 'Nombre' },
          { field: 'cedula', label: 'Cédula' },
          { field: 'coordinator', label: 'Coordinador' },
          { field: 'affiliates', label: 'Afiliados' },
        ]}
        sortField={sortField}
        sortDirection={sortDirection}
        onSort={handleSort}
      />
      {phone && (
        <div className="space-y-2">
          {sortedLeaders.slice(0, visibleCount).map((l) => (
            <MobileRowCard
              key={l.personCedula}
              title={
                <PersonLink cedula={l.personCedula}>
                  {titleCaseName(`${l.person?.firstName ?? ''} ${l.person?.lastName ?? ''}`)}
                </PersonLink>
              }
              action={!readOnly && <EditButton onClick={() => setSelected(l)} />}
            >
              <p>
                CC {l.personCedula}
                {l.person.phone && ` · Tel ${l.person.phone}`}
              </p>
              <p>
                Coordinador:{' '}
                {coordinatorsByCedula[l.coordinatorCedula] ? (
                  <PersonLink cedula={l.coordinatorCedula}>{coordinatorsByCedula[l.coordinatorCedula]}</PersonLink>
                ) : (
                  '—'
                )}
              </p>
              <button
                onClick={() => onViewAffiliates(l.personCedula, `${l.person.firstName} ${l.person.lastName}`)}
                className="bg-blue-100 text-blue-700 px-3 py-1.5 rounded text-sm font-medium hover:bg-blue-200"
              >
                {affiliateCountByLeader[l.personCedula] || 0} afiliados — ver →
              </button>
            </MobileRowCard>
          ))}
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
                <SortableHeader
                  label="Coordinador"
                  field="coordinator"
                  sortField={sortField}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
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
              {sortedLeaders.slice(0, visibleCount).map((l) => (
                <tr key={l.personCedula} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-800">
                    <PersonLink cedula={l.personCedula}>
                      {titleCaseName(`${l.person?.firstName ?? ''} ${l.person?.lastName ?? ''}`)}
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
      )}

      {sortedLeaders.length === 0 && <p className="text-center text-gray-400 py-8">No se encontraron líderes con ese filtro</p>}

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
          title={ENTITY_EDIT.leader.title}
          cedula={selected.personCedula}
          endpoint={ENTITY_EDIT.leader.endpoint}
          initial={initialValues('leader', selected.person)}
          fields={ENTITY_EDIT.leader.fields}
          parent={parentProps('leader', selected.coordinatorCedula, allCoordinators)}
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
