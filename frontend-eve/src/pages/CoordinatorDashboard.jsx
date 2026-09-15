import { useState, useEffect } from 'react'
import api from '../api/axios.js'

function CoordinatorDashboard({ user, onLogout }) {
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadLeaders()
  }, [])

  async function loadLeaders() {
    setLoading(true)
    try {
      const response = await api.get(`/leaders/by-coordinator/${user.personCedula}`)
      setLeaders(response.data)
    } catch (err) {
      console.error('Error cargando líderes', err)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Cargando líderes...</div>
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-xl font-bold text-gray-800">Mis Líderes</h1>
          <button
            onClick={onLogout}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Cerrar sesión
          </button>
        </div>

        <div className="space-y-3">
          {leaders.map((leader) => (
            <LeaderCard key={leader.personCedula} leader={leader} />
          ))}
        </div>

        {leaders.length === 0 && (
          <p className="text-center text-gray-500 mt-8">No tienes líderes asignados todavía</p>
        )}
      </div>
    </div>
  )
}

// Tarjeta de cada líder, que carga su propio progreso de afiliados de forma independiente
function LeaderCard({ leader }) {
  const [stats, setStats] = useState(null) // null = todavía cargando

  useEffect(() => {
    loadStats()
  }, [])

  async function loadStats() {
    try {
      // Nota: esta ruta la puede llamar el coordinador aunque no sea "el líder",
      // porque el backend ya nos deja pasar como coordinador (revisa la regla que armamos)
      const response = await api.get(`/affiliates/by-leader/${leader.personCedula}`)
      const affiliates = response.data
      const verified = affiliates.filter((a) => a.verified).length
      setStats({ total: affiliates.length, verified })
    } catch (err) {
      setStats({ total: 0, verified: 0, error: true })
    }
  }

  const percentage = stats && stats.total > 0 ? Math.round((stats.verified / stats.total) * 100) : 0

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex justify-between items-center mb-2">
        <div>
          <p className="font-medium text-gray-800">
            {leader.person.firstName} {leader.person.lastName}
          </p>
          <p className="text-sm text-gray-500">CC {leader.personCedula}</p>
        </div>

        {stats && (
          <span className="text-sm font-medium text-gray-700">
            {stats.verified} / {stats.total} verificados
          </span>
        )}
      </div>

      {/* Barra de progreso simple */}
      {stats && stats.total > 0 && (
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div
            className="bg-purple-600 h-2 rounded-full transition-all"
            style={{ width: `${percentage}%` }}
          ></div>
        </div>
      )}
    </div>
  )
}

export default CoordinatorDashboard