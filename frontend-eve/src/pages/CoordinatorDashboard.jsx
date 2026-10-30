import { useState, useEffect, useCallback } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useCopyProtection from '../hooks/useCopyProtection.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'

// switcher: para pasar a «Digitar» o «Lo que no entró», si el Admin se lo habilitó (ver CoordinatorHome)
function CoordinatorDashboard({ user, onLogout, onSwitchRole, switcher = null }) {
  useHeartbeat()
  useCopyProtection()
  const [leaders, setLeaders] = useState([])
  // Avance de cada líder ({ total, uploaded }), contado en el servidor en una
  // sola petición. Antes se pedían los afiliados de CADA líder por separado
  // (100 líderes = 101 peticiones) y se repetía todo cada 15 s: ~400 peticiones
  // y 10 MB por minuto con la pantalla quieta.
  const [progressByLeader, setProgressByLeader] = useState({})
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')

  const loadLeadersAndProgress = useCallback(async () => {
    try {
      const [leadersResponse, progressResponse] = await Promise.all([
        api.get(`/leaders/by-coordinator/${user.personCedula}`),
        api.get(`/affiliates/progress/by-coordinator/${user.personCedula}`),
      ])
      setLeaders(leadersResponse.data)
      setProgressByLeader(Object.fromEntries(progressResponse.data.map((p) => [p.leaderCedula, p])))
    } catch (err) {
      console.error('Error cargando líderes', err)
    } finally {
      setLoading(false)
    }
  }, [user.personCedula])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    loadLeadersAndProgress()
  }, [loadLeadersAndProgress])

  // Refresco cada 15 s (pausado con la pantalla apagada): si algo cambia del
  // lado del Admin o de un Líder, el Coordinador se entera solo.
  const [refreshTick, setRefreshTick] = useState(0)
  useVisibleInterval(() => {
    loadLeadersAndProgress()
    setRefreshTick((t) => t + 1)
  }, 15_000)

  // Progreso GLOBAL: suma de todos los afiliados de todos los líderes
  const progressList = Object.values(progressByLeader)
  const globalUploaded = progressList.reduce((sum, p) => sum + p.uploaded, 0)
  const globalTotal = progressList.reduce((sum, p) => sum + p.total, 0)
  const globalPercentage = globalTotal > 0 ? Math.round((globalUploaded / globalTotal) * 100) : 0
  const globalColors = progressColors(globalPercentage)

  // Detectamos cuál líder va peor, para resaltarlo — solo entre los que sí tienen afiliados asignados
  const leadersWithProgress = leaders
    .map((leader) => {
      const { total = 0, uploaded = 0 } = progressByLeader[leader.personCedula] || {}
      const pct = total > 0 ? (uploaded / total) * 100 : null
      return { cedula: leader.personCedula, pct }
    })
    .filter((l) => l.pct !== null)

  const lowestPct = leadersWithProgress.length > 0 ? Math.min(...leadersWithProgress.map((l) => l.pct)) : null
  const lowestCedula =
    lowestPct !== null && lowestPct < 100
      ? leadersWithProgress.find((l) => l.pct === lowestPct)?.cedula
      : null

  // Filtro por nombre o cédula — el resumen de arriba (líderes a cargo, afiliados
  // totales, progreso general) sigue siendo sobre TODOS, no solo los filtrados
  const searchedLeaders = leaders.filter((leader) => {
    if (search === '') return true
    const fullName = `${leader.person.firstName} ${leader.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || leader.personCedula.includes(search)
  })
  // Filtros rápidos por avance (con 100 líderes, encontrar a los que van
  // atrasados sin bajar por toda la lista), y la lista de a 20 con "Ver más".
  const chipDefs = leaderProgressChips(progressByLeader)
  const chips = chipOptions(searchedLeaders, chipDefs, chip)
  const filteredLeaders = applyChip(searchedLeaders, chipDefs, chip)
  const { visible: visibleLeaders, remaining, showMore } = useShowMore(filteredLeaders, `${search}|${chip}`)

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando líderes...</div>
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <div className="max-w-2xl mx-auto">
        <Header title="Mis Líderes" user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />
        {switcher && <div className="mb-4">{switcher}</div>}

        <div className="flex gap-3 mb-4">
          <div className="bg-white rounded-lg shadow p-4 flex-1 text-center">
            <p className="text-2xl font-bold text-gray-800">{leaders.length}</p>
            <p className="text-sm text-gray-500">Líderes a tu cargo</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4 flex-1 text-center">
            <p className="text-2xl font-bold text-gray-800">{globalTotal}</p>
            <p className="text-sm text-gray-500">Afiliados en total</p>
          </div>
        </div>

        {globalTotal > 0 && (
          <div className="bg-white rounded-lg shadow p-4 mb-4">
            <div className="flex justify-between items-baseline mb-2">
              <span className="text-sm text-gray-600">Progreso general de todos tus líderes</span>
              <span className={`text-2xl font-bold ${globalColors.text}`}>{globalPercentage}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2.5">
              <div
                className={`h-2.5 rounded-full transition-all duration-500 ${globalColors.bar}`}
                style={{ width: `${globalPercentage}%` }}
              ></div>
            </div>
            <p className="text-xs text-gray-500 mt-1">{globalUploaded} de {globalTotal} afiliados</p>
          </div>
        )}

        <input
          type="text"
          placeholder="Buscar líder por nombre o cédula..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />

        <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-3" />

        <div className="space-y-3">
          {visibleLeaders.map((leader) => (
            <LeaderCard
              key={leader.personCedula}
              leader={leader}
              progress={progressByLeader[leader.personCedula] || { total: 0, uploaded: 0 }}
              refreshTick={refreshTick}
              isLowest={leader.personCedula === lowestCedula}
            />
          ))}
        </div>
        <ShowMoreButton remaining={remaining} onClick={showMore} />

        {leaders.length === 0 && (
          <p className="text-center text-gray-500 mt-8">No tienes líderes asignados todavía</p>
        )}

        {leaders.length > 0 && filteredLeaders.length === 0 && (
          <p className="text-center text-gray-400 mt-8">Nadie coincide con esa búsqueda o filtro</p>
        )}
      </div>
    </div>
  )
}

function leaderProgressChips(progressByLeader) {
  const progressOf = (leader) => progressByLeader[leader.personCedula] || { total: 0, uploaded: 0 }
  return [
    { id: 'notStarted', label: 'Sin empezar', match: (l) => progressOf(l).total > 0 && progressOf(l).uploaded === 0 },
    { id: 'halfway', label: 'A medias', match: (l) => progressOf(l).uploaded > 0 && progressOf(l).uploaded < progressOf(l).total },
    { id: 'done', label: 'Completos', match: (l) => progressOf(l).total > 0 && progressOf(l).uploaded >= progressOf(l).total },
    { id: 'empty', label: 'Sin afiliados', match: (l) => progressOf(l).total === 0 },
  ]
}

// Misma lógica de colores que usamos en la pantalla del Líder, para que sea consistente
function progressColors(pct) {
  if (pct >= 100) return { bar: 'bg-green-500', text: 'text-green-600' }
  if (pct >= 50) return { bar: 'bg-yellow-500', text: 'text-yellow-600' }
  return { bar: 'bg-red-500', text: 'text-red-600' }
}

// Los afiliados de un líder se piden al desplegar su tarjeta (y se ponen al
// día con cada refresco mientras siga desplegada), no los de todos al entrar.
function LeaderCard({ leader, progress, refreshTick, isLowest }) {
  const [expanded, setExpanded] = useState(false)
  const [affiliates, setAffiliates] = useState(null)

  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    api
      .get(`/affiliates/by-leader/${leader.personCedula}`)
      .then((res) => !cancelled && setAffiliates(res.data))
      .catch(() => !cancelled && setAffiliates((prev) => prev ?? []))
    return () => {
      cancelled = true
    }
  }, [expanded, refreshTick, leader.personCedula])

  const { uploaded, total } = progress
  const percentage = total > 0 ? Math.round((uploaded / total) * 100) : 0
  const colors = progressColors(percentage)

  return (
    <div className={`bg-white rounded-lg shadow p-4 ${isLowest ? 'border-2 border-red-300' : ''}`}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex justify-between items-center mb-2 text-left"
      >
        <div className="flex items-center gap-2">
          <span className={`text-gray-400 transition-transform ${expanded ? 'rotate-90' : ''}`}>▸</span>
          <div>
            <div className="flex items-center gap-2">
              <p className="font-medium text-gray-800">
                {leader.person.firstName} {leader.person.lastName}
              </p>
              {isLowest && (
                <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded font-medium">
                  ⚠ Necesita atención
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500">
              CC {leader.personCedula}
              {leader.person.phone && ` · Tel: ${leader.person.phone}`}
            </p>
            <ReviewStatusBadge status={leader.reviewStatus} />
          </div>
        </div>

        <span className="text-sm font-medium text-gray-700">
          {uploaded} / {total} subidos
        </span>
      </button>

      {total > 0 && (
        <div className="w-full bg-gray-200 rounded-full h-2 mb-2">
          <div
            className={`h-2 rounded-full transition-all ${colors.bar}`}
            style={{ width: `${percentage}%` }}
          ></div>
        </div>
      )}

      {expanded && (
        <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
          {affiliates === null && <p className="text-sm text-gray-400">Cargando afiliados...</p>}
          {affiliates?.length === 0 && (
            <p className="text-sm text-gray-400">Este líder no tiene afiliados todavía</p>
          )}
          {affiliates?.map((affiliate) => (
            <div key={affiliate.personCedula} className="flex justify-between items-center text-sm">
              <div>
                <span className="text-gray-700">
                  {affiliate.person.firstName} {affiliate.person.lastName}
                </span>
                {affiliate.person.phone && (
                  <span className="text-gray-400"> · {affiliate.person.phone}</span>
                )}
              </div>
              <PhotoStatusBadge status={affiliate.photoStatus} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function PhotoStatusBadge({ status }) {
  const config = {
    pending: { label: 'Sin foto', style: 'bg-red-100 text-red-700' },
    uploaded: { label: 'Por validar', style: 'bg-yellow-100 text-yellow-700' },
    approved: { label: '✓ Validado', style: 'bg-green-100 text-green-700' },
    rejected: { label: '✗ Rechazado', style: 'bg-red-100 text-red-700' },
  }
  const { label, style } = config[status] || config.pending

  return <span className={`text-xs px-2 py-0.5 rounded font-medium ${style}`}>{label}</span>
}

function ReviewStatusBadge({ status }) {
  const styles = {
    pending: 'bg-yellow-100 text-yellow-700',
    approved: 'bg-green-100 text-green-700',
    rejected: 'bg-red-100 text-red-700',
  }
  const labels = {
    pending: 'Pendiente por revisar',
    approved: 'Aprobado',
    rejected: 'Rechazado',
  }

  return (
    <span className={`inline-block text-xs px-2 py-0.5 rounded mt-1 ${styles[status] || styles.pending}`}>
      {labels[status] || labels.pending}
    </span>
  )
}

export default CoordinatorDashboard