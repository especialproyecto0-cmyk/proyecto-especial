import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import StatTile from './charts/StatTile.jsx'
import BarChartHorizontal from './charts/BarChartHorizontal.jsx'
import StackedStatusBar from './charts/StackedStatusBar.jsx'
import TimeSeriesChart from './charts/TimeSeriesChart.jsx'
import { CATEGORICAL, STATUS, pct, topNWithOther } from './charts/theme.js'
import { countByPerson, topPeopleWithOther } from '../utils/chartData.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import PersonLink from './PersonLink.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { titleCaseName } from '../utils/homeSummary.js'

const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// Mismo nombre de Localidad -> mismo color, sin importar en qué tarjeta aparezca.
function colorForLocality(name) {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return CATEGORICAL[hash % CATEGORICAL.length]
}

// Desplegable por Localidad: el título se ve de una, y solo se abre la lista de
// Coordinadores de esa zona al hacer click — para que no se vuelva ilegible con
// muchos Coordinadores.
function LocalityGroup({ locality, coordinators, color, expanded, onToggle }) {
  return (
    <div className="bg-white rounded-lg shadow overflow-hidden">
      <button type="button" onClick={onToggle} className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
          <span className="font-medium text-gray-800 truncate">{locality}</span>
          <span className="text-xs text-gray-400 flex-shrink-0">
            {coordinators.length} {coordinators.length === 1 ? 'coordinador' : 'coordinadores'}
          </span>
        </div>
        <svg
          className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {expanded && (
        <div className="border-t border-gray-100 divide-y divide-gray-50">
          {coordinators.map((c) => {
            const percent = pct(c.count, c.total)
            return (
              <div key={c.cedula} className="px-4 py-2.5">
                <div className="flex items-center justify-between text-sm mb-1 gap-2">
                  <PersonLink cedula={c.cedula} className="truncate">
                    {titleCaseName(c.name)}
                  </PersonLink>
                  <span className="text-gray-500 text-xs flex-shrink-0">
                    {c.count.toLocaleString('es-CO')} de {c.total.toLocaleString('es-CO')} ({percent}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: color }} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Junta registeredAt por semana (lunes a lunes) si el rango cabe en ~6 meses,
// o por mes si es más largo — con miles de afiliados subidos en tandas, una
// serie diaria de 2 años se vuelve ilegible.
function buildTimeSeries(affiliates) {
  // new Date(null) da 1970-01-01 en vez de NaN — hay que descartar el valor vacío
  // ANTES de construir el Date, si no un registeredAt faltante se cuela como dato real.
  const dates = affiliates.map((a) => a.registeredAt).filter(Boolean).map((v) => new Date(v)).filter((d) => !isNaN(d))
  if (dates.length === 0) return []

  // Con un ciclo: Math.min(...dates) con 287 mil fechas se queda sin pila y la pantalla no abría (punto 58)
  let minMs = Infinity
  let maxMs = -Infinity
  for (const d of dates) {
    const ms = d.getTime()
    if (ms < minMs) minMs = ms
    if (ms > maxMs) maxMs = ms
  }
  const min = new Date(minMs)
  const max = new Date(maxMs)
  const spanDays = (max - min) / 86_400_000
  const monthly = spanDays > 180

  function keyOf(d) {
    if (monthly) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const monday = new Date(d)
    const offsetFromMonday = (monday.getDay() + 6) % 7
    monday.setDate(monday.getDate() - offsetFromMonday)
    return monday.toISOString().slice(0, 10)
  }

  const buckets = new Map()
  for (const d of dates) buckets.set(keyOf(d), (buckets.get(keyOf(d)) || 0) + 1)

  return [...buckets.keys()].sort().map((key) => {
    if (monthly) {
      const [year, month] = key.split('-')
      return { label: `${MONTH_NAMES[Number(month) - 1]} ${year}`, value: buckets.get(key) }
    }
    const d = new Date(key)
    return { label: `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`, value: buckets.get(key) }
  })
}

function fullName(person) {
  if (!person) return null
  return `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim() || null
}

function GraphsPanel() {
  const hasPhotos = useCampaignHas('photos') // una campaña Edil no tiene fotos
  const personDetail = usePersonDetail()
  const openPersonFromChart = personDetail ? (d) => personDetail.openPerson(d.id) : undefined
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedGroup, setSelectedGroup] = useState('')
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [selectedDepartment, setSelectedDepartment] = useState('')
  const [selectedMunicipality, setSelectedMunicipality] = useState('')

  // 'all': todo lo que subieron los líderes, haya cruzado o no. 'census': solo
  // los que sí aparecen en el censo — para ver la distribución real de votantes
  // confirmados, sin que un cargue con errores de digitación infle el número.
  const [scope, setScope] = useState('all')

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

  function handleGroupChange(code) {
    setSelectedGroup(code)
    setSelectedCoordinator('')
  }

  function handleDepartmentChange(dept) {
    setSelectedDepartment(dept)
    setSelectedMunicipality('') // el municipio ya elegido puede no existir en el nuevo departamento
  }

  const coordinatorOptions = useMemo(() => {
    if (!selectedGroup) return coordinators
    return coordinators.filter((c) => c.groupCode === selectedGroup)
  }, [coordinators, selectedGroup])

  // Departamento/Municipio de votación solo existen sobre afiliados ya cruzados
  // contra el censo (los llena CensusService) — se arman a partir de TODOS los
  // afiliados, no del filtro de Grupo/Coordinador, para que la lista de opciones
  // no cambie de tamaño según qué más esté filtrado.
  const departmentOptions = useMemo(() => {
    const set = new Set(affiliates.map((a) => a.votingDepartment).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b, 'es'))
  }, [affiliates])

  const municipalityOptions = useMemo(() => {
    const pool = selectedDepartment ? affiliates.filter((a) => a.votingDepartment === selectedDepartment) : affiliates
    const set = new Set(pool.map((a) => a.votingMunicipality).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b, 'es'))
  }, [affiliates, selectedDepartment])

  // Mismo patrón de cascada que el resto de Informes: Grupo -> Coordinador, y por
  // separado Departamento -> Municipio — el conjunto de líderes (y por lo tanto de
  // afiliados) que le corresponde a cada combinación de filtros, todos a la vez.
  const filteredAffiliates = useMemo(() => {
    let result = affiliates

    if (selectedGroup || selectedCoordinator) {
      let visibleCoordinators = coordinators
      if (selectedGroup) visibleCoordinators = visibleCoordinators.filter((c) => c.groupCode === selectedGroup)
      if (selectedCoordinator) visibleCoordinators = visibleCoordinators.filter((c) => c.personCedula === selectedCoordinator)

      const coordCedulas = new Set(visibleCoordinators.map((c) => c.personCedula))
      const leaderCedulas = new Set(leaders.filter((l) => coordCedulas.has(l.coordinatorCedula)).map((l) => l.personCedula))
      result = result.filter((a) => leaderCedulas.has(a.leaderCedula))
    }

    if (selectedDepartment) result = result.filter((a) => a.votingDepartment === selectedDepartment)
    if (selectedMunicipality) result = result.filter((a) => a.votingMunicipality === selectedMunicipality)

    return result
  }, [affiliates, coordinators, leaders, selectedGroup, selectedCoordinator, selectedDepartment, selectedMunicipality])

  // Panorama general: siempre sobre TODO lo que cumple el filtro de Grupo/Coordinador
  // de arriba, sin importar el toggle "Todos / Solo en el censo" — es precisamente
  // el dato que ese toggle no puede mostrar por sí solo (cuánto del total sí cruzó).
  const overallStats = useMemo(() => {
    const total = filteredAffiliates.length
    const found = filteredAffiliates.filter((a) => a.crossStatus === 'found').length
    const approved = filteredAffiliates.filter((a) => a.photoStatus === 'approved').length
    return { total, found, approved }
  }, [filteredAffiliates])

  // El subconjunto que alimenta toda la sección "Distribución" de abajo, según el toggle.
  const scopedAffiliates = useMemo(() => {
    if (scope !== 'census') return filteredAffiliates
    return filteredAffiliates.filter((a) => a.crossStatus === 'found')
  }, [filteredAffiliates, scope])

  const scopedStats = useMemo(() => {
    const total = scopedAffiliates.length
    const leaderCount = new Set(scopedAffiliates.map((a) => a.leaderCedula)).size
    const coordinatorCount = new Set(scopedAffiliates.map((a) => a.leader?.coordinatorCedula).filter(Boolean)).size
    return { total, leaderCount, coordinatorCount }
  }, [scopedAffiliates])

  const censusSegments = useMemo(() => {
    const found = filteredAffiliates.filter((a) => a.crossStatus === 'found').length
    const notFound = filteredAffiliates.filter((a) => a.crossStatus === 'not_found').length
    const notCrossed = filteredAffiliates.filter((a) => a.crossStatus === 'not_crossed').length
    return [
      { label: 'Encontrado en censo', value: found, color: STATUS.good },
      { label: 'No encontrado en censo', value: notFound, color: STATUS.critical },
      { label: 'Sin cruzar todavía', value: notCrossed, color: STATUS.muted },
    ]
  }, [filteredAffiliates])

  const photoSegments = useMemo(() => {
    const counts = { pending: 0, uploaded: 0, approved: 0, rejected: 0 }
    for (const a of filteredAffiliates) counts[a.photoStatus] = (counts[a.photoStatus] || 0) + 1
    return [
      { label: 'Sin subir', value: counts.pending, color: STATUS.muted },
      { label: 'Pendiente de revisión', value: counts.uploaded, color: STATUS.warning },
      { label: 'Aprobada', value: counts.approved, color: STATUS.good },
      { label: 'Rechazada', value: counts.rejected, color: STATUS.critical },
    ]
  }, [filteredAffiliates])

  // Por cédula, no por nombre: dos homónimos son dos barras distintas, y cada
  // barra sabe a qué ficha llevar al tocarla.
  const byCoordinator = useMemo(
    () =>
      topPeopleWithOther(
        countByPerson(scopedAffiliates, (a) =>
          a.leader?.coordinatorCedula ? { cedula: a.leader.coordinatorCedula, name: fullName(a.leader.coordinator?.person) } : null,
        ),
        10,
      ),
    [scopedAffiliates],
  )

  const byLeader = useMemo(
    () => topPeopleWithOther(countByPerson(scopedAffiliates, (a) => (a.leaderCedula ? { cedula: a.leaderCedula, name: fullName(a.leader?.person) } : null)), 10),
    [scopedAffiliates],
  )

  const byGroup = useMemo(() => {
    const nameByCode = Object.fromEntries(groups.map((g) => [g.code, g.name]))
    const counts = {}
    for (const a of scopedAffiliates) {
      const code = a.leader?.coordinator?.groupCode
      const name = code ? (nameByCode[code] ?? code) : null
      if (name) counts[name] = (counts[name] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [scopedAffiliates, groups])

  // Municipio y Localidad solo existen sobre afiliados ya cruzados (los llena el
  // censo), así que el toggle no les cambia nada — siempre muestran ese subconjunto.
  const byMunicipality = useMemo(() => {
    const counts = {}
    for (const a of scopedAffiliates) {
      if (a.votingMunicipality) counts[a.votingMunicipality] = (counts[a.votingMunicipality] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [scopedAffiliates])

  const byLocality = useMemo(() => {
    const counts = {}
    for (const a of scopedAffiliates) {
      if (a.votingLocality) counts[a.votingLocality] = (counts[a.votingLocality] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [scopedAffiliates])

  const timeSeries = useMemo(() => buildTimeSeries(scopedAffiliates), [scopedAffiliates])

  // La Localidad que más se repite entre los afiliados (cruzados con censo) de
  // cada Coordinador — su "zona fuerte" según dónde vota de verdad su gente,
  // no según dónde vive ni dónde está asignado en la jerarquía.
  const coordinatorDominantLocality = useMemo(() => {
    const byCoord = new Map()
    for (const a of scopedAffiliates) {
      const coord = a.leader?.coordinator
      if (!coord || !a.votingLocality) continue
      if (!byCoord.has(coord.personCedula)) {
        byCoord.set(coord.personCedula, { cedula: coord.personCedula, name: fullName(coord.person) ?? coord.personCedula, localities: new Map() })
      }
      const entry = byCoord.get(coord.personCedula)
      entry.localities.set(a.votingLocality, (entry.localities.get(a.votingLocality) || 0) + 1)
    }

    return [...byCoord.values()]
      .map(({ cedula, name, localities }) => {
        const total = [...localities.values()].reduce((sum, c) => sum + c, 0)
        const [locality, count] = [...localities.entries()].sort((a, b) => b[1] - a[1])[0]
        return { cedula, name, locality, count, total }
      })
      .sort((a, b) => b.count - a.count)
  }, [scopedAffiliates])

  // Los mismos datos, agrupados por Localidad — para el desplegable: con muchos
  // Coordinadores es más fácil ubicarse por zona que en una lista plana.
  const localityGroups = useMemo(() => {
    const byLocality = new Map()
    for (const row of coordinatorDominantLocality) {
      if (!byLocality.has(row.locality)) byLocality.set(row.locality, [])
      byLocality.get(row.locality).push(row)
    }
    return [...byLocality.entries()]
      .map(([locality, coordinators]) => ({ locality, coordinators: coordinators.sort((a, b) => b.count - a.count) }))
      .sort((a, b) => b.coordinators.length - a.coordinators.length)
  }, [coordinatorDominantLocality])

  const [expandedLocalities, setExpandedLocalities] = useState(() => new Set())
  function toggleLocality(locality) {
    setExpandedLocalities((prev) => {
      const next = new Set(prev)
      if (next.has(locality)) next.delete(locality)
      else next.add(locality)
      return next
    })
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Gráficas</h2>
      <p className="text-sm text-gray-600 mb-4">Vista visual de la organización: censo{hasPhotos ? ', fotos' : ''}, distribución y crecimiento de afiliados.</p>

      <div className="flex flex-wrap items-end gap-3 mb-4 bg-white rounded-lg shadow p-3">
        <div>
          <label className="block text-xs text-gray-500 mb-1">Grupo</label>
          <select
            value={selectedGroup}
            onChange={(e) => handleGroupChange(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {groups.map((g) => (
              <option key={g.code} value={g.code}>{g.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">Coordinador</label>
          <select
            value={selectedCoordinator}
            onChange={(e) => setSelectedCoordinator(e.target.value)}
            className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Todos</option>
            {coordinatorOptions.map((c) => (
              <option key={c.personCedula} value={c.personCedula}>{titleCaseName(fullName(c.person)) || c.personCedula}</option>
            ))}
          </select>
        </div>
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
        {(selectedGroup || selectedCoordinator || selectedDepartment || selectedMunicipality) && (
          <button
            onClick={() => {
              setSelectedGroup('')
              setSelectedCoordinator('')
              setSelectedDepartment('')
              setSelectedMunicipality('')
            }}
            className="text-xs text-purple-600 hover:text-purple-800 mb-1.5"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="mb-6">
        <h3 className="text-sm font-semibold text-gray-700">Panorama general</h3>
        <p className="text-xs text-gray-400 mb-2">Sobre el total de afiliados del filtro de arriba — no cambia con la vista de abajo.</p>

        <div className={`grid grid-cols-1 gap-3 mb-3 ${hasPhotos ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <StatTile label="afiliados" value={overallStats.total} />
          <StatTile
            label="cruzados en censo"
            value={`${pct(overallStats.found, overallStats.total)}%`}
            detail={`${overallStats.found.toLocaleString('es-CO')} de ${overallStats.total.toLocaleString('es-CO')}`}
            accent={STATUS.good}
          />
          {hasPhotos && (
            <StatTile
              label="fotos aprobadas"
              value={`${pct(overallStats.approved, overallStats.total)}%`}
              detail={`${overallStats.approved.toLocaleString('es-CO')} de ${overallStats.total.toLocaleString('es-CO')}`}
              accent={STATUS.good}
            />
          )}
        </div>

        <div className={`grid grid-cols-1 gap-4 ${hasPhotos ? 'lg:grid-cols-2' : ''}`}>
          <StackedStatusBar title="Estado del censo" subtitle="Resultado del último cruce contra el censo electoral" segments={censusSegments} />
          {hasPhotos && <StackedStatusBar title="Estado de fotos" subtitle="Avance de la verificación fotográfica" segments={photoSegments} />}
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-700">Distribución</h3>
            <p className="text-xs text-gray-400">
              {scope === 'census' ? 'Solo afiliados encontrados en el censo' : 'Todos los afiliados, hayan cruzado o no'}
            </p>
          </div>
          <div className="flex gap-1 bg-gray-200 rounded-lg p-1 w-fit">
            <button
              onClick={() => setScope('all')}
              className={`text-xs px-3 py-1 rounded-md transition-colors ${
                scope === 'all' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Todos los afiliados
            </button>
            <button
              onClick={() => setScope('census')}
              className={`text-xs px-3 py-1 rounded-md transition-colors ${
                scope === 'census' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Solo en el censo
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <StatTile label="afiliados en esta vista" value={scopedStats.total} />
          <StatTile label="líderes con afiliados" value={scopedStats.leaderCount} />
          <StatTile label="coordinadores con afiliados" value={scopedStats.coordinatorCount} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="lg:col-span-2">
            <TimeSeriesChart
              title="Afiliados registrados en el tiempo"
              subtitle={timeSeries.length > 8 ? 'Agrupado por semana (o por mes si el rango es largo)' : 'Agrupado por semana'}
              points={timeSeries}
              color={CATEGORICAL[0]}
            />
          </div>

          <BarChartHorizontal
            title="Afiliados por Coordinador"
            subtitle={personDetail ? 'Top 10 — toca un nombre para ver su ficha' : 'Top 10, el resto se agrupa en Otros'}
            data={byCoordinator}
            color={CATEGORICAL[0]}
            onSelect={openPersonFromChart}
          />
          <BarChartHorizontal
            title="Afiliados por Líder"
            subtitle={personDetail ? 'Top 10 — toca un nombre para ver su ficha' : 'Top 10, el resto se agrupa en Otros'}
            data={byLeader}
            color={CATEGORICAL[1]}
            onSelect={openPersonFromChart}
          />
          <BarChartHorizontal title="Afiliados por Grupo" data={byGroup} color={CATEGORICAL[2]} />
          <BarChartHorizontal title="Afiliados por Municipio de votación" subtitle="Siempre sobre afiliados cruzados con el censo" data={byMunicipality} color={CATEGORICAL[6]} />
          <BarChartHorizontal title="Afiliados por Localidad" subtitle="Siempre sobre afiliados cruzados con el censo" data={byLocality} color={CATEGORICAL[4]} />
        </div>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-gray-700">Localidad principal por Coordinador</h3>
          <p className="text-xs text-gray-400 mb-2">
            La Localidad donde más votan sus afiliados (cruzados con el censo) — su zona fuerte real, no la asignada.
          </p>
          {coordinatorDominantLocality.length === 0 ? (
            <p className="text-sm text-gray-400 bg-white rounded-lg shadow p-4">
              Ningún afiliado de este filtro tiene Localidad — hace falta cruzar el censo.
            </p>
          ) : (
            <div className="space-y-2">
              {localityGroups.map((group) => (
                <LocalityGroup
                  key={group.locality}
                  locality={group.locality}
                  coordinators={group.coordinators}
                  color={colorForLocality(group.locality)}
                  expanded={expandedLocalities.has(group.locality)}
                  onToggle={() => toggleLocality(group.locality)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default GraphsPanel
