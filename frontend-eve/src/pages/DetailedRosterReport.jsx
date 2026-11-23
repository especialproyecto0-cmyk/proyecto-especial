import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useCoordinatorAffiliates from '../hooks/useCoordinatorAffiliates.js'
import { bigSelectionQuestion, countsByCoordinator } from '../utils/coordinatorScope.js'
import { plural } from '../utils/plural.js'
import ScopeStatus from './ScopeStatus.jsx'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, groupSortFields, orderLine } from '../utils/reportSortFields.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'

const SHOW_STEP = 50

const CROSS_FILTER_LABELS = {
  all: 'Todos',
  found: 'Encontrados en el censo',
  not_found: 'No encontrados en el censo',
  not_crossed: 'Sin cruzar todavía',
}

// Orden de los afiliados dentro de cada líder (y en "Todo junto"), y de los
// líderes (cada uno es una hoja, o una franja en "Todo junto")
const PERSON_SORT_FIELDS = affiliateSortFields({ coordinator: false, photos: false })
const GROUP_SORT_FIELDS = groupSortFields({ withCoordinator: true })
const SORT_LEVELS = {
  grupos: { fields: GROUP_SORT_FIELDS, initial: 'coordinador' },
  orden: { fields: PERSON_SORT_FIELDS, initial: 'censo' },
  orden2: { fields: PERSON_SORT_FIELDS, initial: 'apellido' },
}

function fullName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

// Detallado de Planillas: para imprimir/repartir en campo — un afiliado por
// fila con TODO su dato de censo (departamento, municipio, zona, localidad,
// puesto, mesa), filtrable por Coordinador, Líder, Departamento, Municipio y
// estado en censo, y exportado por defecto con una hoja/página POR LÍDER —
// así al elegir un Coordinador salen automáticamente todos sus líderes
// separados, sin tener que generar un reporte por cada uno a mano.
function DetailedRosterReport() {
  const [allCoordinators, setCoordinators] = useState([])
  const [allLeaders, setLeaders] = useState([])
  const [leaderCounts, setLeaderCounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [groupCode, setGroupCode] = useState('')
  const [groupNames, setGroupNames] = useState({})
  const [selectedCoordinators, setSelectedCoordinators] = useState(new Set())
  const [confirm, confirmDialog] = useConfirm()

  // Solo la gente de los coordinadores marcados (punto 68); sin marcar a nadie, nada
  const scope = useCoordinatorAffiliates(allCoordinators, selectedCoordinators)
  const countByCoordinator = useMemo(() => countsByCoordinator(allLeaders, leaderCounts), [allLeaders, leaderCounts])

  const { coordinators, leaders, affiliates } = useMemo(
    () => scopeByGroup({ coordinators: allCoordinators, leaders: allLeaders, affiliates: scope.affiliates }, groupCode),
    [allCoordinators, allLeaders, scope.affiliates, groupCode],
  )

  const [coordinatorSearch, setCoordinatorSearch] = useState('')
  const [leaderSearch, setLeaderSearch] = useState('')
  const [selectedLeaders, setSelectedLeaders] = useState(new Set())
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const [selectedMunicipality, setSelectedMunicipality] = useState('')
  const [crossFilter, setCrossFilter] = useState('all')
  const [format, setFormat] = useState('byLeader')
  const sort = useReportSort('detailedRoster', SORT_LEVELS)
  const personSpecs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(personSpecs) // afiliados "APELLIDOS, NOMBRES"
  const leaderByLastName = lastNameFirst([sort.values.grupos])

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates/counts-by-leader')])
      .then(([coordsRes, leadersRes, countsRes]) => {
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setLeaderCounts(countsRes.data)
      })
      .catch(() => setLoadError('No se pudo abrir el informe. Revisa tu conexión e inténtalo de nuevo.'))
      .finally(() => setLoading(false))
  }, [])

  const filteredCoordinators = coordinators.filter((c) => {
    if (coordinatorSearch === '') return true
    const name = fullName(c.person).toLowerCase()
    return name.includes(coordinatorSearch.toLowerCase()) || c.personCedula.includes(coordinatorSearch)
  })

  // El Líder solo puede elegirse entre los que pertenecen a los Coordinadores
  // ya elegidos — sin ninguno elegido, ninguno (punto 68: primero el coordinador).
  const leaderOptions = useMemo(() => {
    if (selectedCoordinators.size === 0) return []
    return leaders.filter((l) => selectedCoordinators.has(l.coordinatorCedula))
  }, [leaders, selectedCoordinators])

  const filteredLeaderOptions = leaderOptions.filter((l) => {
    if (leaderSearch === '') return true
    const name = fullName(l.person).toLowerCase()
    return name.includes(leaderSearch.toLowerCase()) || l.personCedula.includes(leaderSearch)
  })

  // En pantalla, de a 50 con «Ver más» (punto 68): con 3.000 líderes eran 17 mil elementos y la
  // pantalla pegada. «Seleccionar todos» sigue marcando a todos los del filtro.
  const shownCoordinators = useShowMore(filteredCoordinators, `${coordinatorSearch}|${filteredCoordinators.length}`, SHOW_STEP)
  const shownLeaders = useShowMore(
    filteredLeaderOptions,
    `${leaderSearch}|${[...selectedCoordinators].join()}|${filteredLeaderOptions.length}`,
    SHOW_STEP,
  )

  // Si la nueva selección de Coordinadores deja a algún Líder ya elegido sin
  // pertenecer a ninguno de ellos, se suelta junto con el cambio — si no,
  // quedaría "seleccionado" pero invisible en la lista, sin forma de darse
  // cuenta. Se hace en el mismo evento que cambia el Coordinador (no en un
  // efecto aparte) para no encadenar un segundo render de más.
  function pruneLeadersOutsideOf(newSelectedCoordinators) {
    if (newSelectedCoordinators.size === 0) return
    setSelectedLeaders((prev) => {
      const visibleCedulas = new Set(
        leaders.filter((l) => newSelectedCoordinators.has(l.coordinatorCedula)).map((l) => l.personCedula),
      )
      const next = new Set([...prev].filter((cedula) => visibleCedulas.has(cedula)))
      return next.size === prev.size ? prev : next
    })
  }

  const departmentOptions = useMemo(() => {
    const set = new Set(affiliates.map((a) => a.votingDepartment).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b, 'es'))
  }, [affiliates])

  const municipalityOptions = useMemo(() => {
    const pool = selectedDepartment ? affiliates.filter((a) => a.votingDepartment === selectedDepartment) : affiliates
    const set = new Set(pool.map((a) => a.votingMunicipality).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b, 'es'))
  }, [affiliates, selectedDepartment])

  // Antes de traer mucho, la ventana de la app (más de 50 mil afiliados, punto 68)
  async function changeCoordinators(next) {
    const question = bigSelectionQuestion(next, selectedCoordinators, { coordinators: allCoordinators, countByCoordinator })
    if (question && !(await confirm(question))) return
    setSelectedCoordinators(next)
    if (next.size === 0) setSelectedLeaders(new Set())
    else pruneLeadersOutsideOf(next)
  }

  function toggleCoordinator(cedula) {
    const next = new Set(selectedCoordinators)
    if (next.has(cedula)) next.delete(cedula)
    else next.add(cedula)
    changeCoordinators(next)
  }

  function toggleAllCoordinators() {
    const next = new Set(selectedCoordinators)
    const allSelected = filteredCoordinators.every((c) => next.has(c.personCedula))
    filteredCoordinators.forEach((c) => {
      if (allSelected) next.delete(c.personCedula)
      else next.add(c.personCedula)
    })
    changeCoordinators(next)
  }

  function toggleLeader(cedula) {
    setSelectedLeaders((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }

  function toggleAllLeaders() {
    setSelectedLeaders((prev) => {
      const next = new Set(prev)
      const allSelected = filteredLeaderOptions.every((l) => next.has(l.personCedula))
      filteredLeaderOptions.forEach((l) => {
        if (allSelected) next.delete(l.personCedula)
        else next.add(l.personCedula)
      })
      return next
    })
  }

  // Un grupo nuevo deja por fuera a los Coordinadores/Líderes elegidos de
  // otro grupo — se sueltan de una vez para que no queden "elegidos" sin verse.
  function handleGroupChange(code) {
    setGroupCode(code)
    setSelectedCoordinators(new Set())
    setSelectedLeaders(new Set())
    setSelectedDepartment('')
    setSelectedMunicipality('')
  }

  function handleDepartmentChange(dept) {
    setSelectedDepartment(dept)
    setSelectedMunicipality('')
  }

  const filteredAffiliates = useMemo(() => {
    if (selectedCoordinators.size === 0) return []
    return affiliates
      .filter((a) => {
        if (!selectedCoordinators.has(a.leader?.coordinatorCedula)) return false
        if (selectedLeaders.size > 0 && !selectedLeaders.has(a.leaderCedula)) return false
        if (selectedDepartment && a.votingDepartment !== selectedDepartment) return false
        if (selectedMunicipality && a.votingMunicipality !== selectedMunicipality) return false
        if (crossFilter !== 'all' && a.crossStatus !== crossFilter) return false
        return true
      })
  }, [affiliates, selectedCoordinators, selectedLeaders, selectedDepartment, selectedMunicipality, crossFilter])

  const leaderCount = new Set(filteredAffiliates.map((a) => a.leaderCedula)).size
  const coordinatorCount = new Set(filteredAffiliates.map((a) => a.leader?.coordinatorCedula).filter(Boolean)).size

  function affiliateRow(a) {
    // Si no se cruzó con el censo, en vez de dejar las columnas de votación
    // vacías se muestra un texto que lo diga — se ve más limpio que celdas
    // en blanco.
    const censusValue = (value) => (a.crossStatus === 'found' ? value || '' : value || 'No encontrado en censo')
    return {
      Cédula: a.personCedula,
      [byLastName ? 'Apellidos y nombres' : 'Nombre']: personName(a.person, byLastName),
      Teléfono: a.person.phone || '',
      Dirección: a.person.address || '',
      Barrio: a.person.neighborhood || '',
      'Ciudad (residencia)': a.person.municipality || '',
      'Departamento (votación)': censusValue(a.votingDepartment),
      'Municipio (votación)': censusValue(a.votingMunicipality),
      Zona: censusValue(a.votingZone),
      Localidad: censusValue(a.votingLocality),
      'Puesto de votación': censusValue(a.votingPlace),
      'Dirección del puesto': censusValue(a.votingAddress),
      Mesa: censusValue(a.votingTable),
    }
  }

  // Fila de TOTAL al final de cada hoja de Excel (el PDF lo trae en el recuadro)
  function totalRow(affs, sample) {
    const found = affs.filter((a) => a.crossStatus === 'found').length
    return {
      ...Object.fromEntries(Object.keys(sample).map((k) => [k, ''])),
      [byLastName ? 'Apellidos y nombres' : 'Nombre']: `TOTAL: ${affs.length} afiliados`,
      Teléfono: `${found} en censo · ${affs.length - found} sin censo`,
    }
  }

  // ---- Todo junto: una sola tabla, en el mismo orden que por líder ----
  function buildCombinedRows() {
    const rows = buildCombinedBody()
    return rows.length > 0 ? [...rows, totalRow(filteredAffiliates, rows[0])] : rows
  }

  function buildCombinedBody() {
    let n = 0
    return leaderGroups().flatMap((g) =>
      g.affiliates.map((a) => ({
        '#': ++n,
        'CC Coordinador': g.coordCedula,
        'Nombre Coordinador': g.coordName,
        'CC Líder': g.leaderCedula === 'sin-lider' ? '' : g.leaderCedula,
        'Nombre Líder': g.leaderName,
        ...affiliateRow(a),
      })),
    )
  }

  // Afiliados agrupados por Líder: los líderes y la gente de cada uno, en el orden elegido
  function leaderGroups() {
    const leaderMap = new Map() // cedula -> { leaderName, coordName, coordCedula, affiliates: [] }
    filteredAffiliates.forEach((a) => {
      const leaderCedula = a.leaderCedula || 'sin-lider'
      if (!leaderMap.has(leaderCedula)) {
        leaderMap.set(leaderCedula, {
          leaderCedula,
          cedula: leaderCedula,
          person: a.leader?.person,
          leaderName: personName(a.leader?.person, leaderByLastName) || 'Sin líder',
          coordName: fullName(a.leader?.coordinator?.person) || 'Sin coordinador',
          coordCedula: a.leader?.coordinatorCedula || '',
          affiliates: [],
        })
      }
      leaderMap.get(leaderCedula).affiliates.push(a)
    })
    const groups = Array.from(leaderMap.values()).map((g) => ({
      ...g,
      count: g.affiliates.length,
      affiliates: sortRows(g.affiliates, personSpecs, PERSON_SORT_FIELDS, (a) => a.personCedula),
    }))
    return sortRows(groups, [sort.values.grupos], GROUP_SORT_FIELDS, (g) => g.leaderCedula)
  }

  // "Líderes por …  ·  Afiliados por …" — va en el encabezado del PDF
  function sortDescription() {
    return orderLine([
      { who: 'líderes', specs: [sort.values.grupos], fields: GROUP_SORT_FIELDS },
      { who: 'afiliados', specs: personSpecs, fields: PERSON_SORT_FIELDS },
    ])
  }

  // ---- Por Líder: cada líder en su propia hoja/página ----
  function buildGroups() {
    return leaderGroups().map((g) => {
      const rows = g.affiliates.map((a, index) => ({ '#': index + 1, ...affiliateRow(a) }))
      return {
        sheetName: `${g.leaderName} ${g.leaderCedula.slice(-4)}`,
        rows: rows.length > 0 ? [...rows, totalRow(g.affiliates, rows[0])] : rows,
      }
    })
  }

  // Para el PDF (ver utils/rosterPdf.js): sin la ciudad de residencia, y el
  // dato de censo aparte para que "No encontrado" salga una sola vez por fila.
  function printablePerson(a) {
    return {
      cedula: a.personCedula,
      name: personName(a.person, byLastName),
      phone: a.person.phone || '',
      address: a.person.address || '',
      neighborhood: a.person.neighborhood || '',
      census:
        a.crossStatus === 'found'
          ? {
              department: a.votingDepartment,
              municipality: a.votingMunicipality,
              zone: a.votingZone,
              locality: a.votingLocality,
              place: a.votingPlace,
              placeAddress: a.votingAddress,
              table: a.votingTable,
            }
          : null,
      censusNote: a.crossStatus === 'not_crossed' ? 'Todavía sin cruzar con el censo' : 'No encontrado en el censo',
    }
  }

  // Los filtros elegidos, en palabras, para que la hoja impresa diga qué es
  function filterDescription() {
    const parts = []
    if (groupCode) parts.push(`Grupo ${groupNames[groupCode] ?? groupCode}`)
    if (selectedDepartment) parts.push(`Departamento ${selectedDepartment}`)
    if (selectedMunicipality) parts.push(`Municipio ${selectedMunicipality}`)
    if (crossFilter !== 'all') parts.push(CROSS_FILTER_LABELS[crossFilter])
    return parts.join(' · ')
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Detallado', `detallado_planillas_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(buildGroups(), `detallado_planillas_${todayStamp()}.xlsx`)
    }
  }

  async function handleDownloadPdf() {
    const { exportRosterPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportRosterPdf({
      groups: leaderGroups().map((g) => ({ ...g, people: g.affiliates.map(printablePerson) })),
      combined: format === 'combined',
      filterLine: filterDescription(),
      sortLine: sortDescription(),
      nameHead: byLastName ? 'Apellidos y nombres' : 'Nombre',
      filename: `detallado_planillas_${todayStamp()}.pdf`,
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>
  if (loadError) return <div className="p-4 text-center text-red-600">{loadError}</div>

  const ready = selectedCoordinators.size > 0 && !scope.loading && !scope.error

  return (
    <div className="bg-white rounded-lg shadow p-4">
      {confirmDialog}
      <p className="font-medium text-gray-800 mb-1">Detallado de Planillas</p>
      <p className="text-xs text-gray-500 mb-3">
        Un afiliado por fila con todo su dato de censo (puesto, mesa, localidad...). Filtra por Coordinador, Líder,
        Departamento, Municipio y estado en censo — por defecto sale una hoja/página POR LÍDER, así al elegir un
        Coordinador salen automáticamente todos los suyos separados.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <div className="flex justify-between items-center mb-1">
            <label className="text-xs text-gray-500">Coordinador</label>
            {filteredCoordinators.length > 0 && (
              <button onClick={toggleAllCoordinators} className="text-xs text-purple-600 hover:underline">
                {filteredCoordinators.every((c) => selectedCoordinators.has(c.personCedula))
                  ? 'Deseleccionar todos'
                  : 'Seleccionar todos'}
                {shownCoordinators.remaining > 0 && ` (${filteredCoordinators.length.toLocaleString('es-CO')})`}
              </button>
            )}
          </div>
          <input
            type="text"
            placeholder="Buscar coordinador..."
            value={coordinatorSearch}
            onChange={(e) => setCoordinatorSearch(e.target.value)}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <div className="max-h-40 overflow-y-auto space-y-1 border border-gray-100 rounded p-2">
            {shownCoordinators.visible.map((c) => (
              <label key={c.personCedula} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer hover:bg-gray-50 rounded px-1">
                <input
                  type="checkbox"
                  checked={selectedCoordinators.has(c.personCedula)}
                  onChange={() => toggleCoordinator(c.personCedula)}
                  className="accent-purple-600"
                />
                <span className="text-gray-700">{fullName(c.person)}</span>
                <span className="text-gray-400 text-xs">
                  CC {c.personCedula} · {plural(countByCoordinator.get(c.personCedula) ?? 0, 'afiliado', 'afiliados')}
                </span>
                <FichaLink cedula={c.personCedula} />
              </label>
            ))}
            {filteredCoordinators.length === 0 && <p className="text-xs text-gray-400">Nadie coincide</p>}
            <ShowMoreButton remaining={shownCoordinators.remaining} onClick={shownCoordinators.showMore} />
          </div>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1">
            <label className="text-xs text-gray-500">
              Líder {selectedCoordinators.size > 0 && <span className="text-gray-400">(de los coordinadores elegidos)</span>}
            </label>
            {filteredLeaderOptions.length > 0 && (
              <button onClick={toggleAllLeaders} className="text-xs text-purple-600 hover:underline">
                {filteredLeaderOptions.every((l) => selectedLeaders.has(l.personCedula))
                  ? 'Deseleccionar todos'
                  : 'Seleccionar todos'}
                {shownLeaders.remaining > 0 && ` (${filteredLeaderOptions.length.toLocaleString('es-CO')})`}
              </button>
            )}
          </div>
          <input
            type="text"
            placeholder="Buscar líder..."
            value={leaderSearch}
            onChange={(e) => setLeaderSearch(e.target.value)}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <div className="max-h-40 overflow-y-auto space-y-1 border border-gray-100 rounded p-2">
            {shownLeaders.visible.map((l) => (
              <label key={l.personCedula} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer hover:bg-gray-50 rounded px-1">
                <input
                  type="checkbox"
                  checked={selectedLeaders.has(l.personCedula)}
                  onChange={() => toggleLeader(l.personCedula)}
                  className="accent-purple-600"
                />
                <span className="text-gray-700">{fullName(l.person)}</span>
                <span className="text-gray-400 text-xs">CC {l.personCedula}</span>
                <FichaLink cedula={l.personCedula} />
              </label>
            ))}
            {selectedCoordinators.size === 0 && <p className="text-xs text-gray-500">Marca primero un coordinador.</p>}
            {selectedCoordinators.size > 0 && filteredLeaderOptions.length === 0 && <p className="text-xs text-gray-400">Nadie coincide</p>}
            <ShowMoreButton remaining={shownLeaders.remaining} onClick={shownLeaders.showMore} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <GroupSelect
          label="Grupo"
          value={groupCode}
          onChange={handleGroupChange}
          onGroupsLoaded={(list) => setGroupNames(Object.fromEntries(list.map((g) => [g.code, g.name])))}
          className="!py-1.5 !px-2"
        />
        <div>
          <label className="block text-xs text-gray-500 mb-1">Departamento (votación)</label>
          <select
            value={selectedDepartment}
            onChange={(e) => handleDepartmentChange(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {departmentOptions.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">Municipio (votación)</label>
          <select
            value={selectedMunicipality}
            onChange={(e) => setSelectedMunicipality(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {municipalityOptions.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">Estado en censo</label>
          <select
            value={crossFilter}
            onChange={(e) => setCrossFilter(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            {Object.entries(CROSS_FILTER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        {(groupCode || selectedCoordinators.size > 0 || selectedLeaders.size > 0 || selectedDepartment || selectedMunicipality || crossFilter !== 'all') && (
          <button
            onClick={() => {
              setGroupCode('')
              setSelectedCoordinators(new Set())
              setSelectedLeaders(new Set())
              setSelectedDepartment('')
              setSelectedMunicipality('')
              setCrossFilter('all')
            }}
            className="text-xs text-purple-600 hover:text-purple-800 mb-1.5"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <SortControls
        className="mb-4"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Líderes por', fields: GROUP_SORT_FIELDS },
          { level: 'orden', label: 'Afiliados por', fields: PERSON_SORT_FIELDS },
          { level: 'orden2', label: 'luego por', fields: PERSON_SORT_FIELDS, optional: true },
        ]}
      />

      {ready ? (
        <p className="text-sm text-gray-600 mb-3">
          <span className="font-medium text-gray-800">{filteredAffiliates.length.toLocaleString('es-CO')}</span> afiliados en{' '}
          <span className="font-medium text-gray-800">{leaderCount}</span> líder{leaderCount !== 1 ? 'es' : ''} de{' '}
          <span className="font-medium text-gray-800">{coordinatorCount}</span> coordinador{coordinatorCount !== 1 ? 'es' : ''}
        </p>
      ) : (
        <ScopeStatus
          className="mb-3"
          count={selectedCoordinators.size}
          loading={scope.loading}
          error={scope.error}
          onRetry={scope.retry}
          total={scope.affiliates.length}
        />
      )}

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="rosterFormat" checked={format === 'byLeader'} onChange={() => setFormat('byLeader')} className="accent-purple-600" />
          <span className="text-gray-700">Por líder (hoja/página aparte)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="rosterFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto (una sola tabla)</span>
        </label>
      </div>

      <div className="flex gap-2">
        <button
          onClick={handleDownloadExcel}
          disabled={!ready || filteredAffiliates.length === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Ver Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={!ready || filteredAffiliates.length === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Ver PDF
        </button>
      </div>
    </div>
  )
}

export default DetailedRosterReport
