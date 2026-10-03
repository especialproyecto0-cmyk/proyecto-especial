import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { StatusBadge, NoteHistoryList, PersonSearchList } from './pedagogyShared.jsx'
import PedagogoLocationsMap from './PedagogoLocationsMap.jsx'
import PersonLink from './PersonLink.jsx'

// Mismo detalle de un líder que usa PedagogyAdminPanel (notas + estado) — se
// repite acá, chiquito, en vez de exportarlo desde ese archivo, para que esta
// vista de consulta quede independiente del panel de Admin.
function LeaderNotesView({ leader, onBack }) {
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get(`/pedagogy/leaders/${leader.personCedula}/notes`).then((res) => {
      setNotes(res.data)
      setLoading(false)
    })
  }, [leader.personCedula])

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <button onClick={onBack} className="text-sm text-purple-600 hover:underline mb-3">
        ← Volver
      </button>
      <div className="flex items-center justify-between mb-1">
        <PersonLink cedula={leader.personCedula} className="font-medium">
          {fullName(leader.person)}
        </PersonLink>
        <StatusBadge status={leader.pedagogyStatus} />
      </div>
      <p className="text-xs text-gray-500 mb-4">
        CC {leader.personCedula} — Coordinador:{' '}
        <PersonLink cedula={leader.coordinatorCedula}>{fullName(leader.coordinator?.person)}</PersonLink>
      </p>
      <NoteHistoryList notes={notes} loading={loading} />
    </div>
  )
}

// Lista simple, de solo lectura, de líderes (marcados para eliminar o
// pendientes de segunda visita) — click abre su historial de notas.
function LeaderQueueList({ leaders, emptyMessage, onOpen }) {
  if (leaders.length === 0) return <p className="text-sm text-gray-400">{emptyMessage}</p>
  return (
    <div className="space-y-1">
      {leaders.map((l) => (
        <button
          key={l.personCedula}
          onClick={() => onOpen(l)}
          className="w-full flex items-center justify-between text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
        >
          <div>
            <p className="text-sm text-gray-800">{fullName(l.person)}</p>
            <p className="text-xs text-gray-400">CC {l.personCedula} — Coordinador: {fullName(l.coordinator?.person)}</p>
          </div>
          <StatusBadge status={l.pedagogyStatus} />
        </button>
      ))}
    </div>
  )
}

// Vista de consulta para el Visor (ver PedagogyModule/StaffDashboard) — mismos
// datos que PedagogyAdminPanel, pero en una sola página para hojear, sin
// pestañas de acciones (nada de asignar, marcar ni borrar aquí; eso tampoco
// lo deja hacer el backend así se intente).
function ViewerPedagogyPanel() {
  const [pedagogos, setPedagogos] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [assignments, setAssignments] = useState([])
  const [flagged, setFlagged] = useState([])
  const [revisit, setRevisit] = useState([])
  const [loading, setLoading] = useState(true)

  const [viewingLeader, setViewingLeader] = useState(null)
  const [lookupCoordinator, setLookupCoordinator] = useState(null)
  const [lookupLeaders, setLookupLeaders] = useState([])
  const [loadingLookupLeaders, setLoadingLookupLeaders] = useState(false)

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

  async function handleSelectCoordinator(cedula) {
    const coordinator = coordinators.find((c) => c.personCedula === cedula)
    if (!coordinator) return
    setLookupCoordinator(coordinator)
    setLookupLeaders([])
    setLoadingLookupLeaders(true)
    try {
      const res = await api.get(`/leaders/by-coordinator/${cedula}`)
      setLookupLeaders(res.data)
    } finally {
      setLoadingLookupLeaders(false)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  if (viewingLeader) {
    return <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
  }

  const assignmentsByPedagogo = pedagogos.map((p) => ({
    pedagogo: p,
    assignments: assignments.filter((a) => a.pedagogoCedula === p.personCedula),
  }))
  const coordinatorSearchItems = coordinators.map((c) => ({ cedula: c.personCedula, name: fullName(c.person) }))

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-800">Pedagogía de Líderes</h2>
        <p className="text-sm text-gray-500">Vista de consulta — aquí solo se mira, no se puede asignar, marcar ni borrar nada.</p>
      </div>

      <PedagogoLocationsMap endpoint="/pedagogy/pedagogos-locations" title="Dónde están los Pedagogos ahora" />

      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-3">Pedagogos y qué coordinadores tienen asignados</p>
        {pedagogos.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía no hay ningún Pedagogo creado.</p>
        ) : (
          <div className="space-y-3">
            {assignmentsByPedagogo.map(({ pedagogo, assignments: pedagogoAssignments }) => (
              <div key={pedagogo.personCedula} className="border border-gray-200 rounded p-3">
                <p className="text-sm font-medium text-gray-800 mb-1">{fullName(pedagogo.person)}</p>
                {pedagogoAssignments.length === 0 ? (
                  <p className="text-xs text-gray-400">Sin coordinadores asignados</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {pedagogoAssignments.map((a) => (
                      <span key={a.id} className="text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded-full">
                        <PersonLink cedula={a.coordinatorCedula}>{fullName(a.coordinator?.person)}</PersonLink>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Consultar por Coordinador</p>
        <p className="text-xs text-gray-500 mb-3">Qué se le ha hecho a un Coordinador y a sus Líderes en Pedagogía.</p>

        {!lookupCoordinator ? (
          <PersonSearchList items={coordinatorSearchItems} onSelect={handleSelectCoordinator} placeholder="Buscar coordinador..." />
        ) : (
          <>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-medium text-gray-800">
                  Coordinador:{' '}
                  <PersonLink cedula={lookupCoordinator.personCedula}>{fullName(lookupCoordinator.person)}</PersonLink>
                </p>
              <button
                onClick={() => {
                  setLookupCoordinator(null)
                  setLookupLeaders([])
                }}
                className="text-xs text-purple-600 hover:underline"
              >
                Cambiar
              </button>
            </div>
            {loadingLookupLeaders ? (
              <p className="text-sm text-gray-500">Cargando...</p>
            ) : (
              <LeaderQueueList leaders={lookupLeaders} emptyMessage="Este coordinador no tiene líderes." onOpen={setViewingLeader} />
            )}
          </>
        )}
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-3">
          Marcados para eliminar {flagged.length > 0 && <span className="text-red-600">({flagged.length})</span>}
        </p>
        <LeaderQueueList leaders={flagged} emptyMessage="Nadie marcado por ahora." onOpen={setViewingLeader} />
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-3">
          Pendientes de volver a ver {revisit.length > 0 && <span className="text-yellow-700">({revisit.length})</span>}
        </p>
        <LeaderQueueList leaders={revisit} emptyMessage="Nadie pendiente por ahora." onOpen={setViewingLeader} />
      </div>
    </div>
  )
}

export default ViewerPedagogyPanel
