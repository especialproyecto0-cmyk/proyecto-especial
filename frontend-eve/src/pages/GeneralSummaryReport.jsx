import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import PersonLink from './PersonLink.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'
import { groupSortFields, orderLine } from '../utils/reportSortFields.js'
import { affiliatesByLeader, affiliatesOf } from '../utils/byLeader.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'

// En pantalla, de a 50 coordinadores con «Ver más» (punto 68): todos de una eran 23 mil elementos y la
// pantalla pegada. El Excel y el PDF siguen con todos.
const SHOW_STEP = 50

// Etiquetas del filtro, usadas tanto en pantalla como en el título/nombre del archivo exportado —
// así al abrir el Excel o PDF después, queda claro qué se exportó sin tener que adivinar.
const CROSS_FILTER_LABELS = {
  all: 'Todo el personal ingresado',
  found: 'Coincide en el censo',
  not_found: 'No coincide en el censo',
}

// Orden: los coordinadores, y los líderes dentro de cada uno. "Cantidad" es
// lo que se está contando (todos, los que coinciden o los que no).
const COORD_FIELDS = groupSortFields({ countLabel: 'Cantidad' })
const LEADER_FIELDS = [
  ...personFields(
    (lr) => lr.leader.person,
    (lr) => lr.leader.personCedula,
  ),
  { id: 'cantidad', label: 'Cantidad', type: 'number', get: (lr) => lr.count, dir: 'desc' },
  { id: 'encenso', label: 'En censo', type: 'number', get: (lr) => lr.found, dir: 'desc' },
  { id: 'noencenso', label: 'No en censo', type: 'number', get: (lr) => lr.notFound, dir: 'desc' },
]
const SORT_LEVELS = {
  grupos: { fields: COORD_FIELDS, initial: 'nombre' },
  orden: { fields: LEADER_FIELDS, initial: 'nombre' },
  orden2: { fields: LEADER_FIELDS, initial: '' },
}

// Resumen General: para cada Coordinador, sus Líderes con cantidad de Afiliados,
// cuántos coincidieron en el censo y cuántos no. Si no eliges filtros, sale TODO
// (equivale al "Resumen General" de Elector); si eliges un Coordinador puntual,
// sale solo el suyo (equivale al "Resumen General por Coordinador").
function GeneralSummaryReport() {
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedGroup, setSelectedGroup] = useState('')
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [selectedLeader, setSelectedLeader] = useState('')

  // Igual que los radio buttons de Elector: qué contar en el reporte
  const [crossFilter, setCrossFilter] = useState('all') // 'all' | 'found' | 'not_found'

  // Cómo exportar: todo en una tabla, o una hoja/página aparte por Coordinador (con salto de página)
  const [format, setFormat] = useState('combined') // 'combined' | 'separate'
  const sort = useReportSort('summary', SORT_LEVELS)
  const leaderSpecs = [sort.values.orden, sort.values.orden2]
  const coordByLastName = lastNameFirst([sort.values.grupos])
  const leaderByLastName = lastNameFirst(leaderSpecs)

  useEffect(() => {
    Promise.all([
      api.get('/groups'),
      api.get('/coordinators'),
      api.get('/leaders'),
      getReportAffiliates(api, { set: 'resumen' }),
    ])
      .then(([groupsRes, coordsRes, leadersRes, affiliatesRes]) => {
        setGroups(groupsRes.data)
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
      })
      .finally(() => setLoading(false))
  }, [])

  function handleGroupChange(code) {
    setSelectedGroup(code)
    setSelectedCoordinator('')
    setSelectedLeader('')
  }

  function handleCoordinatorChange(cedula) {
    setSelectedCoordinator(cedula)
    setSelectedLeader('')
  }

  // Coordinadores disponibles en el desplegable, ya filtrados por Grupo si se eligió uno
  const coordinatorOptions = useMemo(() => {
    if (!selectedGroup) return coordinators
    return coordinators.filter((c) => c.groupCode === selectedGroup)
  }, [coordinators, selectedGroup])

  // Líderes disponibles: los del Coordinador elegido. Sin Coordinador, ninguno (punto 68: con 3.000 líderes la
  // lista eran 3.000 opciones en pantalla y no servía para buscar)
  const leaderOptions = useMemo(() => {
    if (selectedCoordinator) return leaders.filter((l) => l.coordinatorCedula === selectedCoordinator)
    return []
  }, [leaders, selectedCoordinator])

  // "Cantidad" que se muestra según el radio elegido, cuando el filtro no es "Todos"
  function pick(total, found, notFound) {
    if (crossFilter === 'found') return found
    if (crossFilter === 'not_found') return notFound
    return total
  }

  // Los afiliados de cada líder, una sola vez (ver utils/byLeader.js)
  const byLeader = useMemo(() => affiliatesByLeader(affiliates), [affiliates])

  // Arma la estructura Coordinador -> [ { leader, total, found, notFound } ], ya aplicando los 3 filtros
  const report = useMemo(() => {
    let filteredCoordinators = coordinators
    if (selectedGroup) filteredCoordinators = filteredCoordinators.filter((c) => c.groupCode === selectedGroup)
    if (selectedCoordinator) filteredCoordinators = filteredCoordinators.filter((c) => c.personCedula === selectedCoordinator)

    const coordCedulas = new Set(filteredCoordinators.map((c) => c.personCedula))
    let filteredLeaders = leaders.filter((l) => coordCedulas.has(l.coordinatorCedula))
    if (selectedLeader) filteredLeaders = filteredLeaders.filter((l) => l.personCedula === selectedLeader)

    const groups = filteredCoordinators
      .map((coord) => {
        const coordLeaders = filteredLeaders.filter((l) => l.coordinatorCedula === coord.personCedula)

        const leaderRows = coordLeaders.map((leader) => {
          const leaderAffiliates = affiliatesOf(byLeader, leader.personCedula)
          const total = leaderAffiliates.length
          const found = leaderAffiliates.filter((a) => a.crossStatus === 'found').length
          const notFound = total - found
          return { leader, total, found, notFound, count: pick(total, found, notFound) }
        })

        const coordTotal = leaderRows.reduce((sum, r) => sum + r.total, 0)
        const coordFound = leaderRows.reduce((sum, r) => sum + r.found, 0)
        const coordNotFound = leaderRows.reduce((sum, r) => sum + r.notFound, 0)

        return {
          coordinator: coord,
          cedula: coord.personCedula,
          person: coord.person,
          count: pick(coordTotal, coordFound, coordNotFound),
          leaderRows: sortRows(leaderRows, leaderSpecs, LEADER_FIELDS, (lr) => lr.leader.personCedula),
          coordTotal,
          coordFound,
          coordNotFound,
        }
      })
      .filter((group) => group.leaderRows.length > 0) // si el filtro de Líder dejó a un coordinador sin nadie, no lo mostramos
    return sortRows(groups, [sort.values.grupos], COORD_FIELDS, (g) => g.cedula)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pick y leaderSpecs dependen de crossFilter y sort.values
  }, [coordinators, leaders, byLeader, selectedGroup, selectedCoordinator, selectedLeader, crossFilter, sort.values.grupos, sort.values.orden, sort.values.orden2])

  // En pantalla, de a pocos (el Excel y el PDF usan report, con todos)
  const shown = useShowMore(
    report,
    `${selectedGroup}|${selectedCoordinator}|${selectedLeader}|${crossFilter}|${sort.values.grupos}|${sort.values.orden}|${sort.values.orden2}`,
    SHOW_STEP,
  )

  const grandTotal = report.reduce((sum, g) => sum + g.coordTotal, 0)
  const grandFound = report.reduce((sum, g) => sum + g.coordFound, 0)
  const grandNotFound = report.reduce((sum, g) => sum + g.coordNotFound, 0)


  // ---- Exportación COMBINADA: todo en una sola tabla ----
  function buildCombinedRows() {
    const rows = []
    let counter = 0

    report.forEach((group) => {
      const coordName = personName(group.coordinator.person, coordByLastName)

      group.leaderRows.forEach((lr) => {
        counter++
        const leaderName = personName(lr.leader.person, leaderByLastName)
        if (crossFilter === 'all') {
          rows.push({
            '#': counter,
            Coordinador: coordName,
            Líder: leaderName,
            Afiliados: lr.total,
            'En Censo': lr.found,
            'No en Censo': lr.notFound,
          })
        } else {
          rows.push({
            '#': counter,
            Coordinador: coordName,
            Líder: leaderName,
            Cantidad: pick(lr.total, lr.found, lr.notFound),
          })
        }
      })

      // Fila de TOTAL por coordinador — solo si tiene más de un líder, para no ser redundante.
      // Los totales no llevan número: el # cuenta líderes.
      if (group.leaderRows.length > 1) {
        if (crossFilter === 'all') {
          rows.push({
            '#': '',
            Coordinador: coordName,
            Líder: 'TOTAL',
            Afiliados: group.coordTotal,
            'En Censo': group.coordFound,
            'No en Censo': group.coordNotFound,
          })
        } else {
          rows.push({
            '#': '',
            Coordinador: coordName,
            Líder: 'TOTAL',
            Cantidad: pick(group.coordTotal, group.coordFound, group.coordNotFound),
          })
        }
      }
    })

    // Fila de TOTAL GENERAL — solo si hay más de un coordinador en la vista
    if (report.length > 1) {
      if (crossFilter === 'all') {
        rows.push({
          '#': '',
          Coordinador: 'TOTAL GENERAL',
          Líder: '',
          Afiliados: grandTotal,
          'En Censo': grandFound,
          'No en Censo': grandNotFound,
        })
      } else {
        rows.push({
          '#': '',
          Coordinador: 'TOTAL GENERAL',
          Líder: '',
          Cantidad: pick(grandTotal, grandFound, grandNotFound),
        })
      }
    }

    return rows
  }

  // ---- Exportación SEPARADA: una hoja de Excel / página de PDF por Coordinador ----
  function buildGroups() {
    return report.map((group) => {
      const coordName = personName(group.coordinator.person, coordByLastName)

      const rows = group.leaderRows.map((lr, index) => {
        const leaderName = personName(lr.leader.person, leaderByLastName)
        if (crossFilter === 'all') {
          return {
            '#': index + 1,
            Líder: leaderName,
            Afiliados: lr.total,
            'En Censo': lr.found,
            'No en Censo': lr.notFound,
          }
        }
        return {
          '#': index + 1,
          Líder: leaderName,
          Cantidad: pick(lr.total, lr.found, lr.notFound),
        }
      })

      // Fila de TOTAL — aquí sí siempre, aunque haya un solo líder, porque es el cierre de esa hoja/página
      if (crossFilter === 'all') {
        rows.push({
          '#': '',
          Líder: 'TOTAL',
          Afiliados: group.coordTotal,
          'En Censo': group.coordFound,
          'No en Censo': group.coordNotFound,
        })
      } else {
        rows.push({
          '#': '',
          Líder: 'TOTAL',
          Cantidad: pick(group.coordTotal, group.coordFound, group.coordNotFound),
        })
      }

      return {
        sheetName: `${coordName} ${group.coordinator.personCedula.slice(-4)}`,
        sectionTitle: `Coordinador: ${coordName} (CC ${group.coordinator.personCedula}) — ${CROSS_FILTER_LABELS[crossFilter]}`,
        rows,
      }
    })
  }

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const filename = `resumen_general_${crossFilter}_${todayStamp()}.xlsx`
    if (format === 'combined') {
      exportToExcel(buildCombinedRows(), 'Resumen General', filename)
    } else {
      exportGroupedToExcel(buildGroups(), filename)
    }
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const filename = `resumen_general_${crossFilter}_${todayStamp()}.pdf`
    const title = `Resumen General — ${CROSS_FILTER_LABELS[crossFilter]}`
    const options = {
      subtitle: orderLine([
        { who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS },
        { who: 'líderes', specs: leaderSpecs, fields: LEADER_FIELDS },
      ]),
    }
    if (format === 'combined') {
      exportToPdf(title, buildCombinedRows(), filename, options)
    } else {
      exportGroupedToPdf(title, buildGroups(), filename, options)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Resumen General</p>
      <p className="text-xs text-gray-500 mb-3">
        Sin filtros, sale todo el mundo agrupado por Coordinador. Elige Grupo, Coordinador o Líder para acotar.
      </p>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <div>
          <label className="text-xs text-gray-500 block mb-1">Grupo</label>
          <select
            value={selectedGroup}
            onChange={(e) => handleGroupChange(e.target.value)}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {groups.map((g) => (
              <option key={g.code} value={g.code}>
                {g.name || g.code}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs text-gray-500 block mb-1">Coordinador</label>
          <select
            value={selectedCoordinator}
            onChange={(e) => handleCoordinatorChange(e.target.value)}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {coordinatorOptions.map((c) => (
              <option key={c.personCedula} value={c.personCedula}>
                {c.person.firstName} {c.person.lastName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs text-gray-500 block mb-1">Líder</label>
          <select
            value={selectedLeader}
            onChange={(e) => setSelectedLeader(e.target.value)}
            disabled={!selectedCoordinator}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:bg-gray-50 disabled:text-gray-500"
          >
            <option value="">{selectedCoordinator ? 'Todos' : 'Escoge primero un coordinador'}</option>
            {leaderOptions.map((l) => (
              <option key={l.personCedula} value={l.personCedula}>
                {l.person.firstName} {l.person.lastName}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex gap-4 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="crossFilter" checked={crossFilter === 'all'} onChange={() => setCrossFilter('all')} className="accent-purple-600" />
          <span className="text-gray-700">Todo el personal ingresado</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="crossFilter" checked={crossFilter === 'found'} onChange={() => setCrossFilter('found')} className="accent-purple-600" />
          <span className="text-gray-700">Solo el que coincide en el censo</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="crossFilter" checked={crossFilter === 'not_found'} onChange={() => setCrossFilter('not_found')} className="accent-purple-600" />
          <span className="text-gray-700">Solo el que NO coincide en el censo</span>
        </label>
      </div>

      <div className="flex gap-4 mb-4 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="reportFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto (una sola tabla)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="reportFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
        </label>
      </div>

      <SortControls
        className="mb-4"
        sort={sort}
        rows={[
          { level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS },
          { level: 'orden', label: 'Líderes por', fields: LEADER_FIELDS },
          { level: 'orden2', label: 'luego por', fields: LEADER_FIELDS, optional: true },
        ]}
      />

      <div className="flex gap-2 mb-4">
        <button
          onClick={handleDownloadExcel}
          disabled={report.length === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Ver Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={report.length === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Ver PDF
        </button>
      </div>

      {/* Vista en pantalla: Coordinador como encabezado, Líderes como filas debajo */}
      <div className="space-y-4 max-h-[32rem] overflow-y-auto">
        {shown.visible.map((group) => (
          <div key={group.coordinator.personCedula} className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="bg-gray-50 px-3 py-2 flex justify-between items-center">
              <PersonLink asIs cedula={group.coordinator.personCedula} className="text-sm font-medium">
                {personName(group.coordinator.person, coordByLastName)}
              </PersonLink>
              <p className="text-xs text-gray-500">
                {pick(group.coordTotal, group.coordFound, group.coordNotFound)}{' '}
                {crossFilter === 'all' ? 'afiliados' : crossFilter === 'found' ? 'en censo' : 'sin censo'}
              </p>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {group.leaderRows.map((lr) => (
                  <tr key={lr.leader.personCedula} className="border-t border-gray-100">
                    <td className="px-3 py-1.5 text-gray-700">
                      <PersonLink asIs cedula={lr.leader.personCedula}>{personName(lr.leader.person, leaderByLastName)}</PersonLink>
                    </td>
                    <td className="px-3 py-1.5 text-right text-gray-500 text-xs">
                      {crossFilter === 'all' ? (
                        <>
                          {lr.total} afiliados · <span className="text-green-600">{lr.found} en censo</span> ·{' '}
                          <span className="text-red-500">{lr.notFound} sin censo</span>
                        </>
                      ) : (
                        <>{pick(lr.total, lr.found, lr.notFound)}</>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <ShowMoreButton remaining={shown.remaining} onClick={shown.showMore} />
      </div>

      {report.length === 0 && (
        <p className="text-center text-gray-400 py-8">Nadie coincide con ese filtro</p>
      )}

      {report.length > 0 && (
        <div className="mt-4 pt-3 border-t border-gray-200 flex justify-between text-sm font-medium text-gray-800">
          <span>TOTAL GENERAL</span>
          <span>
            {crossFilter === 'all' ? (
              <>
                {grandTotal} afiliados · <span className="text-green-600">{grandFound} en censo</span> ·{' '}
                <span className="text-red-500">{grandNotFound} sin censo</span>
              </>
            ) : (
              <>{pick(grandTotal, grandFound, grandNotFound)}</>
            )}
          </span>
        </div>
      )}
    </div>
  )
}

export default GeneralSummaryReport