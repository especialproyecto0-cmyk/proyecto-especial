import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import PersonLink from './PersonLink.jsx'
import SortControls, { SortHeader } from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { describeSort, lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'

// Mismas 3 opciones que ya usa el resto de Informes (ej. GeneralSummaryReport) —
// equivalen a los filtros que trae Elector en sus propios reportes de censo.
const CROSS_FILTER_LABELS = {
  all: 'Todos los afiliados',
  found: 'Coincide en el censo',
  not_found: 'No coincide en el censo',
}

// Cómo sale el modo en el PDF/Excel, para que la hoja impresa diga qué se contó
const MODE_TITLES = {
  all: 'Todos los afiliados',
  found: 'Personal que coincide en el censo',
  not_found: 'Personal no encontrado en el censo',
}
const MODE_FILE = { all: 'todos', found: 'en_censo', not_found: 'no_encontrados' }

// Orden: cualquiera de estas, y un segundo criterio opcional (ej. Grupo, luego Total)
const SORT_FIELDS = [
  ...personFields((r) => r.person, (r) => r.cedula),
  { id: 'grupo', label: 'Grupo', type: 'text', get: (r) => r.groupName },
  { id: 'total', label: 'Total', type: 'number', get: (r) => r.total, dir: 'desc' },
]
const SORT_LEVELS = {
  orden: { fields: SORT_FIELDS, initial: 'total-desc' },
  orden2: { fields: SORT_FIELDS, initial: '' },
}

// Lista simple: un Coordinador por fila con su total — para comparar cifra a
// cifra contra el "Consolidado por Coordinadores" de Elector, coordinador por
// coordinador, en vez de tener que sumar a mano el reporte detallado por Líder.
function CoordinatorTotalsReport() {
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedGroup, setSelectedGroup] = useState('')
  const [crossFilter, setCrossFilter] = useState('all')
  const sort = useReportSort('coordinatorTotals', SORT_LEVELS)
  const sortSpecs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(sortSpecs)

  useEffect(() => {
    Promise.all([api.get('/groups'), api.get('/coordinators'), api.get('/leaders'), getReportAffiliates(api, { set: 'resumen' })])
      .then(([groupsRes, coordsRes, leadersRes, affiliatesRes]) => {
        setGroups(groupsRes.data)
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
      })
      .finally(() => setLoading(false))
  }, [])

  const nameByGroupCode = useMemo(() => Object.fromEntries(groups.map((g) => [g.code, g.name])), [groups])

  // Cuántos tiene cada líder, en una sola pasada (punto 68): recorrer a todos los afiliados por cada coordinador
  // eran 80 millones de vueltas con la base grande, y el celular quedaba pegado 17 s.
  const countByLeader = useMemo(() => {
    const counts = new Map()
    for (const a of affiliates) {
      if (crossFilter === 'all' || a.crossStatus === crossFilter) counts.set(a.leaderCedula, (counts.get(a.leaderCedula) ?? 0) + 1)
    }
    return counts
  }, [affiliates, crossFilter])
  const leadersByCoordinator = useMemo(() => {
    const byCoordinator = new Map()
    for (const l of leaders) {
      const set = byCoordinator.get(l.coordinatorCedula)
      if (set) set.add(l.personCedula)
      else byCoordinator.set(l.coordinatorCedula, new Set([l.personCedula]))
    }
    return byCoordinator
  }, [leaders])

  const rows = useMemo(() => {
    let filteredCoords = coordinators
    if (selectedGroup) filteredCoords = filteredCoords.filter((c) => c.groupCode === selectedGroup)

    const unsorted = filteredCoords
      .map((coord) => {
        let total = 0
        for (const leaderCedula of leadersByCoordinator.get(coord.personCedula) ?? []) total += countByLeader.get(leaderCedula) ?? 0

        return {
          cedula: coord.personCedula,
          person: coord.person,
          groupName: nameByGroupCode[coord.groupCode] ?? coord.groupCode ?? '',
          total,
        }
      })
    return sortRows(unsorted, sortSpecs, SORT_FIELDS, (r) => r.cedula)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sortSpecs se arma de sort.values en cada render
  }, [coordinators, leadersByCoordinator, countByLeader, selectedGroup, nameByGroupCode, sort.values.orden, sort.values.orden2])

  const grandTotal = rows.reduce((sum, r) => sum + r.total, 0)

  function buildExportRows() {
    const exportRows = rows.map((r, i) => ({
      Item: i + 1,
      Cédula: r.cedula,
      [byLastName ? 'Coordinador (apellidos, nombres)' : 'Nombre del Coordinador']: personName(r.person, byLastName),
      Grupo: r.groupName,
      Total: r.total,
    }))
    if (exportRows.length > 0) {
      exportRows.push({ Item: '', Cédula: '', [byLastName ? 'Coordinador (apellidos, nombres)' : 'Nombre del Coordinador']: 'TOTAL GENERAL', Grupo: '', Total: grandTotal })
    }
    return exportRows
  }

  const groupLabel = selectedGroup ? `Grupo: ${nameByGroupCode[selectedGroup] ?? selectedGroup}` : 'Grupo: todos los grupos'

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(buildExportRows(), 'Coordinadores', `totales_por_coordinador_${MODE_FILE[crossFilter]}_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Totales por Coordinador — ${MODE_TITLES[crossFilter]}`, buildExportRows(), `totales_por_coordinador_${MODE_FILE[crossFilter]}_${todayStamp()}.pdf`, {
      subtitle: `${groupLabel} · Ordenado por: ${describeSort(sortSpecs, SORT_FIELDS)}`,
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="font-medium text-gray-800 mb-1">Totales por Coordinador</p>
        <p className="text-xs text-gray-500 mb-3">
          Un Coordinador por fila con su total de afiliados — filtra primero, igual que en Elector, y después exporta.
        </p>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Grupo</label>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="">Todos</option>
              {groups.map((g) => (
                <option key={g.code} value={g.code}>{g.name}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-4 text-sm mb-1.5">
            {Object.entries(CROSS_FILTER_LABELS).map(([value, label]) => (
              <label key={value} className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="crossFilter"
                  checked={crossFilter === value}
                  onChange={() => setCrossFilter(value)}
                  className="accent-purple-600"
                />
                <span className="text-gray-700">{label}</span>
              </label>
            ))}
          </div>
        </div>

        <SortControls
          className="mt-3"
          sort={sort}
          rows={[
            { level: 'orden', label: 'Ordenar por', fields: SORT_FIELDS },
            { level: 'orden2', label: 'luego por', fields: SORT_FIELDS, optional: true },
          ]}
        />
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="flex justify-between items-center px-4 py-3 border-b border-gray-100">
          <p className="text-sm text-gray-600">
            {rows.length} coordinador{rows.length !== 1 ? 'es' : ''} · <span className="font-medium text-gray-800">{grandTotal.toLocaleString('es-CO')} afiliados en total</span>
          </p>
          <div className="flex gap-2">
            <button onClick={handleDownloadExcel} disabled={rows.length === 0} className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50">
              Ver Excel
            </button>
            <button onClick={handleDownloadPdf} disabled={rows.length === 0} className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800 disabled:opacity-50">
              Ver PDF
            </button>
          </div>
        </div>

        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left px-4 py-2 font-medium text-gray-600">#</th>
              <SortHeader fieldId="cedula" fields={SORT_FIELDS} sort={sort} className="text-left">
                Cédula
              </SortHeader>
              <SortHeader fieldId={byLastName ? 'apellido' : 'nombre'} fields={SORT_FIELDS} sort={sort} className="text-left">
                {byLastName ? 'Coordinador (apellidos, nombres)' : 'Nombre del Coordinador'}
              </SortHeader>
              <SortHeader fieldId="grupo" fields={SORT_FIELDS} sort={sort} className="text-left">
                Grupo
              </SortHeader>
              <SortHeader fieldId="total" fields={SORT_FIELDS} sort={sort} className="text-right">
                Total
              </SortHeader>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.cedula} className="border-t border-gray-100">
                <td className="px-4 py-2 text-gray-500">{i + 1}</td>
                <td className="px-4 py-2 text-gray-600">{r.cedula}</td>
                <td className="px-4 py-2 text-gray-800">
                  <PersonLink asIs cedula={r.cedula}>{personName(r.person, byLastName)}</PersonLink>
                </td>
                <td className="px-4 py-2 text-gray-600">{r.groupName}</td>
                <td className="px-4 py-2 text-right font-medium text-gray-800">{r.total.toLocaleString('es-CO')}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {rows.length === 0 && <p className="text-center text-gray-400 py-8">No hay coordinadores para ese filtro</p>}
      </div>
    </div>
  )
}

export default CoordinatorTotalsReport
