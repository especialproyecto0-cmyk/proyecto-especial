import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import PersonLink from './PersonLink.jsx'
import SortControls, { SortHeader } from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useReportSort, { SORT_PARAMS } from '../hooks/useReportSort.js'
import useShowMore from '../hooks/useShowMore.js'
import useUrlTab from '../hooks/useUrlTab.js'
import { describeSort, lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'
import { searchMatcher } from '../utils/search.js'

// Directorio: la lista simple de Coordinadores o de Líderes — cédula, nombre,
// teléfono, grupo y cuánta gente tiene cada uno — ordenable de la A a la Z,
// por cédula o por cantidad. Es el "Listar coordinadores / Listar líderes" de
// Elector, pero con orden y en PDF (antes solo estaba en Exportes, en Excel).

const KIND_SLUGS = { coordinators: 'coordinadores', leaders: 'lideres' }
const PAGE = 50

const COUNT_FIELDS = [
  { id: 'afiliados', label: 'Afiliados', type: 'number', get: (r) => r.total, dir: 'desc' },
  { id: 'encenso', label: 'En censo', type: 'number', get: (r) => r.found, dir: 'desc' },
]
const FIELDS = {
  coordinators: [
    ...personFields(
      (r) => r.person,
      (r) => r.cedula,
    ),
    { id: 'grupo', label: 'Grupo', type: 'text', get: (r) => r.groupName },
    { id: 'lideres', label: 'Líderes', type: 'number', get: (r) => r.leaders, dir: 'desc' },
    ...COUNT_FIELDS,
  ],
  leaders: [
    ...personFields(
      (r) => r.person,
      (r) => r.cedula,
    ),
    { id: 'coordinador', label: 'Coordinador', type: 'text', get: (r) => r.coordName },
    { id: 'grupo', label: 'Grupo', type: 'text', get: (r) => r.groupName },
    ...COUNT_FIELDS,
  ],
}
const levelsFor = (kind) => ({
  orden: { fields: FIELDS[kind], initial: 'apellido' },
  orden2: { fields: FIELDS[kind], initial: '' },
})
const LEVELS = { coordinators: levelsFor('coordinators'), leaders: levelsFor('leaders') }

const KIND_LABELS = { coordinators: 'Coordinadores', leaders: 'Líderes' }

function DirectoryReport() {
  const [kind, setKind] = useUrlTab('tipo', KIND_SLUGS, 'coordinators', SORT_PARAMS)
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [counts, setCounts] = useState([])
  const [groupNames, setGroupNames] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [groupCode, setGroupCode] = useState('')
  const [coordinatorFilter, setCoordinatorFilter] = useState('')
  const [search, setSearch] = useState('')

  const fields = FIELDS[kind]
  const sort = useReportSort(`directory-${kind}`, LEVELS[kind])
  const specs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(specs)

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates/counts-by-leader')])
      .then(([c, l, n]) => {
        setCoordinators(c.data)
        setLeaders(l.data)
        setCounts(n.data)
      })
      .catch(() => setError('No se pudo cargar el directorio'))
      .finally(() => setLoading(false))
  }, [])

  const rows = useMemo(() => {
    const countByLeader = new Map(counts.map((c) => [c.leaderCedula, c]))
    const groupOf = (code) => (code ? (groupNames[code] ?? code) : '')
    let list
    if (kind === 'coordinators') {
      const leadersByCoordinator = new Map()
      for (const l of leaders) {
        if (!leadersByCoordinator.has(l.coordinatorCedula)) leadersByCoordinator.set(l.coordinatorCedula, [])
        leadersByCoordinator.get(l.coordinatorCedula).push(l)
      }
      list = coordinators
        .filter((c) => !groupCode || c.groupCode === groupCode)
        .map((c) => {
          const own = leadersByCoordinator.get(c.personCedula) ?? []
          const sum = (key) => own.reduce((s, l) => s + (countByLeader.get(l.personCedula)?.[key] ?? 0), 0)
          return {
            cedula: c.personCedula,
            person: c.person,
            groupName: c.group?.name ?? groupOf(c.groupCode),
            leaders: own.length,
            total: sum('total'),
            found: sum('found'),
          }
        })
    } else {
      list = leaders
        .filter((l) => !groupCode || l.coordinator?.groupCode === groupCode)
        .filter((l) => !coordinatorFilter || l.coordinatorCedula === coordinatorFilter)
        .map((l) => ({
          cedula: l.personCedula,
          person: l.person,
          coordCedula: l.coordinatorCedula,
          coordName: personName(l.coordinator?.person),
          groupName: groupOf(l.coordinator?.groupCode),
          total: countByLeader.get(l.personCedula)?.total ?? 0,
          found: countByLeader.get(l.personCedula)?.found ?? 0,
        }))
    }
    const match = searchMatcher(search)
    if (match) list = list.filter((r) => match(personName(r.person), r.cedula))
    return sortRows(list, specs, fields, (r) => r.cedula)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specs se arma de sort.values en cada render
  }, [kind, coordinators, leaders, counts, groupNames, groupCode, coordinatorFilter, search, sort.values.orden, sort.values.orden2])

  const { visible, remaining, showMore } = useShowMore(rows, `${kind}|${groupCode}|${coordinatorFilter}|${search}|${specs.join()}`, PAGE)
  const totals = rows.reduce((s, r) => ({ total: s.total + r.total, found: s.found + r.found }), { total: 0, found: 0 })

  const coordinatorOptions = useMemo(
    () =>
      sortRows(
        coordinators.filter((c) => !groupCode || c.groupCode === groupCode),
        ['nombre'],
        FIELDS.coordinators,
        (c) => c.personCedula,
      ),
    [coordinators, groupCode],
  )

  function changeKind(next) {
    setCoordinatorFilter('')
    setKind(next)
  }

  const nameHeader = byLastName ? 'Apellidos y nombres' : 'Nombre'

  function exportRows() {
    const list = rows.map((r, i) => ({
      '#': i + 1,
      Cédula: r.cedula,
      [nameHeader]: personName(r.person, byLastName),
      Teléfono: r.person?.phone || '',
      ...(kind === 'leaders' ? { Coordinador: r.coordName } : {}),
      Grupo: r.groupName,
      ...(kind === 'coordinators' ? { Líderes: r.leaders } : {}),
      Afiliados: r.total,
      'En censo': r.found,
    }))
    if (list.length > 0) {
      list.push({
        '#': '',
        Cédula: '',
        [nameHeader]: `TOTAL: ${list.length} ${KIND_LABELS[kind].toLowerCase()}`,
        Teléfono: '',
        ...(kind === 'leaders' ? { Coordinador: '' } : {}),
        Grupo: '',
        ...(kind === 'coordinators' ? { Líderes: rows.reduce((s, r) => s + r.leaders, 0) } : {}),
        Afiliados: totals.total,
        'En censo': totals.found,
      })
    }
    return list
  }

  function subtitle() {
    const filters = [
      groupCode ? `Grupo: ${groupNames[groupCode] ?? groupCode}` : 'Todos los grupos',
      coordinatorFilter && `Coordinador: ${personName(coordinators.find((c) => c.personCedula === coordinatorFilter)?.person)}`,
      search.trim() && `Búsqueda: "${search.trim()}"`,
    ].filter(Boolean)
    return [
      `${rows.length} ${KIND_LABELS[kind].toLowerCase()} · ${totals.total.toLocaleString('es-CO')} afiliados (${totals.found.toLocaleString('es-CO')} en censo) · ${filters.join(' · ')}`,
      `Ordenado por: ${describeSort(specs, fields)}`,
    ]
  }

  async function handleExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(exportRows(), KIND_LABELS[kind], `directorio_${KIND_SLUGS[kind]}_${todayStamp()}.xlsx`)
  }

  async function handlePdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Directorio de ${KIND_LABELS[kind]}`, exportRows(), `directorio_${KIND_SLUGS[kind]}_${todayStamp()}.pdf`, {
      subtitle: subtitle(),
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>
  if (error) return <div className="p-4 text-center text-red-600">{error}</div>

  const th = 'px-3 py-2 font-medium text-gray-600'
  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="font-medium text-gray-800 mb-1">Directorio de Coordinadores y Líderes</p>
        <p className="text-xs text-gray-500 mb-3">
          La lista con cédula, teléfono, grupo y cuánta gente tiene cada uno. Ordénala como la necesites — de la A a la Z, por cédula o por
          cantidad — y sale igual en el PDF y en el Excel.
        </p>

        <div
          className="flex rounded-lg border border-gray-300 overflow-hidden w-full sm:w-auto sm:inline-flex mb-3"
          role="group"
          aria-label="Qué listar"
        >
          {Object.entries(KIND_LABELS).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              onClick={() => changeKind(id)}
              className={`flex-1 sm:flex-none text-sm px-4 py-2 ${kind === id ? 'bg-purple-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3 mb-3">
          <GroupSelect
            label="Grupo"
            value={groupCode}
            onChange={(code) => {
              setGroupCode(code)
              setCoordinatorFilter('')
            }}
            onGroupsLoaded={(list) => setGroupNames(Object.fromEntries(list.map((g) => [g.code, g.name])))}
            className="!py-1.5 !px-2"
          />
          {kind === 'leaders' && (
            <div className="min-w-0 flex-1 sm:flex-none">
              <label className="block text-xs text-gray-500 mb-1">Coordinador</label>
              <select
                value={coordinatorFilter}
                onChange={(e) => setCoordinatorFilter(e.target.value)}
                className="w-full sm:w-64 border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
              >
                <option value="">Todos los coordinadores</option>
                {coordinatorOptions.map((c) => (
                  <option key={c.personCedula} value={c.personCedula}>
                    {personName(c.person)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex-1 min-w-48">
            <label className="block text-xs text-gray-500 mb-1">Buscar</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nombre o cédula..."
              className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            />
          </div>
        </div>

        <SortControls
          sort={sort}
          rows={[
            { level: 'orden', label: 'Ordenar por', fields },
            { level: 'orden2', label: 'luego por', fields, optional: true },
          ]}
        />
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="flex flex-wrap gap-2 justify-between items-center px-4 py-3 border-b border-gray-100">
          <p className="text-sm text-gray-600">
            {rows.length} {KIND_LABELS[kind].toLowerCase()} ·{' '}
            <span className="font-medium text-gray-800">{totals.total.toLocaleString('es-CO')} afiliados</span>
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleExcel}
              disabled={rows.length === 0}
              className="bg-purple-600 text-white text-xs px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={handlePdf}
              disabled={rows.length === 0}
              className="bg-gray-700 text-white text-xs px-3 py-1.5 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className={th}>#</th>
                <SortHeader fieldId="cedula" fields={fields} sort={sort} className="!px-3 hidden sm:table-cell">
                  Cédula
                </SortHeader>
                <SortHeader fieldId={byLastName ? 'apellido' : 'nombre'} fields={fields} sort={sort} className="!px-3">
                  {nameHeader}
                </SortHeader>
                <th className={`${th} hidden sm:table-cell`}>Teléfono</th>
                {kind === 'leaders' && (
                  <SortHeader fieldId="coordinador" fields={fields} sort={sort} className="!px-3 hidden md:table-cell">
                    Coordinador
                  </SortHeader>
                )}
                <SortHeader fieldId="grupo" fields={fields} sort={sort} className="!px-3 hidden md:table-cell">
                  Grupo
                </SortHeader>
                {kind === 'coordinators' && (
                  <SortHeader fieldId="lideres" fields={fields} sort={sort} className="!px-3 text-right">
                    Líderes
                  </SortHeader>
                )}
                <SortHeader fieldId="afiliados" fields={fields} sort={sort} className="!px-3 text-right">
                  Afiliados
                </SortHeader>
                <SortHeader fieldId="encenso" fields={fields} sort={sort} className="!px-3 text-right hidden sm:table-cell">
                  En censo
                </SortHeader>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={r.cedula} className="border-t border-gray-100">
                  <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                  <td className="px-3 py-2 text-gray-600 hidden sm:table-cell">{r.cedula}</td>
                  <td className="px-3 py-2 text-gray-800">
                    <PersonLink asIs cedula={r.cedula}>{personName(r.person, byLastName)}</PersonLink>
                    {/* En el celular la cédula va debajo del nombre, para que quepan las cifras */}
                    <span className="block sm:hidden text-xs text-gray-400">CC {r.cedula}</span>
                  </td>
                  <td className="px-3 py-2 text-gray-600 hidden sm:table-cell">{r.person?.phone || '—'}</td>
                  {kind === 'leaders' && <td className="px-3 py-2 text-gray-600 hidden md:table-cell">{r.coordName}</td>}
                  <td className="px-3 py-2 text-gray-600 hidden md:table-cell">{r.groupName}</td>
                  {kind === 'coordinators' && <td className="px-3 py-2 text-right text-gray-700">{r.leaders}</td>}
                  <td className="px-3 py-2 text-right font-medium text-gray-800">{r.total}</td>
                  <td className="px-3 py-2 text-right text-gray-600 hidden sm:table-cell">{r.found}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="text-center text-gray-400 py-8">Nadie coincide con ese filtro</p>}
        <div className="px-4 pb-4">
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      </div>
    </div>
  )
}

export default DirectoryReport
