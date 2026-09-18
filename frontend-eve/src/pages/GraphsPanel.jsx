import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import StatTile from './charts/StatTile.jsx'
import BarChartHorizontal from './charts/BarChartHorizontal.jsx'
import StackedStatusBar from './charts/StackedStatusBar.jsx'
import TimeSeriesChart from './charts/TimeSeriesChart.jsx'
import { CATEGORICAL, STATUS, pct, topNWithOther } from './charts/theme.js'

const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// Junta registeredAt por semana (lunes a lunes) si el rango cabe en ~6 meses,
// o por mes si es más largo — con miles de afiliados subidos en tandas, una
// serie diaria de 2 años se vuelve ilegible.
function buildTimeSeries(affiliates) {
  // new Date(null) da 1970-01-01 en vez de NaN — hay que descartar el valor vacío
  // ANTES de construir el Date, si no un registeredAt faltante se cuela como dato real.
  const dates = affiliates.map((a) => a.registeredAt).filter(Boolean).map((v) => new Date(v)).filter((d) => !isNaN(d))
  if (dates.length === 0) return []

  const min = new Date(Math.min(...dates))
  const max = new Date(Math.max(...dates))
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
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || null
}

function GraphsPanel() {
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedGroup, setSelectedGroup] = useState('')
  const [selectedCoordinator, setSelectedCoordinator] = useState('')

  useEffect(() => {
    Promise.all([api.get('/groups'), api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates')])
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

  const coordinatorOptions = useMemo(() => {
    if (!selectedGroup) return coordinators
    return coordinators.filter((c) => c.groupCode === selectedGroup)
  }, [coordinators, selectedGroup])

  // Mismo patrón de cascada que el resto de Informes: Grupo -> Coordinador -> el
  // conjunto de líderes (y por lo tanto de afiliados) que le corresponde a cada filtro.
  const filteredAffiliates = useMemo(() => {
    let visibleCoordinators = coordinators
    if (selectedGroup) visibleCoordinators = visibleCoordinators.filter((c) => c.groupCode === selectedGroup)
    if (selectedCoordinator) visibleCoordinators = visibleCoordinators.filter((c) => c.personCedula === selectedCoordinator)

    if (!selectedGroup && !selectedCoordinator) return affiliates

    const coordCedulas = new Set(visibleCoordinators.map((c) => c.personCedula))
    const leaderCedulas = new Set(leaders.filter((l) => coordCedulas.has(l.coordinatorCedula)).map((l) => l.personCedula))
    return affiliates.filter((a) => leaderCedulas.has(a.leaderCedula))
  }, [affiliates, coordinators, leaders, selectedGroup, selectedCoordinator])

  const stats = useMemo(() => {
    const total = filteredAffiliates.length
    const found = filteredAffiliates.filter((a) => a.crossStatus === 'found').length
    const approved = filteredAffiliates.filter((a) => a.photoStatus === 'approved').length
    const leaderCount = new Set(filteredAffiliates.map((a) => a.leaderCedula)).size
    const coordinatorCount = new Set(filteredAffiliates.map((a) => a.leader?.coordinatorCedula).filter(Boolean)).size
    return { total, found, approved, leaderCount, coordinatorCount }
  }, [filteredAffiliates])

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

  const byCoordinator = useMemo(() => {
    const counts = {}
    for (const a of filteredAffiliates) {
      const name = fullName(a.leader?.coordinator?.person)
      if (name) counts[name] = (counts[name] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [filteredAffiliates])

  const byLeader = useMemo(() => {
    const counts = {}
    for (const a of filteredAffiliates) {
      const name = fullName(a.leader?.person)
      if (name) counts[name] = (counts[name] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [filteredAffiliates])

  const byGroup = useMemo(() => {
    const nameByCode = Object.fromEntries(groups.map((g) => [g.code, g.name]))
    const counts = {}
    for (const a of filteredAffiliates) {
      const code = a.leader?.coordinator?.groupCode
      const name = code ? (nameByCode[code] ?? code) : null
      if (name) counts[name] = (counts[name] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [filteredAffiliates, groups])

  const byMunicipality = useMemo(() => {
    const counts = {}
    for (const a of filteredAffiliates) {
      if (a.votingMunicipality) counts[a.votingMunicipality] = (counts[a.votingMunicipality] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [filteredAffiliates])

  const byLocality = useMemo(() => {
    const counts = {}
    for (const a of filteredAffiliates) {
      if (a.votingLocality) counts[a.votingLocality] = (counts[a.votingLocality] || 0) + 1
    }
    return topNWithOther(counts, 10)
  }, [filteredAffiliates])

  const timeSeries = useMemo(() => buildTimeSeries(filteredAffiliates), [filteredAffiliates])

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Gráficas</h2>
      <p className="text-sm text-gray-600 mb-4">Vista visual de la organización: censo, fotos, distribución y crecimiento de afiliados.</p>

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
              <option key={c.personCedula} value={c.personCedula}>{fullName(c.person) ?? c.personCedula}</option>
            ))}
          </select>
        </div>
        {(selectedGroup || selectedCoordinator) && (
          <button
            onClick={() => { setSelectedGroup(''); setSelectedCoordinator('') }}
            className="text-xs text-purple-600 hover:text-purple-800 mb-1.5"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
        <StatTile label="afiliados" value={stats.total} />
        <StatTile label="líderes con afiliados" value={stats.leaderCount} />
        <StatTile label="coordinadores con afiliados" value={stats.coordinatorCount} />
        <StatTile label="cruzados en censo" value={`${pct(stats.found, stats.total)}%`} detail={`${stats.found} de ${stats.total}`} accent={STATUS.good} />
        <StatTile label="fotos aprobadas" value={`${pct(stats.approved, stats.total)}%`} detail={`${stats.approved} de ${stats.total}`} accent={STATUS.good} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StackedStatusBar title="Estado del censo" subtitle="Resultado del último cruce contra el censo electoral" segments={censusSegments} />
        <StackedStatusBar title="Estado de fotos" subtitle="Avance de la verificación fotográfica" segments={photoSegments} />

        <div className="lg:col-span-2">
          <TimeSeriesChart
            title="Afiliados registrados en el tiempo"
            subtitle={timeSeries.length > 8 ? 'Agrupado por semana (o por mes si el rango es largo)' : 'Agrupado por semana'}
            points={timeSeries}
            color={CATEGORICAL[0]}
          />
        </div>

        <BarChartHorizontal title="Afiliados por Coordinador" subtitle="Top 10, el resto se agrupa en Otros" data={byCoordinator} color={CATEGORICAL[0]} />
        <BarChartHorizontal title="Afiliados por Líder" subtitle="Top 10, el resto se agrupa en Otros" data={byLeader} color={CATEGORICAL[1]} />
        <BarChartHorizontal title="Afiliados por Grupo" data={byGroup} color={CATEGORICAL[2]} />
        <BarChartHorizontal title="Afiliados por Municipio de votación" subtitle="Solo afiliados ya cruzados con el censo" data={byMunicipality} color={CATEGORICAL[6]} />
        <BarChartHorizontal title="Afiliados por Localidad" subtitle="Solo afiliados ya cruzados con el censo" data={byLocality} color={CATEGORICAL[4]} />
      </div>
    </div>
  )
}

export default GraphsPanel
