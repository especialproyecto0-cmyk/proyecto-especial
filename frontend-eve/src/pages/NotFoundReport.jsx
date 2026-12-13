import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getScopedAffiliates, scopedLoadError } from '../utils/reportData.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup, groupLabel } from '../utils/groupScope.js'
import PersonLink from './PersonLink.jsx'
import SortControls, { SortHeader } from './SortControls.jsx'
import { ShowMoreButton } from './ListControls.jsx'
import useShowMore from '../hooks/useShowMore.js'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personName, sortRows } from '../utils/reportSort.js'
import { affiliateSortFields, orderLine } from '../utils/reportSortFields.js'
import { plural } from '../utils/plural.js'
import {
  coordinatorOptions,
  leaderOptions,
  optionLabel,
  keepIfListed,
  filterByPeople,
  leaderKey,
  notFoundRows,
  notFoundGroups,
} from '../utils/notFoundReport.js'
import { searchMatcher } from '../utils/search.js'

// Todos están "no encontrados", así que no hay orden por estado en censo
const FIELDS = affiliateSortFields({ photos: false }).filter((f) => f.id !== 'censo')
const LEVELS = { orden: { fields: FIELDS, initial: 'lider' }, orden2: { fields: FIELDS, initial: 'apellido' } }

function NotFoundReport() {
  const [allAffiliates, setAffiliates] = useState([])
  const [allLeaders, setAllLeaders] = useState([])
  const [leaderCounts, setLeaderCounts] = useState([])
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [groupCode, setGroupCode] = useState('')
  const [groups, setGroups] = useState([])
  const [pickedCoordinator, setCoordinator] = useState('')
  const [pickedLeader, setLeader] = useState('')
  const [format, setFormat] = useState('combined') // 'combined' | 'separate'
  const [subtotals, setSubtotals] = useState(true)
  const sort = useReportSort('notFound', LEVELS)
  const specs = [sort.values.orden, sort.values.orden2]
  const byLastName = lastNameFirst(specs)
  const nameHeader = byLastName ? 'Afiliado (apellidos, nombres)' : 'Nombre Afiliado'

  const affiliates = useMemo(() => scopeByGroup({ affiliates: allAffiliates }, groupCode).affiliates, [allAffiliates, groupCode])

  // Solo llegan los no encontrados (punto 68); los que faltan por cruzar se cuentan con lo de cada líder
  useEffect(() => {
    // Al salir de la pantalla se cancela: el servidor no arma lo que ya nadie va a ver (hallazgo n.º 65)
    const leaving = new AbortController()
    const signal = leaving.signal
    Promise.all([
      getScopedAffiliates(api, { status: 'not_found', set: 'noencontrados', signal }),
      api.get('/leaders', { signal }),
      api.get('/affiliates/counts-by-leader', { signal }),
    ])
      .then(([found, leadersRes, countsRes]) => {
        setAffiliates(found)
        setAllLeaders(leadersRes.data)
        setLeaderCounts(countsRes.data)
      })
      .catch((err) => {
        if (!signal.aborted) setLoadError(scopedLoadError(err, 'No se pudo abrir el informe. Revisa tu conexión e inténtalo de nuevo.'))
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => leaving.abort()
  }, [])

  // not_found: se cruzó pero la cédula no está en el censo.
  // not_crossed: todavía no se ha corrido el cruce para este afiliado (solo se cuentan, del grupo elegido).
  const notFound = useMemo(() => affiliates.filter((a) => a.crossStatus === 'not_found'), [affiliates])
  const notCrossed = useMemo(() => {
    const inGroup = groupCode ? new Set(scopeByGroup({ leaders: allLeaders }, groupCode).leaders.map((l) => l.personCedula)) : null
    return leaderCounts.reduce((total, c) => total + (!inGroup || inGroup.has(c.leaderCedula) ? (c.notCrossed ?? 0) : 0), 0)
  }, [allLeaders, leaderCounts, groupCode])

  // Coordinador y Líder: solo los que tienen no encontrados en el grupo elegido.
  // Los líderes salen cuando ya hay un coordinador (con miles de líderes la lista no serviría).
  const coordinators = useMemo(() => coordinatorOptions(notFound), [notFound])
  const coordinator = keepIfListed(pickedCoordinator, coordinators)
  const ofCoordinator = useMemo(() => (coordinator ? filterByPeople(notFound, coordinator, '') : notFound), [notFound, coordinator])
  const leaders = useMemo(() => (coordinator ? leaderOptions(ofCoordinator) : []), [coordinator, ofCoordinator])
  const leader = keepIfListed(pickedLeader, leaders)

  // Se ordena solo cuando cambia un filtro o el orden (punto 71): antes, con cada vez que la pantalla se volvía a
  // pintar; con 58 mil no encontrados, el celular quedaba quieto varios segundos
  const filtered = useMemo(() => {
    const match = searchMatcher(search)
    return sortRows(
      filterByPeople(ofCoordinator, '', leader).filter((a) => !match || match(a.person.firstName, a.person.lastName, a.personCedula)),
      specs,
      FIELDS,
      (a) => a.personCedula,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- specs se arma de sort.values en cada render
  }, [ofCoordinator, leader, search, sort.values.orden, sort.values.orden2])

  // En pantalla de a 100 (con miles de filas el navegador se congelaba); el PDF y el Excel traen todas
  const { visible, remaining, showMore } = useShowMore(filtered, `${groupCode}|${coordinator}|${leader}|${search}|${specs.join()}`, 100)
  const leaderCount = useMemo(() => new Set(filtered.map(leaderKey)).size, [filtered])

  const rowOptions = { nameHeader, byLastName, subtotals }
  const separate = format === 'separate'
  const fileName = (date, ext) => `no_encontrados_censo${separate ? '_por_coordinador' : ''}_${date}.${ext}`

  async function handleDownloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const name = fileName(todayStamp(), 'xlsx')
    if (separate) exportGroupedToExcel(notFoundGroups(filtered, rowOptions), name)
    else exportToExcel(notFoundRows(filtered, rowOptions), 'No encontrados', name)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    const name = fileName(todayStamp(), 'pdf')
    const title = `No Encontrados en el Censo — ${groupLabel(groups, groupCode)}`
    const options = {
      subtitle: [
        coordinator && !separate && `Coordinador: ${coordinators.find((o) => o.key === coordinator)?.name}`,
        leader && `Líder: ${leaders.find((o) => o.key === leader)?.name}`,
        search.trim() && `Búsqueda: "${search.trim()}"`,
        notCrossed > 0 && `Además, ${plural(notCrossed, 'afiliado', 'afiliados')} aún sin cruzar con el censo (no salen aquí)`,
        orderLine([{ specs, fields: FIELDS }]),
        subtotals && 'Los de cada líder van juntos, con su subtotal',
      ].filter(Boolean),
    }
    if (separate) exportGroupedToPdf(title, notFoundGroups(filtered, rowOptions), name, options)
    else exportToPdf(title, notFoundRows(filtered, rowOptions), name, options)
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>
  if (loadError) return <div className="p-4 text-center text-red-600">{loadError}</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Afiliados que no aparecen en el censo</p>
      <p className="text-xs text-gray-500 mb-3">
        Su cédula no fue encontrada al cruzar — puede ser un error de digitación, o la persona no está habilitada
        para votar en este censo. {notFound.length} sin encontrar
        {notCrossed > 0 && ` · ${notCrossed.toLocaleString('es-CO')} aún no se han cruzado (corre "Cruzar Censo" de nuevo)`}.
      </p>

      <div className="flex flex-wrap gap-2 mb-3">
        <GroupSelect value={groupCode} onChange={setGroupCode} onGroupsLoaded={setGroups} />
        <select
          aria-label="Coordinador"
          value={coordinator}
          onChange={(e) => {
            setCoordinator(e.target.value)
            setLeader('')
          }}
          disabled={coordinators.length === 0}
          className="w-full sm:w-auto sm:max-w-xs border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:bg-gray-50 disabled:text-gray-400"
        >
          <option value="">Todos los coordinadores</option>
          {coordinators.map((o) => (
            <option key={o.key} value={o.key}>
              {optionLabel(o)}
            </option>
          ))}
        </select>
        <select
          aria-label="Líder"
          value={leader}
          onChange={(e) => setLeader(e.target.value)}
          disabled={!coordinator}
          className="w-full sm:w-auto sm:max-w-xs border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:bg-gray-50 disabled:text-gray-400"
        >
          <option value="">{coordinator ? `Todos sus líderes (${leaders.length.toLocaleString('es-CO')})` : 'Líder: escoge primero un coordinador'}</option>
          {leaders.map((o) => (
            <option key={o.key} value={o.key}>
              {optionLabel(o)}
            </option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      </div>

      <SortControls
        className="mb-3"
        sort={sort}
        rows={[
          { level: 'orden', label: 'Ordenar por', fields: FIELDS },
          { level: 'orden2', label: 'luego por', fields: FIELDS, optional: true },
        ]}
      />

      <div className="flex flex-wrap gap-x-4 gap-y-2 mb-3 text-sm">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="notFoundFormat" checked={!separate} onChange={() => setFormat('combined')} className="accent-purple-600" />
          <span className="text-gray-700">Todo junto</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="radio" name="notFoundFormat" checked={separate} onChange={() => setFormat('separate')} className="accent-purple-600" />
          <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={subtotals} onChange={(e) => setSubtotals(e.target.checked)} className="accent-purple-600" />
          <span className="text-gray-700">Subtotal por líder</span>
        </label>
      </div>

      <div className="flex gap-2 mb-4">
        <button
          onClick={handleDownloadExcel}
          disabled={filtered.length === 0}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          Ver Excel
        </button>
        <button
          onClick={handleDownloadPdf}
          disabled={filtered.length === 0}
          className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          Ver PDF
        </button>
      </div>

      {filtered.length > 0 && (
        <p className="text-sm text-gray-600 mb-2">
          {plural(filtered.length, 'no encontrado', 'no encontrados')} · de {plural(leaderCount, 'líder', 'líderes')}
        </p>
      )}

      <div className="max-h-96 overflow-y-auto border border-gray-100 rounded">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 sticky top-0">
            <tr>
              <SortHeader fieldId={byLastName ? 'apellido' : 'nombre'} fields={FIELDS} sort={sort} className="!px-3 text-left">
                {byLastName ? 'Apellidos y nombres' : 'Nombre'}
              </SortHeader>
              <SortHeader fieldId="cedula" fields={FIELDS} sort={sort} className="!px-3 text-left">
                Cédula
              </SortHeader>
              <SortHeader fieldId="lider" fields={FIELDS} sort={sort} className="!px-3 text-left">
                Líder
              </SortHeader>
              <th className="text-left px-3 py-2 font-medium text-gray-600">Coordinador</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.personCedula} className="border-t border-gray-100">
                <td className="px-3 py-2 text-gray-800">
                  <PersonLink asIs cedula={a.personCedula}>{personName(a.person, byLastName)}</PersonLink>
                </td>
                <td className="px-3 py-2 text-gray-600">{a.personCedula}</td>
                <td className="px-3 py-2 text-gray-600">
                  {a.leader?.person ? (
                    <PersonLink asIs cedula={a.leaderCedula}>
                      {a.leader.person.firstName} {a.leader.person.lastName}
                    </PersonLink>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2 text-gray-600">
                  {a.leader?.coordinator?.person ? (
                    <PersonLink asIs cedula={a.leader.coordinatorCedula}>
                      {a.leader.coordinator.person.firstName} {a.leader.coordinator.person.lastName}
                    </PersonLink>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ShowMoreButton remaining={remaining} onClick={showMore} />

      {filtered.length === 0 && (
        <p className="text-center text-gray-400 py-8">
          {notFound.length > 0
            ? 'Nadie coincide con la búsqueda'
            : notCrossed > 0
              ? 'Ninguno de los ya cruzados quedó sin encontrar — falta cruzar a los demás'
              : 'Todos los afiliados están en el censo'}
        </p>
      )}
    </div>
  )
}

export default NotFoundReport