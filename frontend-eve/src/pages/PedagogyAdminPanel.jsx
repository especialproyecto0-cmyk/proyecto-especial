import { useState, useEffect } from 'react'
import api from '../api/axios.js'

function fullName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

// Panel de Admin para Pedagogía: a quién le asignas qué Coordinadores, y las
// dos colas que salen de las notas de campo — líderes marcados para eliminar
// (nunca se borran solos, quedan aquí para que decidas en Configuración) y
// líderes pendientes de una segunda visita.
function PedagogyAdminPanel() {
  const [tab, setTab] = useState('assignments')

  const [pedagogos, setPedagogos] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [assignments, setAssignments] = useState([])
  const [selectedPedagogo, setSelectedPedagogo] = useState('')
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [assigning, setAssigning] = useState(false)

  const [flagged, setFlagged] = useState([])
  const [revisit, setRevisit] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      api.get('/pedagogy/pedagogos'),
      api.get('/coordinators'),
      api.get('/pedagogy/assignments'),
      api.get('/pedagogy/flagged'),
      api.get('/pedagogy/revisit'),
    ]).then(([pedagogosRes, coordsRes, assignmentsRes, flaggedRes, revisitRes]) => {
      setPedagogos(pedagogosRes.data)
      setCoordinators(coordsRes.data)
      setAssignments(assignmentsRes.data)
      setFlagged(flaggedRes.data)
      setRevisit(revisitRes.data)
      setLoading(false)
    })
  }, [])

  async function handleAssign() {
    if (!selectedPedagogo || !selectedCoordinator) return
    setAssigning(true)
    try {
      await api.post('/pedagogy/assignments', { pedagogoCedula: selectedPedagogo, coordinatorCedula: selectedCoordinator })
      const res = await api.get('/pedagogy/assignments')
      setAssignments(res.data)
      setSelectedCoordinator('')
    } catch (err) {
      alert(err.response?.data?.message || 'Error al asignar')
    } finally {
      setAssigning(false)
    }
  }

  async function handleUnassign(id) {
    await api.delete(`/pedagogy/assignments/${id}`)
    setAssignments((prev) => prev.filter((a) => a.id !== id))
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const assignmentsByPedagogo = pedagogos.map((p) => ({
    pedagogo: p,
    assignments: assignments.filter((a) => a.pedagogoCedula === p.personCedula),
  }))

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Pedagogía</h2>

      <div className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit">
        <button
          onClick={() => setTab('assignments')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'assignments' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Asignaciones
        </button>
        <button
          onClick={() => setTab('flagged')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'flagged' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Marcados para eliminar {flagged.length > 0 && <span className="text-red-600">({flagged.length})</span>}
        </button>
        <button
          onClick={() => setTab('revisit')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'revisit' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Pendientes por volver a ver {revisit.length > 0 && <span className="text-yellow-600">({revisit.length})</span>}
        </button>
      </div>

      {tab === 'assignments' && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500 mb-3">
            Cada Pedagogo solo ve y puede evaluar a los Líderes de los Coordinadores que le asignes aquí.
            {pedagogos.length === 0 && ' Todavía no has creado ningún Pedagogo — hazlo en el panel de Credenciales.'}
          </p>

          {pedagogos.length > 0 && (
            <div className="flex flex-wrap items-end gap-2 mb-4">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Pedagogo</label>
                <select
                  value={selectedPedagogo}
                  onChange={(e) => setSelectedPedagogo(e.target.value)}
                  className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                >
                  <option value="">Selecciona...</option>
                  {pedagogos.map((p) => (
                    <option key={p.personCedula} value={p.personCedula}>
                      {fullName(p.person)} ({p.username})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Coordinador</label>
                <select
                  value={selectedCoordinator}
                  onChange={(e) => setSelectedCoordinator(e.target.value)}
                  className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                >
                  <option value="">Selecciona...</option>
                  {coordinators.map((c) => (
                    <option key={c.personCedula} value={c.personCedula}>
                      {fullName(c.person)}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={handleAssign}
                disabled={!selectedPedagogo || !selectedCoordinator || assigning}
                className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {assigning ? 'Asignando...' : 'Asignar'}
              </button>
            </div>
          )}

          <div className="space-y-3">
            {assignmentsByPedagogo.map(({ pedagogo, assignments: pedagogoAssignments }) => (
              <div key={pedagogo.personCedula} className="border border-gray-200 rounded p-3">
                <p className="text-sm font-medium text-gray-800 mb-1">{fullName(pedagogo.person)} <span className="text-gray-400 font-normal">({pedagogo.username})</span></p>
                {pedagogoAssignments.length === 0 ? (
                  <p className="text-xs text-gray-400">Sin coordinadores asignados</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {pedagogoAssignments.map((a) => (
                      <span key={a.id} className="flex items-center gap-1 text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded-full">
                        {fullName(a.coordinator?.person)}
                        <button onClick={() => handleUnassign(a.id)} className="text-purple-400 hover:text-purple-700">×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'flagged' && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500 mb-3">
            Estos líderes fueron marcados por un Pedagogo — no se borró nada automáticamente. Si decides eliminarlos,
            hazlo desde Configuración.
          </p>
          {flagged.length === 0 ? (
            <p className="text-sm text-gray-400">Ningún líder marcado por ahora</p>
          ) : (
            <div className="space-y-1">
              {flagged.map((l) => (
                <div key={l.personCedula} className="flex items-center justify-between px-3 py-2 rounded border border-red-100 bg-red-50">
                  <div>
                    <p className="text-sm text-gray-800">{fullName(l.person)}</p>
                    <p className="text-xs text-gray-500">CC {l.personCedula} — Coordinador: {fullName(l.coordinator?.person)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'revisit' && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500 mb-3">Líderes que quedaron pendientes de una segunda visita.</p>
          {revisit.length === 0 ? (
            <p className="text-sm text-gray-400">Nadie pendiente por ahora</p>
          ) : (
            <div className="space-y-1">
              {revisit.map((l) => (
                <div key={l.personCedula} className="flex items-center justify-between px-3 py-2 rounded border border-yellow-100 bg-yellow-50">
                  <div>
                    <p className="text-sm text-gray-800">{fullName(l.person)}</p>
                    <p className="text-xs text-gray-500">CC {l.personCedula} — Coordinador: {fullName(l.coordinator?.person)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default PedagogyAdminPanel
