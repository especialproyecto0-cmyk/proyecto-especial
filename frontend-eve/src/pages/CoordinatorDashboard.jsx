import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import Header from './Header.jsx'
import MapPlanner from './MapPlanner.jsx'
import ViewTabs from './ViewTabs.jsx'
import useHeartbeat from '../hooks/useHeartBeat.js'
import useCopyProtection from '../hooks/useCopyProtection.js'

function CoordinatorDashboard({ user, onLogout, onSwitchRole }) {
  useHeartbeat()
  useCopyProtection()
  const [leaders, setLeaders] = useState([])
  const [affiliatesByLeader, setAffiliatesByLeader] = useState({}) // { [cedulaLider]: [afiliados] }
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('list') // 'list' | 'map'
  const [search, setSearch] = useState('')

  useEffect(() => {
    loadLeadersAndAffiliates()

    // Refresco silencioso cada 15s: así si algo cambia del lado del Admin o de
    // un Líder mientras el Coordinador tiene esta pantalla abierta, se entera
    // solo, sin tener que recargar la página a mano.
    const intervalId = setInterval(() => loadLeadersAndAffiliates({ silent: true }), 15_000)
    return () => clearInterval(intervalId)
  }, [])

  async function loadLeadersAndAffiliates({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const leadersResponse = await api.get(`/leaders/by-coordinator/${user.personCedula}`)
      const loadedLeaders = leadersResponse.data
      setLeaders(loadedLeaders)

      // Cargamos los afiliados de TODOS los líderes de una vez (en paralelo),
      // así ya los tenemos listos tanto para el progreso global como para cada desplegable
      const results = await Promise.all(
        loadedLeaders.map((leader) =>
          api.get(`/affiliates/by-leader/${leader.personCedula}`).then((res) => ({
            cedula: leader.personCedula,
            affiliates: res.data,
          })),
        ),
      )

      const map = {}
      results.forEach((r) => {
        map[r.cedula] = r.affiliates
      })
      setAffiliatesByLeader(map)
    } catch (err) {
      console.error('Error cargando líderes/afiliados', err)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando líderes...</div>
  }

  // Progreso GLOBAL: suma de todos los afiliados de todos los líderes
  const allAffiliates = Object.values(affiliatesByLeader).flat()
  const globalUploaded = allAffiliates.filter((a) => a.photoStatus !== 'pending').length
  const globalTotal = allAffiliates.length
  const globalPercentage = globalTotal > 0 ? Math.round((globalUploaded / globalTotal) * 100) : 0
  const globalColors = progressColors(globalPercentage)

  // Detectamos cuál líder va peor, para resaltarlo — solo entre los que sí tienen afiliados asignados
  const leadersWithProgress = leaders
    .map((leader) => {
      const affs = affiliatesByLeader[leader.personCedula] || []
      const total = affs.length
      const uploaded = affs.filter((a) => a.photoStatus !== 'pending').length
      const pct = total > 0 ? (uploaded / total) * 100 : null
      return { cedula: leader.personCedula, pct }
    })
    .filter((l) => l.pct !== null)

  const lowestPct = leadersWithProgress.length > 0 ? Math.min(...leadersWithProgress.map((l) => l.pct)) : null
  const lowestCedula =
    lowestPct !== null && lowestPct < 100
      ? leadersWithProgress.find((l) => l.pct === lowestPct)?.cedula
      : null

  if (view === 'map') {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-6xl mx-auto">
          <Header title="Mis Líderes" user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />
          <ViewTabs view={view} onChange={setView} />
          <MapPlanner user={user} />
        </div>
      </div>
    )
  }

  // Filtro por nombre o cédula — el resumen de arriba (líderes a cargo, afiliados
  // totales, progreso general) sigue siendo sobre TODOS, no solo los filtrados
  const filteredLeaders = leaders.filter((leader) => {
    if (search === '') return true
    const fullName = `${leader.person.firstName} ${leader.person.lastName}`.toLowerCase()
    return fullName.includes(search.toLowerCase()) || leader.personCedula.includes(search)
  })

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-2xl mx-auto">
        <Header title="Mis Líderes" user={user} onLogout={onLogout} onSwitchRole={onSwitchRole} />
        <ViewTabs view={view} onChange={setView} />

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

        <div className="space-y-3">
          {filteredLeaders.map((leader) => (
            <LeaderCard
              key={leader.personCedula}
              leader={leader}
              affiliates={affiliatesByLeader[leader.personCedula] || []}
              isLowest={leader.personCedula === lowestCedula}
            />
          ))}
        </div>

        {leaders.length === 0 && (
          <p className="text-center text-gray-500 mt-8">No tienes líderes asignados todavía</p>
        )}

        {leaders.length > 0 && filteredLeaders.length === 0 && (
          <p className="text-center text-gray-400 mt-8">Nadie coincide con esa búsqueda</p>
        )}
      </div>
    </div>
  )
}

// Misma lógica de colores que usamos en la pantalla del Líder, para que sea consistente
function progressColors(pct) {
  if (pct >= 100) return { bar: 'bg-green-500', text: 'text-green-600' }
  if (pct >= 50) return { bar: 'bg-yellow-500', text: 'text-yellow-600' }
  return { bar: 'bg-red-500', text: 'text-red-600' }
}

function LeaderCard({ leader, affiliates, isLowest }) {
  const [expanded, setExpanded] = useState(false)

  const uploaded = affiliates.filter((a) => a.photoStatus !== 'pending').length
  const total = affiliates.length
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
          {affiliates.length === 0 && (
            <p className="text-sm text-gray-400">Este líder no tiene afiliados todavía</p>
          )}
          {affiliates.map((affiliate) => (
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