import { useState, useEffect, useRef, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate } from '../utils/pedagogyUtils.js'
import { StatusBadge, NoteHistoryList, CoordinatorFilter } from './pedagogyShared.jsx'
import PedagogyMap from './PedagogyMap.jsx'
import PedagogoLocationsMap from './PedagogoLocationsMap.jsx'
import PersonLink from './PersonLink.jsx'
import useUrlTab from '../hooks/useUrlTab.js'
import useActiveTabInView from '../hooks/useActiveTabInView.js'
import LeaderVisits from './LeaderVisits.jsx'
import { LEADER_PEDAGOGY_TABS } from '../utils/pedagogyTabs.js'
import { PedagogoAssignmentsList, LeaderList, CoordinatorPickList } from './pedagogyLists.jsx'
import { MultiLeaderPicker } from './AssignPickers.jsx'
import LeaderSuggestedTab from './LeaderSuggestedTab.jsx'

const GEOCODE_POLL_MS = 4_000

// Pestaña "Mapa": geocodificar las direcciones de los Líderes, y un botón
// para elegir qué ver — dónde está cada Pedagogo ahora mismo (según su
// último heartbeat con ubicación), o el mismo mapa de Líderes que ve el
// Pedagogo (con orden sugerido de visita).
function PedagogyLocationsTab({ coordinators, onOpenLeader }) {
  const [status, setStatus] = useState(null) // { total, geocoded, pending }
  const [starting, setStarting] = useState(false)
  const [mapView, setMapView] = useState('pedagogos') // 'pedagogos' | 'leaders'
  const [leaders, setLeaders] = useState([])
  const [loadingLeaders, setLoadingLeaders] = useState(true)
  const [selectedCoordinators, setSelectedCoordinators] = useState([]) // [] = todos

  const pollingRef = useRef(null)

  function toggleCoordinator(cedula) {
    setSelectedCoordinators((prev) => (prev.includes(cedula) ? prev.filter((c) => c !== cedula) : [...prev, cedula]))
  }

  function loadStatus(coordinatorCedulas) {
    const params = coordinatorCedulas.length > 0 ? { coordinatorCedulas: coordinatorCedulas.join(',') } : {}
    api.get('/pedagogy/geocode-status', { params }).then((res) => setStatus(res.data))
  }

  useEffect(() => {
    loadStatus(selectedCoordinators)
    return () => clearTimeout(pollingRef.current)
  }, [selectedCoordinators])

  // Mientras el job siga corriendo de verdad, seguimos preguntando cada pocos
  // segundos — así se ve avanzar sin que el Admin tenga que refrescar. OJO:
  // esto se basa en "running" (el estado real del proceso), no en "pending"
  // — si un intento anterior murió sin procesar nada, pending se queda alto
  // para siempre, pero eso no debe hacer que sigamos preguntando por gusto.
  useEffect(() => {
    if (!status || !status.running) return
    pollingRef.current = setTimeout(() => loadStatus(selectedCoordinators), GEOCODE_POLL_MS)
    return () => clearTimeout(pollingRef.current)
  }, [status, selectedCoordinators])

  async function handleStartGeocoding() {
    setStarting(true)
    try {
      await api.post('/pedagogy/geocode-leaders', { coordinatorCedulas: selectedCoordinators })
      loadStatus(selectedCoordinators)
    } finally {
      setStarting(false)
    }
  }

  // Los que ya se intentaron y no dieron coordenadas se quedan así para
  // siempre (para no martillar direcciones que de verdad no existen) — pero
  // si la falla fue nuestra (ej. la clave de Google mal configurada), hace
  // falta esto para poder reintentarlos a propósito.
  async function handleRetryFailed() {
    setStarting(true)
    try {
      await api.post('/pedagogy/geocode-retry-failed', { coordinatorCedulas: selectedCoordinators })
      await api.post('/pedagogy/geocode-leaders', { coordinatorCedulas: selectedCoordinators })
      loadStatus(selectedCoordinators)
    } finally {
      setStarting(false)
    }
  }

  // El mapa de líderes se pide solo cuando de verdad se está viendo esa
  // pestaña — no tiene caso pedirlo si el Admin solo quiere ver Pedagogos.
  useEffect(() => {
    if (mapView !== 'leaders') return
    // setLoadingLeaders(true) va diferido a un microtask (no directo en el
    // efecto) para no disparar un render de más en cada cambio de filtro.
    Promise.resolve().then(() => setLoadingLeaders(true))
    const params = selectedCoordinators.length > 0 ? { coordinatorCedulas: selectedCoordinators.join(',') } : {}
    api
      .get('/pedagogy/leaders-locations', { params })
      .then((res) => setLeaders(res.data))
      .finally(() => setLoadingLeaders(false))
  }, [mapView, selectedCoordinators])

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Ubicar Líderes en el mapa</p>
        <p className="text-xs text-gray-500 mb-3">
          Convierte la dirección registrada de cada Líder en un punto en el mapa (el que ve el Pedagogo en su propio
          panel).
        </p>

        {coordinators.length > 1 && (
          <div className="mb-3">
            <p className="text-xs text-gray-500 mb-1">Acotar a Coordinador (opcional)</p>
            <CoordinatorFilter
              options={coordinators.map((c) => ({ cedula: c.personCedula, name: fullName(c.person) }))}
              selected={selectedCoordinators}
              onToggle={toggleCoordinator}
              onClear={() => setSelectedCoordinators([])}
            />
          </div>
        )}

        {status && (
          <p className="text-sm text-gray-600 mb-3">
            <strong className="text-gray-800">{status.geocoded}</strong> de <strong className="text-gray-800">{status.total}</strong> líderes
            {selectedCoordinators.length > 0 ? ' de los Coordinadores elegidos ' : ' '}
            con dirección ya ubicados
            {status.running && <span className="text-purple-600"> — {status.pending} en camino...</span>}
            {!status.running && status.pending > 0 && (
              <span className="text-gray-400"> ({status.pending} sin intentar todavía)</span>
            )}
          </p>
        )}

        {status && !status.running && status.failed > 0 && (
          <p className="text-sm text-amber-700 bg-amber-50 rounded p-2 mb-3">
            {status.failed} dirección{status.failed !== 1 ? 'es' : ''} no se {status.failed !== 1 ? 'pudieron' : 'pudo'} ubicar en un intento anterior
            (puede haber sido un problema pasajero, no necesariamente la dirección).{' '}
            <button onClick={handleRetryFailed} disabled={starting} className="underline font-medium disabled:opacity-50">
              Reintentar
            </button>
          </p>
        )}

        <button
          onClick={handleStartGeocoding}
          disabled={starting || status?.running}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {status?.running ? 'Ubicando...' : starting ? 'Arrancando...' : 'Geocodificar direcciones nuevas'}
        </button>
      </div>

      <div className="flex gap-1 bg-gray-200 rounded-lg p-1 w-fit">
        <button
          onClick={() => setMapView('pedagogos')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            mapView === 'pedagogos' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Ver Pedagogos
        </button>
        <button
          onClick={() => setMapView('leaders')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            mapView === 'leaders' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Ver Líderes
        </button>
      </div>

      {mapView === 'pedagogos' && <PedagogoLocationsMap endpoint="/pedagogy/pedagogos-locations" />}

      {mapView === 'leaders' &&
        (loadingLeaders ? (
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Cargando...</p>
          </div>
        ) : (
          <PedagogyMap leaders={leaders} onOpenLeader={onOpenLeader} useMyLocation={false} showSuggestedOrder={false} />
        ))}
    </div>
  )
}

// El detalle de un líder (sus datos + su historial de notas) se ve igual sin
// importar desde dónde se llegó — buscando un Coordinador, o desde las colas
// de "marcados"/"pendientes" — así que es una sola vista compartida entre las 3.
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

// Panel de Admin para Pedagogía: a quién le asignas qué Coordinadores, las
// dos colas que salen de las notas de campo — líderes marcados para eliminar
// (nunca se borran solos, quedan aquí para que decidas en Configuración) y
// líderes pendientes de una segunda visita — y una consulta libre por
// Coordinador, para ver qué se le ha hecho a él y a sus Líderes.
//
// canApplyCorrections: solo el Admin ve y aplica Correcciones (el backend las
// tiene solo para admin). Antes el panel las pedía también para el Supervisor:
// el servidor respondía 403 y la pantalla se quedaba en "Cargando...".
function PedagogyAdminPanel({ canApplyCorrections = true }) {
  const [urlTab, setTab] = useUrlTab('vista', LEADER_PEDAGOGY_TABS, 'assignments')
  const tab = urlTab === 'corrections' && !canApplyCorrections ? 'assignments' : urlTab
  const tabRowRef = useActiveTabInView(tab)
  const [viewingLeader, setViewingLeader] = useState(null)

  const [pedagogos, setPedagogos] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [assignments, setAssignments] = useState([])
  const [selectedPedagogo, setSelectedPedagogo] = useState('')
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [assigning, setAssigning] = useState(false)
  // Además de Coordinadores completos: líderes sueltos de cualquier coordinador
  const [assignMode, setAssignMode] = useState('coordinator') // 'coordinator' | 'leaders'
  const [leaderAssignments, setLeaderAssignments] = useState([])
  const [allLeaders, setAllLeaders] = useState(null) // se piden al abrir "Líderes sueltos"
  const [selectedLeaders, setSelectedLeaders] = useState([])
  const [leaderNotice, setLeaderNotice] = useState('')
  const [downloadingRoster, setDownloadingRoster] = useState(false)
  const [rosterFilter, setRosterFilter] = useState('todos')

  const [flagged, setFlagged] = useState([])
  const [revisit, setRevisit] = useState([])
  const [loading, setLoading] = useState(true)

  const [corrections, setCorrections] = useState([])
  const [selectedCorrections, setSelectedCorrections] = useState(new Set())
  const [applyingCorrections, setApplyingCorrections] = useState(false)

  const [lookupCoordinator, setLookupCoordinator] = useState(null)
  const [lookupLeaders, setLookupLeaders] = useState([])
  const [loadingLookupLeaders, setLoadingLookupLeaders] = useState(false)

  // Un cambio en otra sub-pestaña (ej. una nota nueva desde "Consultar por
  // Coordinador") puede sacar o meter a alguien de estas dos colas — como
  // Pedagogía entera se queda montada al cambiar de sub-pestaña (no se
  // recarga toda la página), sin este refresco quedaban desactualizadas
  // hasta recargar a mano.
  function selectTab(nextTab) {
    setTab(nextTab)
    setViewingLeader(null)
    if (nextTab === 'flagged') api.get('/pedagogy/flagged').then((res) => setFlagged(res.data))
    if (nextTab === 'revisit') api.get('/pedagogy/revisit').then((res) => setRevisit(res.data))
    if (nextTab === 'corrections' && canApplyCorrections) {
      api.get('/pedagogy/corrections/pending').then((res) => {
        setCorrections(res.data)
        setSelectedCorrections(new Set(correctionKeys(res.data)))
      })
    }
  }

  // Todas las correcciones marcadas, de entrada — el Admin desmarca las que
  // no quiere aplicar, en vez de tener que marcar una por una.
  function correctionKeys(list) {
    const keys = []
    for (const c of list) {
      if (c.addressCorrection) keys.push(`${c.noteId}-address`)
      if (c.phoneCorrection) keys.push(`${c.noteId}-phone`)
    }
    return keys
  }

  function toggleCorrection(key) {
    setSelectedCorrections((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function handleApplyCorrections() {
    const items = [...selectedCorrections].map((key) => {
      const [noteId, field] = key.split('-')
      return { noteId: Number(noteId), field }
    })
    if (items.length === 0) return
    if (!confirm(`¿Aplicar ${items.length} corrección(es) a la base de datos? Esto actualiza la dirección/teléfono real del líder.`)) return

    setApplyingCorrections(true)
    try {
      const res = await api.post('/pedagogy/corrections/apply', { items })
      alert(`Listo. Se aplicaron ${res.data.applied} corrección(es).`)
      const refreshed = await api.get('/pedagogy/corrections/pending')
      setCorrections(refreshed.data)
      setSelectedCorrections(new Set(correctionKeys(refreshed.data)))
    } catch (err) {
      alert(err.response?.data?.message || 'Error al aplicar las correcciones')
    } finally {
      setApplyingCorrections(false)
    }
  }

  async function handleExportCorrections() {
    const rows = []
    for (const c of corrections) {
      if (c.addressCorrection) {
        rows.push({
          Líder: c.leaderName,
          Cédula: c.leaderCedula,
          Coordinador: c.coordinatorName,
          Campo: 'Dirección',
          Anterior: c.addressCorrection.previous || '—',
          Sugerido: c.addressCorrection.suggested,
          'Reportado por': c.reportedBy,
          Fecha: formatDate(c.createdAt),
        })
      }
      if (c.phoneCorrection) {
        rows.push({
          Líder: c.leaderName,
          Cédula: c.leaderCedula,
          Coordinador: c.coordinatorName,
          Campo: 'Teléfono',
          Anterior: c.phoneCorrection.previous || '—',
          Sugerido: c.phoneCorrection.suggested,
          'Reportado por': c.reportedBy,
          Fecha: formatDate(c.createdAt),
        })
      }
    }
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(rows, 'Correcciones', `correcciones-pedagogia-${todayStamp()}.xlsx`)
  }

  useEffect(() => {
    Promise.all([
      api.get('/pedagogy/pedagogos'),
      api.get('/coordinators'),
      api.get('/pedagogy/assignments'),
      api.get('/pedagogy/flagged'),
      api.get('/pedagogy/revisit'),
      // Si falla (o no corresponde a este rol), el resto del panel carga igual.
      canApplyCorrections ? api.get('/pedagogy/corrections/pending').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      api.get('/pedagogy/leader-assignments').catch(() => ({ data: [] })),
    ]).then(([pedagogosRes, coordsRes, assignmentsRes, flaggedRes, revisitRes, correctionsRes, leaderAssignmentsRes]) => {
      setPedagogos(pedagogosRes.data)
      setCoordinators(coordsRes.data)
      setAssignments(assignmentsRes.data)
      setLeaderAssignments(leaderAssignmentsRes.data)
      setFlagged(flaggedRes.data)
      setRevisit(revisitRes.data)
      setCorrections(correctionsRes.data)
      setSelectedCorrections(new Set(correctionKeys(correctionsRes.data)))
      setLoading(false)
    })
  }, [canApplyCorrections])

  async function handleSelectLookupCoordinator(coordinator) {
    setLookupCoordinator(coordinator)
    setLookupLeaders([])
    setLoadingLookupLeaders(true)
    try {
      const res = await api.get(`/leaders/by-coordinator/${coordinator.personCedula}`)
      setLookupLeaders(res.data)
    } finally {
      setLoadingLookupLeaders(false)
    }
  }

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

  function chooseAssignMode(mode) {
    setAssignMode(mode)
    setLeaderNotice('')
    if (mode === 'leaders' && allLeaders === null) {
      api
        .get('/leaders')
        .then((res) => setAllLeaders(res.data))
        .catch(() => setAllLeaders([]))
    }
  }

  // Para el pedagogo elegido: a quién ya ve (suelto o por su coordinador)
  const unavailableLeaders = useMemo(() => {
    if (!selectedPedagogo || !allLeaders) return {}
    const coordinatorSet = new Set(assignments.filter((a) => a.pedagogoCedula === selectedPedagogo).map((a) => a.coordinatorCedula))
    const out = {}
    for (const a of leaderAssignments) if (a.pedagogoCedula === selectedPedagogo) out[a.leaderCedula] = 'ya lo tiene'
    for (const l of allLeaders) if (coordinatorSet.has(l.coordinatorCedula)) out[l.personCedula] = 'ya tiene a su coordinador'
    return out
  }, [selectedPedagogo, allLeaders, assignments, leaderAssignments])

  async function handleAssignLeaders() {
    if (!selectedPedagogo || selectedLeaders.length === 0) return
    setAssigning(true)
    setLeaderNotice('')
    try {
      const { data } = await api.post('/pedagogy/leader-assignments', { pedagogoCedula: selectedPedagogo, leaderCedulas: selectedLeaders })
      const res = await api.get('/pedagogy/leader-assignments')
      setLeaderAssignments(res.data)
      setSelectedLeaders([])
      setLeaderNotice(
        `Se asignaron ${data.assigned} líder(es).` + (data.skipped > 0 ? ` ${data.skipped} no, porque el pedagogo ya los tenía.` : ''),
      )
    } catch (err) {
      alert(err.response?.data?.message || 'Error al asignar')
    } finally {
      setAssigning(false)
    }
  }

  async function handleUnassignLeader(id) {
    await api.delete(`/pedagogy/leader-assignments/${id}`)
    setLeaderAssignments((prev) => prev.filter((a) => a.id !== id))
  }

  // Roster descargable: una hoja/página por Pedagogo, con los líderes que le
  // tocaron y el contacto de su Coordinador por si hace falta ubicarlo.
  // rosterFilter = 'todos', o la cédula de un Pedagogo puntual.
  async function handleDownloadRoster(format) {
    setDownloadingRoster(true)
    try {
      const { data: roster } = await api.get('/pedagogy/assignments/roster')
      const pedagogosToInclude = rosterFilter === 'todos' ? pedagogos : pedagogos.filter((p) => p.personCedula === rosterFilter)
      const groups = pedagogosToInclude.map((p) => {
        const rows = roster
          .filter((r) => r.pedagogoCedula === p.personCedula)
          .map((r) => ({
            Líder: r.leaderName,
            Cédula: r.leaderCedula,
            Teléfono: r.leaderPhone || '—',
            Email: r.leaderEmail || '—',
            Dirección: r.leaderAddress || '—',
            Coordinador: r.coordinatorName,
            'Tel. Coordinador': r.coordinatorPhone || '—',
          }))
        return {
          sheetName: fullName(p.person),
          sectionTitle: `Pedagogo: ${fullName(p.person)} (${p.username})`,
          rows,
        }
      })

      const suffix = rosterFilter === 'todos' ? 'por-pedagogo' : pedagogosToInclude[0]?.username || 'pedagogo'
      if (format === 'excel') {
        const { exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
        exportGroupedToExcel(groups, `lideres-${suffix}-${todayStamp()}.xlsx`)
      } else {
        const { exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
        const title = rosterFilter === 'todos' ? 'Líderes por Pedagogo' : `Líderes de ${fullName(pedagogosToInclude[0]?.person)}`
        exportGroupedToPdf(title, groups, `lideres-${suffix}-${todayStamp()}.pdf`)
      }
    } catch {
      alert('Error al generar el archivo')
    } finally {
      setDownloadingRoster(false)
    }
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const correctionItemCount = corrections.reduce((sum, c) => sum + (c.addressCorrection ? 1 : 0) + (c.phoneCorrection ? 1 : 0), 0)

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-4">Pedagogía de Líderes</h2>

      <div ref={tabRowRef} className="flex gap-1 mb-4 bg-gray-200 rounded-lg p-1 w-fit max-w-full overflow-x-auto [&>button]:shrink-0 [&>button]:whitespace-nowrap">
        <button
          data-active={tab === 'assignments'}
          onClick={() => selectTab('assignments')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'assignments' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Asignaciones
        </button>
        <button
          data-active={tab === 'suggested'}
          onClick={() => selectTab('suggested')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'suggested' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Sugerido
        </button>
        <button
          data-active={tab === 'visits'}
          onClick={() => selectTab('visits')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'visits' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Visitas
        </button>
        <button
          data-active={tab === 'lookup'}
          onClick={() => selectTab('lookup')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'lookup' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Consultar por Coordinador
        </button>
        <button
          data-active={tab === 'map'}
          onClick={() => selectTab('map')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'map' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Mapa
        </button>
        <button
          data-active={tab === 'flagged'}
          onClick={() => selectTab('flagged')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'flagged' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Marcados para eliminar {flagged.length > 0 && <span className="text-red-600">({flagged.length})</span>}
        </button>
        <button
          data-active={tab === 'revisit'}
          onClick={() => selectTab('revisit')}
          className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
            tab === 'revisit' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Pendientes por volver a ver {revisit.length > 0 && <span className="text-yellow-600">({revisit.length})</span>}
        </button>
        {canApplyCorrections && (
          <button
            data-active={tab === 'corrections'}
          onClick={() => selectTab('corrections')}
            className={`text-sm px-4 py-1.5 rounded-md transition-colors ${
              tab === 'corrections' ? 'bg-white text-gray-800 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Correcciones {correctionItemCount > 0 && <span className="text-orange-600">({correctionItemCount})</span>}
          </button>
        )}
      </div>

      {tab === 'assignments' && (
        <div className="bg-white rounded-lg shadow p-4">
          <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
            <p className="text-xs text-gray-500 max-w-md">
              Cada Pedagogo solo ve y puede evaluar a los Líderes que le asignes aquí: Coordinadores completos, o líderes sueltos de
              cualquier coordinador.
              {pedagogos.length === 0 && ' Todavía no has creado ningún Pedagogo — hazlo en el panel de Credenciales.'}
            </p>
            {assignments.length + leaderAssignments.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="text-xs text-gray-500 block mb-1">Descargar líderes de...</label>
                  <select
                    value={rosterFilter}
                    onChange={(e) => setRosterFilter(e.target.value)}
                    className="border border-gray-300 rounded px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="todos">Todos los Pedagogos</option>
                    {pedagogos.map((p) => (
                      <option key={p.personCedula} value={p.personCedula}>
                        {fullName(p.person)}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={() => handleDownloadRoster('excel')}
                  disabled={downloadingRoster}
                  className="text-xs bg-green-600 text-white px-3 py-1.5 rounded hover:bg-green-700 disabled:opacity-50 whitespace-nowrap"
                >
                  Excel
                </button>
                <button
                  onClick={() => handleDownloadRoster('pdf')}
                  disabled={downloadingRoster}
                  className="text-xs bg-red-600 text-white px-3 py-1.5 rounded hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                >
                  PDF
                </button>
              </div>
            )}
          </div>

          {pedagogos.length > 0 && (
            <div className="flex text-xs rounded-full border border-gray-300 overflow-hidden w-fit mb-3">
              {[
                ['coordinator', 'Coordinador completo'],
                ['leaders', 'Líderes sueltos'],
              ].map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => chooseAssignMode(mode)}
                  className={`px-3 py-1 ${assignMode === mode ? 'bg-purple-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {pedagogos.length > 0 && assignMode === 'leaders' && (
            <div className="border border-gray-200 rounded-lg p-3 mb-4 space-y-3">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Pedagogo</label>
                <select
                  value={selectedPedagogo}
                  onChange={(e) => setSelectedPedagogo(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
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
                <label className="text-xs text-gray-500 block mb-1">Líderes (de cualquier coordinador)</label>
                {allLeaders === null ? (
                  <p className="text-sm text-gray-400">Cargando líderes...</p>
                ) : (
                  <MultiLeaderPicker
                    leaders={allLeaders}
                    value={selectedLeaders}
                    onChange={setSelectedLeaders}
                    unavailable={unavailableLeaders}
                  />
                )}
              </div>
              {leaderNotice && <p className="text-sm text-green-700">{leaderNotice}</p>}
              <button
                onClick={handleAssignLeaders}
                disabled={!selectedPedagogo || selectedLeaders.length === 0 || assigning}
                className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {assigning ? 'Asignando...' : `Asignar ${selectedLeaders.length || ''} líder(es)`}
              </button>
            </div>
          )}

          {pedagogos.length > 0 && assignMode === 'coordinator' && (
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

          <PedagogoAssignmentsList
            pedagogos={pedagogos}
            assignments={assignments}
            leaderAssignments={leaderAssignments}
            onUnassign={handleUnassign}
            onUnassignLeader={handleUnassignLeader}
            showUsername
          />
        </div>
      )}

      {tab === 'suggested' && (
        <LeaderSuggestedTab
          pedagogos={pedagogos}
          canAssign
          onAssigned={() => api.get('/pedagogy/leader-assignments').then((res) => setLeaderAssignments(res.data))}
        />
      )}

      {tab === 'map' && (
        viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <PedagogyLocationsTab coordinators={coordinators} onOpenLeader={setViewingLeader} />
        )
      )}

      {tab === 'lookup' && (
        viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-xs text-gray-500 mb-3">
              Busca un Coordinador para ver qué se le ha hecho a él y a sus Líderes en Pedagogía.
            </p>

            {!lookupCoordinator ? (
              <CoordinatorPickList coordinators={coordinators} onPick={handleSelectLookupCoordinator} />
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
                  <LeaderList leaders={lookupLeaders} emptyMessage="Este coordinador no tiene líderes." onOpen={setViewingLeader} withStatus />
                )}
              </>
            )}
          </div>
        )
      )}

      {tab === 'visits' &&
        (viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <LeaderVisits
            onOpen={setViewingLeader}
            intro="Todas las visitas de los Pedagogos a los Líderes. Filtra por estado, pedagogo, grupo, coordinador o fechas, y descarga lo que ves en Excel."
          />
        ))}

      {tab === 'flagged' &&
        (viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <LeaderVisits
            lockedStatus="flagged"
            onOpen={setViewingLeader}
            excelName="lideres-marcados-eliminar"
            intro="Líderes cuya última visita fue «Marcar para eliminar», con el Pedagogo que los marcó. No se borró nada automáticamente: si decides eliminarlos, hazlo desde Configuración."
          />
        ))}

      {tab === 'revisit' &&
        (viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <LeaderVisits
            lockedStatus="revisit"
            onOpen={setViewingLeader}
            excelName="lideres-volver-a-ver"
            intro="Líderes cuya última visita quedó en «Volver a ver», con el Pedagogo que los vio."
          />
        ))}

      {tab === 'corrections' && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500 mb-3">
            Direcciones y teléfonos que un Pedagogo corrigió en una visita de campo — revisa y decide cuáles aplicar a la base real.
          </p>

          {corrections.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <button onClick={handleExportCorrections} className="text-xs text-purple-600 hover:underline">
                Ver Excel
              </button>
              <button
                onClick={handleApplyCorrections}
                disabled={selectedCorrections.size === 0 || applyingCorrections}
                className="text-xs bg-orange-600 text-white px-3 py-1.5 rounded hover:bg-orange-700 disabled:opacity-50"
              >
                {applyingCorrections ? 'Aplicando...' : `Aplicar seleccionadas a la base (${selectedCorrections.size})`}
              </button>
            </div>
          )}

          {corrections.length === 0 ? (
            <p className="text-sm text-gray-400">No hay correcciones pendientes por ahora.</p>
          ) : (
            <div className="space-y-2">
              {corrections.map((c) => (
                <div key={c.noteId} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-medium text-gray-800">{c.leaderName}</p>
                    <p className="text-xs text-gray-400">{formatDate(c.createdAt)}</p>
                  </div>
                  <p className="text-xs text-gray-500 mb-2">
                    CC {c.leaderCedula} — Coordinador: {c.coordinatorName} — Reportó: {c.reportedBy}
                  </p>

                  {c.addressCorrection && (
                    <label className="flex items-start gap-2 text-sm bg-orange-50 border border-orange-200 rounded p-2 mb-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCorrections.has(`${c.noteId}-address`)}
                        onChange={() => toggleCorrection(`${c.noteId}-address`)}
                        className="accent-orange-600 mt-0.5"
                      />
                      <span>
                        <span className="font-medium text-orange-800">Dirección</span> —{' '}
                        <span className="text-gray-500 line-through">{c.addressCorrection.previous || 'Sin registrar'}</span>{' '}
                        → <span className="text-gray-800 font-medium">{c.addressCorrection.suggested}</span>
                      </span>
                    </label>
                  )}

                  {c.phoneCorrection && (
                    <label className="flex items-start gap-2 text-sm bg-orange-50 border border-orange-200 rounded p-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCorrections.has(`${c.noteId}-phone`)}
                        onChange={() => toggleCorrection(`${c.noteId}-phone`)}
                        className="accent-orange-600 mt-0.5"
                      />
                      <span>
                        <span className="font-medium text-orange-800">Teléfono</span> —{' '}
                        <span className="text-gray-500 line-through">{c.phoneCorrection.previous || 'Sin registrar'}</span>{' '}
                        → <span className="text-gray-800 font-medium">{c.phoneCorrection.suggested}</span>
                      </span>
                    </label>
                  )}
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
