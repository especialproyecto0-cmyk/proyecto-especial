import { useState, useEffect, useRef } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate } from '../utils/pedagogyUtils.js'
import { StatusBadge, NoteHistoryList, CoordinatorFilter } from './pedagogyShared.jsx'
import PedagogyMap from './PedagogyMap.jsx'
import PedagogoLocationsMap from './PedagogoLocationsMap.jsx'
import PersonLink from './PersonLink.jsx'
import useUrlTab from '../hooks/useUrlTab.js'
import PillTabs from './PillTabs.jsx'
import LeaderVisits from './LeaderVisits.jsx'
import { LEADER_PEDAGOGY_TABS } from '../utils/pedagogyTabs.js'
import { LeaderList, CoordinatorPickList } from './pedagogyLists.jsx'
import LeaderAssignmentsTab from './LeaderAssignmentsTab.jsx'
import LeaderSuggestedTab from './LeaderSuggestedTab.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { failedSummary } from '../utils/geocodeRetry.js'
import PedagogoViewsCard from './PedagogoViewsCard.jsx'
import MapPointSheet from './MapPointSheet.jsx'
import { searchUrl } from '../utils/walkDistance.js'
import { isApproximate } from '../utils/pedagogyUtils.js'
import { titleCaseName } from '../utils/homeSummary.js'

const GEOCODE_POLL_MS = 4_000

// Pestaña "Mapa": geocodificar las direcciones de los Líderes, y un botón
// para elegir qué ver — dónde está cada Pedagogo ahora mismo (según su
// último heartbeat con ubicación), o el mismo mapa de Líderes que ve el
// Pedagogo (con orden sugerido de visita).
// canPlace: el Admin pone a mano en el mapa la casa de un líder que Google no ubicó exacta (punto 81)
function PedagogyLocationsTab({ coordinators, onOpenLeader, canPlace = false }) {
  const [status, setStatus] = useState(null) // { total, geocoded, pending }
  const [starting, setStarting] = useState(false)
  const [mapView, setMapView] = useState('pedagogos') // 'pedagogos' | 'leaders'
  const [leaders, setLeaders] = useState([])
  const [placing, setPlacing] = useState(null)
  const [leadersVersion, setLeadersVersion] = useState(0)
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
    } catch (err) {
      // Ej.: el Super Admin apagó Google para la campaña (hallazgo n.º 22)
      showError('No se pudieron ubicar los líderes', err)
    } finally {
      loadStatus(selectedCoordinators)
      setStarting(false)
    }
  }

  // Los que ya se intentaron y Google no encontró se quedan así (para no
  // martillar direcciones que de verdad no existen). «Reintentar» los vuelve
  // a pedir, pero solo los de hace más de un día y menos de 3 veces: cada
  // intento se paga (hallazgo n.º 23, ver failedSummary).
  async function handleRetryFailed() {
    setStarting(true)
    try {
      await api.post('/pedagogy/geocode-retry-failed', { coordinatorCedulas: selectedCoordinators })
      await api.post('/pedagogy/geocode-leaders', { coordinatorCedulas: selectedCoordinators })
    } catch (err) {
      showError('No se pudieron reintentar las direcciones', err)
    } finally {
      loadStatus(selectedCoordinators)
      setStarting(false)
    }
  }
  const failedInfo = failedSummary(status)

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
  }, [mapView, selectedCoordinators, leadersVersion])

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

        {/* La última corrida se detuvo (clave o cupo de Google): lo que faltaba quedó pendiente */}
        {status?.problem && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2 mb-3">
            {status.problem}
          </p>
        )}

        {/* El Super Admin apagó Google para la campaña: no se ubica nada (hallazgo n.º 22) */}
        {status?.googleOff && (
          <p role="status" className="text-sm text-gray-700 bg-gray-100 rounded p-2 mb-3">
            El Super Admin tiene apagado Google Maps para esta campaña: por ahora no se pueden ubicar las direcciones.
          </p>
        )}

        {status && !status.running && failedInfo.failed > 0 && (
          <p className="text-sm text-amber-700 bg-amber-50 rounded p-2 mb-3">
            {failedInfo.failed === 1
              ? '1 dirección que Google no encontró. Si la corriges, se vuelve a intentar sola al ubicar.'
              : `${failedInfo.failed} direcciones que Google no encontró. Si las corriges, se vuelven a intentar solas al ubicar.`}
            {failedInfo.notes.map((note) => ` ${note}`).join('')}
            {failedInfo.retryable > 0 && !status.googleOff && (
              <>
                {' '}
                <button onClick={handleRetryFailed} disabled={starting} className="underline font-medium disabled:opacity-50">
                  {failedInfo.retryLabel}
                </button>
              </>
            )}
          </p>
        )}

        <button
          onClick={handleStartGeocoding}
          disabled={starting || status?.running || status?.googleOff}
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
          <PedagogyMap
            leaders={leaders}
            onOpenLeader={onOpenLeader}
            useMyLocation={false}
            showSuggestedOrder={false}
            onPlace={canPlace ? setPlacing : null}
          />
        ))}

      {placing && (
        <MapPointSheet
          title="Poner la casa en el mapa"
          subtitle={`${fullName(placing.person)} · ${placing.person.address ?? ''}`}
          start={placing.person.lat != null ? { lat: placing.person.lat, lng: placing.person.lng } : null}
          approximate={isApproximate(placing.person)}
          help="Busca la casa en el mapa (acerca con + y arrastra) y toca justo donde queda."
          note="El punto queda fijo para este líder. Si después le cambian la dirección, se vuelve a ubicar con Google."
          saveLabel="Guardar el punto"
          address={[placing.person.address, placing.person.neighborhood, placing.person.municipality].filter(Boolean).join(' · ') || null}
          search={placing.person.address ? searchUrl([placing.searchAddress ?? placing.person.address, placing.person.municipality, 'Colombia']) : null}
          onClose={() => setPlacing(null)}
          onSave={async (point) => {
            await api.patch(`/pedagogy/leaders/${encodeURIComponent(placing.personCedula)}/home`, point)
            setPlacing(null)
            showSuccess('Queda puesta en el mapa: así la ven los pedagogos.', 'Listo')
            setLeadersVersion((v) => v + 1)
          }}
        />
      )}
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
          {titleCaseName(fullName(leader.person))}
        </PersonLink>
        <StatusBadge status={leader.pedagogyStatus} />
      </div>
      <p className="text-xs text-gray-500 mb-4">
        CC {leader.personCedula} — Coordinador:{' '}
        <PersonLink cedula={leader.coordinatorCedula}>{titleCaseName(fullName(leader.coordinator?.person))}</PersonLink>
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
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [urlTab, setTab] = useUrlTab('vista', LEADER_PEDAGOGY_TABS, 'assignments')
  const tab = urlTab === 'corrections' && !canApplyCorrections ? 'assignments' : urlTab
  const [viewingLeader, setViewingLeader] = useState(null)

  const [pedagogos, setPedagogos] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [assignments, setAssignments] = useState([])
  const [leaderAssignments, setLeaderAssignments] = useState([])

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
    const ok = await confirm({
      title: `¿Aplicar ${items.length} corrección(es) a la base de datos?`,
      message: 'Esto actualiza la dirección o el teléfono reales del líder.',
      confirmLabel: 'Aplicar',
    })
    if (!ok) return

    setApplyingCorrections(true)
    try {
      const res = await api.post('/pedagogy/corrections/apply', { items })
      showSuccess(`Se aplicaron ${res.data.applied} corrección(es).`)
      const refreshed = await api.get('/pedagogy/corrections/pending')
      setCorrections(refreshed.data)
      setSelectedCorrections(new Set(correctionKeys(refreshed.data)))
    } catch (err) {
      showError('No se pudieron aplicar las correcciones', err)
    } finally {
      setApplyingCorrections(false)
    }
  }

  // "No vive aquí" / "no sé el número": no hay nada que aplicar — cuando ya
  // se averiguó (o se decidió qué hacer con ese líder), se marca resuelto y
  // deja de salir. field: 'address' | 'phone'.
  async function handleResolveUnknown(noteId, field) {
    try {
      await api.post(`/pedagogy/corrections/${noteId}/resolve`, { field })
      const refreshed = await api.get('/pedagogy/corrections/pending')
      setCorrections(refreshed.data)
      setSelectedCorrections(new Set(correctionKeys(refreshed.data)))
    } catch (err) {
      showError('No se pudo marcar como resuelto', err)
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
          Anterior: [c.addressCorrection.previous || '—', c.addressCorrection.previousNeighborhood].filter(Boolean).join(' · Barrio '),
          Sugerido: [c.addressCorrection.suggested, c.addressCorrection.suggestedNeighborhood].filter(Boolean).join(' · Barrio '),
          'Reportado por': c.reportedBy,
          Fecha: formatDate(c.createdAt),
        })
      }
      if (c.addressUnknown) {
        rows.push({
          Líder: c.leaderName,
          Cédula: c.leaderCedula,
          Coordinador: c.coordinatorName,
          Campo: 'Dirección — no vive ahí',
          Anterior: [c.addressUnknown.address || '—', c.addressUnknown.neighborhood].filter(Boolean).join(' · Barrio '),
          Sugerido: 'No se sabe la nueva',
          Observación: c.observation || '',
          'Tel. líder': c.leaderPhone || '',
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
      if (c.phoneUnknown) {
        rows.push({
          Líder: c.leaderName,
          Cédula: c.leaderCedula,
          Coordinador: c.coordinatorName,
          Campo: 'Teléfono — no se sabe el correcto',
          Anterior: c.phoneUnknown.phone || '—',
          Sugerido: 'No se sabe el correcto',
          Observación: c.observation || '',
          'Dirección líder': [c.phoneUnknown.address, c.phoneUnknown.neighborhood].filter(Boolean).join(' · Barrio '),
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

  // Después de asignar o quitar en Asignaciones (y del Sugerido)
  async function reloadAssignments() {
    const [byCoordinator, loose] = await Promise.all([api.get('/pedagogy/assignments'), api.get('/pedagogy/leader-assignments')])
    setAssignments(byCoordinator.data)
    setLeaderAssignments(loose.data)
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const correctionItemCount = corrections.reduce(
    (sum, c) => sum + (c.addressCorrection ? 1 : 0) + (c.addressUnknown ? 1 : 0) + (c.phoneCorrection ? 1 : 0) + (c.phoneUnknown ? 1 : 0),
    0,
  )

  return (
    <div>
      {confirmDialog}
      <PillTabs
        tabs={[
          { id: 'assignments', label: 'Asignaciones' },
          { id: 'suggested', label: 'Sugerido' },
          { id: 'visits', label: 'Visitas' },
          { id: 'lookup', label: 'Consultar por Coordinador' },
          { id: 'map', label: 'Mapa' },
          { id: 'flagged', label: 'Marcados para eliminar', count: flagged.length, countClass: 'text-bad' },
          { id: 'revisit', label: 'Pendientes por volver a ver', count: revisit.length, countClass: 'text-warn' },
          ...(canApplyCorrections
            ? [{ id: 'corrections', label: 'Correcciones', count: correctionItemCount, countClass: 'text-warn' }]
            : []),
        ]}
        active={tab}
        onSelect={selectTab}
      />

      {tab === 'assignments' && (
        <LeaderAssignmentsTab
          pedagogos={pedagogos}
          coordinators={coordinators}
          assignments={assignments}
          leaderAssignments={leaderAssignments}
          onChanged={reloadAssignments}
        />
      )}
      {/* Qué ve cada pedagogo en su celular: Visitas, Actividades o las dos (punto 64; solo el Admin) */}
      {tab === 'assignments' && canApplyCorrections && <PedagogoViewsCard />}

      {tab === 'suggested' && (
        <LeaderSuggestedTab
          pedagogos={pedagogos}
          canAssign
          onAssigned={reloadAssignments}
        />
      )}

      {tab === 'map' && (
        viewingLeader ? (
          <LeaderNotesView leader={viewingLeader} onBack={() => setViewingLeader(null)} />
        ) : (
          <PedagogyLocationsTab coordinators={coordinators} onOpenLeader={setViewingLeader} canPlace={canApplyCorrections} />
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
                  <PersonLink cedula={lookupCoordinator.personCedula}>{titleCaseName(fullName(lookupCoordinator.person))}</PersonLink>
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
            Direcciones y teléfonos que un Pedagogo corrigió en una visita de campo — revisa y decide cuáles aplicar a la base real. Los
            «no vive ahí» y «no se sabe el teléfono» no traen el dato nuevo: averígualo y márcalo «Ya lo resolví».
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
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <p className="text-sm font-medium text-gray-800 min-w-0">{titleCaseName(c.leaderName)}</p>
                    <p className="text-xs text-gray-400 text-right">{formatDate(c.createdAt)}</p>
                  </div>
                  <p className="text-xs text-gray-500 mb-2">
                    CC {c.leaderCedula} — Coordinador: {titleCaseName(c.coordinatorName)} — Reportó: {c.reportedBy}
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
                        <span className="text-gray-500 line-through">
                          {c.addressCorrection.previous || 'Sin registrar'}
                          {c.addressCorrection.previousNeighborhood && ` · Barrio ${c.addressCorrection.previousNeighborhood}`}
                        </span>{' '}
                        →{' '}
                        <span className="text-gray-800 font-medium">
                          {c.addressCorrection.suggested}
                          {c.addressCorrection.suggestedNeighborhood && ` · Barrio ${c.addressCorrection.suggestedNeighborhood}`}
                        </span>
                      </span>
                    </label>
                  )}

                  {c.addressUnknown && (
                    <div className="text-sm bg-red-50 border border-red-200 rounded p-2 mb-1.5">
                      <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <p>
                            <span className="font-medium text-red-800">Dirección — no vive ahí</span>{' '}
                            <span className="text-gray-600">(el pedagogo no sabe la nueva)</span>
                          </p>
                          <p className="text-xs text-gray-600 mt-0.5">
                            Registrada: {c.addressUnknown.address || 'Sin registrar'}
                            {c.addressUnknown.neighborhood && ` · Barrio ${c.addressUnknown.neighborhood}`}
                            {c.leaderPhone && ` · Tel. ${c.leaderPhone}`}
                          </p>
                          {c.observation && <p className="text-xs text-gray-800 mt-1">«{c.observation}»</p>}
                          <p className="text-xs text-gray-500 mt-1">Si le corriges la dirección en su ficha, este aviso se quita solo.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResolveUnknown(c.noteId, 'address')}
                          className="shrink-0 text-xs border border-red-300 text-red-700 px-3 py-1.5 rounded hover:bg-red-100"
                        >
                          Ya lo resolví
                        </button>
                      </div>
                    </div>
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

                  {c.phoneUnknown && (
                    <div className="text-sm bg-red-50 border border-red-200 rounded p-2 mt-1.5">
                      <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <p>
                            <span className="font-medium text-red-800">Teléfono — no se sabe el correcto</span>{' '}
                            <span className="text-gray-600">(el pedagogo no lo sabe)</span>
                          </p>
                          <p className="text-xs text-gray-600 mt-0.5">
                            Registrado: {c.phoneUnknown.phone || 'Sin registrar'}
                            {c.phoneUnknown.address && ` · Dirección: ${c.phoneUnknown.address}`}
                            {c.phoneUnknown.neighborhood && ` · Barrio ${c.phoneUnknown.neighborhood}`}
                          </p>
                          {c.observation && <p className="text-xs text-gray-800 mt-1">«{c.observation}»</p>}
                          <p className="text-xs text-gray-500 mt-1">Si le corriges el teléfono en su ficha, este aviso se quita solo.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResolveUnknown(c.noteId, 'phone')}
                          className="shrink-0 text-xs border border-red-300 text-red-700 px-3 py-1.5 rounded hover:bg-red-100"
                        >
                          Ya lo resolví
                        </button>
                      </div>
                    </div>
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
