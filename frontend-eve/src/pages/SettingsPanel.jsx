import { useState, useEffect } from 'react'
import api from '../api/axios.js'

// El <select> nativo con cientos de líderes es difícil de buscar (el
// "buscador" del navegador solo salta al que empieza igual que lo tecleado,
// no filtra) — esto sí filtra de verdad, por nombre o por cédula, y muestra
// una lista corta y manejable en vez de un desplegable larguísimo.
function LeaderSearchSelect({ leaders, value, onChange }) {
  const [search, setSearch] = useState('')
  const selected = leaders.find((l) => l.personCedula === value)

  if (selected) {
    return (
      <div className="mb-3 flex items-center justify-between gap-2 border border-gray-300 rounded px-3 py-2 text-sm bg-gray-50">
        <span className="text-gray-800">
          {selected.person.firstName} {selected.person.lastName} (CC {selected.personCedula})
        </span>
        <button
          type="button"
          onClick={() => {
            onChange('')
            setSearch('')
          }}
          className="text-xs text-purple-600 hover:underline shrink-0"
        >
          Cambiar
        </button>
      </div>
    )
  }

  const filtered = leaders.filter((l) => {
    if (search === '') return true
    const name = `${l.person.firstName} ${l.person.lastName}`.toLowerCase()
    return name.includes(search.toLowerCase()) || l.personCedula.includes(search)
  })

  return (
    <div className="mb-3">
      <input
        type="text"
        placeholder="Buscar líder por nombre o cédula..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-1 focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      <div className="max-h-48 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100">
        {filtered.length === 0 ? (
          <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
        ) : (
          filtered.map((l) => (
            <button
              key={l.personCedula}
              type="button"
              onClick={() => onChange(l.personCedula)}
              className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50"
            >
              {l.person.firstName} {l.person.lastName} <span className="text-gray-400">(CC {l.personCedula})</span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

// Notas de Pedagogía, asignaciones Pedagogo-Coordinador y decisiones de
// Revisión de Fotos sobreviven a "Borrar TODO" a propósito (se reconectan
// solas por cédula) — esto arma la URL de preview/borrado correcta según qué
// se quiere borrar y desde dónde. Función pura y fuera del componente para
// que el useEffect que la usa no dependa de nada más que los 4 valores
// primitivos que recibe.
function getHistoryRequest(type, scope, coordinatorCedula, leaderCedula) {
  if (scope === 'coordinator' && !coordinatorCedula) return null
  if (scope === 'leader' && !leaderCedula) return null

  if (type === 'notes') {
    if (scope === 'all') return { previewUrl: '/pedagogy/notes/preview-delete-all', deleteUrl: '/pedagogy/notes' }
    if (scope === 'coordinator')
      return {
        previewUrl: `/pedagogy/coordinators/${coordinatorCedula}/notes/preview-delete`,
        deleteUrl: `/pedagogy/coordinators/${coordinatorCedula}/notes`,
      }
    return {
      previewUrl: `/pedagogy/leaders/${leaderCedula}/notes/preview-delete`,
      deleteUrl: `/pedagogy/leaders/${leaderCedula}/notes`,
    }
  }

  if (type === 'assignments') {
    // Asignaciones no tiene alcance "Un Líder" — son Pedagogo↔Coordinador.
    if (scope === 'all') return { previewUrl: '/pedagogy/assignments/preview-delete', deleteUrl: '/pedagogy/assignments' }
    return {
      previewUrl: '/pedagogy/assignments/preview-delete',
      deleteUrl: '/pedagogy/assignments',
      params: { coordinatorCedula },
    }
  }

  // type === 'photoReviews'
  if (scope === 'all')
    return { previewUrl: '/affiliates/photo-reviews/preview-delete-all', deleteUrl: '/affiliates/photo-reviews' }
  if (scope === 'coordinator')
    return {
      previewUrl: `/affiliates/photo-reviews/by-coordinator/${coordinatorCedula}/preview-delete`,
      deleteUrl: `/affiliates/photo-reviews/by-coordinator/${coordinatorCedula}`,
    }
  return {
    previewUrl: `/affiliates/photo-reviews/by-leader/${leaderCedula}/preview-delete`,
    deleteUrl: `/affiliates/photo-reviews/by-leader/${leaderCedula}`,
  }
}

const HISTORY_TYPES = {
  notes: { label: 'Notas de Pedagogía', singular: 'nota', plural: 'notas', countKey: 'notes' },
  assignments: {
    label: 'Asignaciones Pedagogo-Coordinador',
    singular: 'asignación',
    plural: 'asignaciones',
    countKey: 'assignments',
  },
  photoReviews: {
    label: 'Decisiones de Revisión de Fotos',
    singular: 'decisión',
    plural: 'decisiones',
    countKey: 'count',
  },
}

function coordinatorName(coordinators, cedula) {
  const c = coordinators.find((x) => x.personCedula === cedula)
  return c ? `${c.person.firstName} ${c.person.lastName}` : cedula
}

function leaderName(leaders, cedula) {
  const l = leaders.find((x) => x.personCedula === cedula)
  return l ? `${l.person.firstName} ${l.person.lastName}` : cedula
}

function SettingsPanel() {
  const [coordinators, setCoordinators] = useState([])
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [preview, setPreview] = useState(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [wiping, setWiping] = useState(false)

  const [leaders, setLeaders] = useState([])
  const [selectedLeader, setSelectedLeader] = useState('')
  const [leaderPreview, setLeaderPreview] = useState(null)
  const [loadingLeaderPreview, setLoadingLeaderPreview] = useState(false)
  const [wipingLeader, setWipingLeader] = useState(false)

  const [historyType, setHistoryType] = useState('notes')
  const [historyScope, setHistoryScope] = useState('all')
  const [historyCoordinator, setHistoryCoordinator] = useState('')
  const [historyLeader, setHistoryLeader] = useState('')
  const [historyPreview, setHistoryPreview] = useState(null)
  const [loadingHistoryPreview, setLoadingHistoryPreview] = useState(false)
  const [deletingHistory, setDeletingHistory] = useState(false)

  const [selfAffiliatePreview, setSelfAffiliatePreview] = useState(null)
  const [runningSelfAffiliateBackfill, setRunningSelfAffiliateBackfill] = useState(false)

  const [confirmText, setConfirmText] = useState('')

  const [settings, setSettings] = useState(null)
  const [settingsError, setSettingsError] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)

  function fetchSettings() {
    api
      .get('/system/settings')
      .then((res) => setSettings(res.data))
      .catch(() => setSettingsError(true))
  }

  // Para el botón "Reintentar": limpia el error antes de volver a pedir. El
  // montaje inicial ya arranca con settingsError=false por su useState, así
  // que ahí alcanza con fetchSettings directo (ver el efecto de abajo).
  function loadSettings() {
    setSettingsError(false)
    fetchSettings()
  }

  useEffect(() => {
    // Estas tres no bloquean nada si fallan (los selects/preview de abajo ya
    // arrancan vacíos) — solo settings tiene su propio "Cargando..." que se
    // quedaría pegado para siempre sin un catch, así que esa sí necesita
    // poder reintentarse (ver loadSettings, usado por el botón de abajo).
    api.get('/coordinators').then((res) => setCoordinators(res.data)).catch(() => {})
    api.get('/leaders').then((res) => setLeaders(res.data)).catch(() => {})
    api.get('/leaders/self-affiliates/preview-backfill').then((res) => setSelfAffiliatePreview(res.data)).catch(() => {})
    fetchSettings()
  }, [])

  async function handleToggleHideNotFound() {
    const next = !settings.hideNotFoundFromLeaders
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { hideNotFoundFromLeaders: next })
      setSettings(response.data)
    } catch {
      alert('Error al guardar la configuración')
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleRunSelfAffiliateBackfill() {
    if (!selfAffiliatePreview?.count) return
    if (
      !confirm(
        `¿Crear el afiliado propio de los ${selfAffiliatePreview.count} líder(es) que todavía no lo tienen? Esto no toca a los que ya lo tienen.`,
      )
    )
      return

    setRunningSelfAffiliateBackfill(true)
    try {
      const response = await api.post('/leaders/self-affiliates/backfill')
      alert(`Listo. Se crearon ${response.data.created} afiliado(s) propio(s).`)
      setSelfAffiliatePreview({ count: 0 })
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear los afiliados propios')
    } finally {
      setRunningSelfAffiliateBackfill(false)
    }
  }

  async function handleCoordinatorSelect(cedula) {
    setSelectedCoordinator(cedula)
    setPreview(null)
    if (!cedula) return

    setLoadingPreview(true)
    try {
      const response = await api.get(`/system/wipe-coordinator/${cedula}/preview`)
      setPreview(response.data)
    } catch {
      alert('Error al consultar qué se borraría')
    } finally {
      setLoadingPreview(false)
    }
  }

  async function handleWipeCoordinator() {
    const coord = coordinators.find((c) => c.personCedula === selectedCoordinator)
    const coordName = `${coord.person.firstName} ${coord.person.lastName}`

    if (
      !confirm(
        `¿Borrar a ${coordName} junto con sus ${preview.leaders} líderes y ${preview.affiliates} afiliados? Esta acción no se puede deshacer.`,
      )
    )
      return

    const specialCode = prompt('Ingresa el código de seguridad para continuar:')
    if (specialCode === null) return

    setWiping(true)
    try {
      const response = await api.delete(`/system/wipe-coordinator/${selectedCoordinator}`, { data: { specialCode } })
      alert(
        `Listo. Se borraron: ${response.data.deleted.coordinators} coordinador, ${response.data.deleted.leaders} líderes, ${response.data.deleted.affiliates} afiliados.`,
      )
      setSelectedCoordinator('')
      setPreview(null)
      const coordsRes = await api.get('/coordinators')
      setCoordinators(coordsRes.data)
    } catch (err) {
      alert(err.response?.data?.message || 'Error al borrar los datos')
    } finally {
      setWiping(false)
    }
  }

  async function handleLeaderSelect(cedula) {
    setSelectedLeader(cedula)
    setLeaderPreview(null)
    if (!cedula) return

    setLoadingLeaderPreview(true)
    try {
      const response = await api.get(`/system/wipe-leader/${cedula}/preview`)
      setLeaderPreview(response.data)
    } catch {
      alert('Error al consultar qué se borraría')
    } finally {
      setLoadingLeaderPreview(false)
    }
  }

  async function handleWipeLeader() {
    const leader = leaders.find((l) => l.personCedula === selectedLeader)
    const leaderName = `${leader.person.firstName} ${leader.person.lastName}`

    if (!confirm(`¿Borrar a ${leaderName} junto con sus ${leaderPreview.affiliates} afiliados? Esta acción no se puede deshacer.`))
      return

    const specialCode = prompt('Ingresa el código de seguridad para continuar:')
    if (specialCode === null) return

    setWipingLeader(true)
    try {
      const response = await api.delete(`/system/wipe-leader/${selectedLeader}`, { data: { specialCode } })
      alert(`Listo. Se borraron: ${response.data.deleted.leaders} líder, ${response.data.deleted.affiliates} afiliados.`)
      setSelectedLeader('')
      setLeaderPreview(null)
      const leadersRes = await api.get('/leaders')
      setLeaders(leadersRes.data)
    } catch (err) {
      alert(err.response?.data?.message || 'Error al borrar los datos')
    } finally {
      setWipingLeader(false)
    }
  }

  // ---- Borrar historial guardado (notas, asignaciones, decisiones de fotos) ----
  useEffect(() => {
    const req = getHistoryRequest(historyType, historyScope, historyCoordinator, historyLeader)
    if (!req) {
      Promise.resolve().then(() => setHistoryPreview(null))
      return
    }
    Promise.resolve().then(() => setLoadingHistoryPreview(true))
    api
      .get(req.previewUrl, { params: req.params })
      .then((res) => setHistoryPreview(res.data))
      .catch(() => setHistoryPreview(null))
      .finally(() => setLoadingHistoryPreview(false))
  }, [historyType, historyScope, historyCoordinator, historyLeader])

  function handleHistoryTypeChange(type) {
    setHistoryType(type)
    if (type === 'assignments' && historyScope === 'leader') {
      setHistoryScope('all')
      setHistoryLeader('')
    }
  }

  async function handleDeleteHistory() {
    const req = getHistoryRequest(historyType, historyScope, historyCoordinator, historyLeader)
    const info = HISTORY_TYPES[historyType]
    const count = historyPreview?.[info.countKey]
    if (!req || !count) return

    const scopeText =
      historyScope === 'all'
        ? 'TODO'
        : historyScope === 'coordinator'
          ? `Coordinador: ${coordinatorName(coordinators, historyCoordinator)}`
          : `Líder: ${leaderName(leaders, historyLeader)}`

    if (
      !confirm(
        `¿Borrar ${count} ${count === 1 ? info.singular : info.plural} (${info.label})? Alcance: ${scopeText}. Esta acción no se puede deshacer.`,
      )
    )
      return

    setDeletingHistory(true)
    try {
      const response = await api.delete(req.deleteUrl, { params: req.params })
      const deleted = response.data.deleted
      alert(`Listo. Se borraron ${deleted} ${deleted === 1 ? info.singular : info.plural}.`)
      setHistoryPreview({ [info.countKey]: 0 })
    } catch {
      alert(`Error al borrar ${info.plural}`)
    } finally {
      setDeletingHistory(false)
    }
  }

  async function handleWipeAll() {
    if (confirmText !== 'BORRAR TODO') {
      alert('Escribe exactamente "BORRAR TODO" para confirmar')
      return
    }

    const specialCode = prompt('Ingresa el código de seguridad para continuar:')
    if (specialCode === null) return

    if (
      !confirm(
        '¿Estás COMPLETAMENTE seguro? Se borrarán TODOS los Grupos, Coordinadores, Líderes, Afiliados, el historial de cruces y las Personas sin credencial. Esto NO se puede deshacer.',
      )
    )
      return

    setWiping(true)
    try {
      const response = await api.delete('/system/wipe-all', { data: { specialCode } })
      const d = response.data.deleted
      alert(
        `Listo. Se borraron: ${d.groups} grupos, ${d.coordinators} coordinadores, ${d.leaders} líderes, ${d.affiliates} afiliados, ${d.claimAttempts} cruces y ${d.persons} personas.`,
      )
      setConfirmText('')
      window.location.reload()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al borrar los datos')
    } finally {
      setWiping(false)
    }
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Configuración</h2>
      <p className="text-sm text-gray-600 mb-4">
        Zona de administración de datos. Las credenciales (usuarios y contraseñas) nunca se tocan aquí.
      </p>

      {settings === null ? (
        settingsError ? (
          <p className="text-sm text-gray-500">
            No se pudo cargar la configuración.{' '}
            <button onClick={loadSettings} className="text-purple-600 underline">
              Reintentar
            </button>
          </p>
        ) : (
          <p className="text-sm text-gray-500">Cargando...</p>
        )
      ) : (
        <>
          {/* Ocultar (sin borrar) afiliados sin censo, en las vistas de campo — un
              cliente no gestiona líderes/coordinadores propios con este criterio,
              así que en modo cliente este interruptor no le sirve de nada. Los
              borrados de abajo SÍ se dejan siempre disponibles: son la forma que
              tiene un cliente de reiniciar sus propios datos cuando quiera. */}
          {!settings.clientMode && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-gray-800 mb-1">Ocultar a los Líderes los afiliados sin censo</p>
                  <p className="text-xs text-gray-500">
                    Con esto prendido, un Líder (y cada Líder dentro del panel de su Coordinador) deja de ver en su
                    lista a los afiliados que no aparecen en el censo — no tiene sentido movilizar a alguien que no
                    tiene dónde votar. No se borra nada: en Organización, Informes y Exportar siguen apareciendo
                    siempre TODOS los registros que ingresó cada Líder.
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.hideNotFoundFromLeaders ?? false}
                  onClick={handleToggleHideNotFound}
                  disabled={savingSettings}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${
                    settings.hideNotFoundFromLeaders ? 'bg-purple-600' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      settings.hideNotFoundFromLeaders ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* Igualar con Elector: cada Líder es también su propio Afiliado —
              confirmado contra las tablas reales de Elector, es automático e
              incondicional ahí (100% de los líderes). Desde ahora EVE lo hace
              solo con cada Líder nuevo (a mano o por Excel); este botón es
              solo para ponerse al día con los que ya tenías cargados antes. */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-blue-200">
            <p className="font-medium text-gray-800 mb-1">Igualar con Elector: cada Líder también es su propio Afiliado</p>
            <p className="text-xs text-gray-500 mb-3">
              Así trabaja Elector: todo Líder se cuenta también como uno de sus propios afiliados (votante potencial),
              sin que tengas que agregarlo a mano. Ya lo hacemos solo con cada Líder nuevo — este botón es para
              ponerse al día con los que ya tenías cargados de antes. No toca a los líderes que ya tengan su propio
              afiliado.
            </p>

            {selfAffiliatePreview && (
              <div className="bg-blue-50 border border-blue-200 rounded p-3 mb-3 text-sm">
                <p className="text-blue-800">
                  Líderes sin su propio afiliado todavía: <strong>{selfAffiliatePreview.count}</strong>
                </p>
              </div>
            )}

            <button
              onClick={handleRunSelfAffiliateBackfill}
              disabled={!selfAffiliatePreview?.count || runningSelfAffiliateBackfill}
              className="bg-blue-600 text-white text-sm px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50"
            >
              {runningSelfAffiliateBackfill ? 'Creando...' : 'Crear los que falten'}
            </button>
          </div>

          {/* Borrar un coordinador puntual */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar datos de un Coordinador específico</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina a ese Coordinador, todos sus Líderes, y todos los Afiliados de esos Líderes. Sus credenciales
              de acceso NO se tocan — si quieres quitarles el login también, hazlo en el panel de Credenciales.
            </p>

            <select
              value={selectedCoordinator}
              onChange={(e) => handleCoordinatorSelect(e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              <option value="">Selecciona un coordinador...</option>
              {coordinators.map((c) => (
                <option key={c.personCedula} value={c.personCedula}>
                  {c.person.firstName} {c.person.lastName} (CC {c.personCedula})
                </option>
              ))}
            </select>

            {loadingPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {preview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{preview.leaders}</strong> líderes y <strong>{preview.affiliates}</strong>{' '}
                  afiliados
                </p>
              </div>
            )}

            <button
              onClick={handleWipeCoordinator}
              disabled={!selectedCoordinator || wiping}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {wiping ? 'Borrando...' : 'Borrar este Coordinador y todo lo suyo'}
            </button>
          </div>

          {/* Borrar un líder puntual */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar datos de un Líder específico</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina a ese Líder y todos sus Afiliados. Sus credenciales de acceso NO se tocan — si quieres
              quitarles el login también, hazlo en el panel de Credenciales.
            </p>

            <LeaderSearchSelect leaders={leaders} value={selectedLeader} onChange={handleLeaderSelect} />

            {loadingLeaderPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {leaderPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{leaderPreview.affiliates}</strong> afiliados
                </p>
              </div>
            )}

            <button
              onClick={handleWipeLeader}
              disabled={!selectedLeader || wipingLeader}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {wipingLeader ? 'Borrando...' : 'Borrar este Líder y todo lo suyo'}
            </button>
          </div>

          {/* Borrar historial guardado: notas de Pedagogía, asignaciones
              Pedagogo-Coordinador y decisiones de Revisión de Fotos — las tres
              sobreviven a "Borrar TODO" y a los borrados de Coordinador/Líder de
              arriba a propósito (se reconectan solas por cédula). Aquí sí se
              pueden borrar para siempre, con el alcance que se quiera. */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar historial guardado</p>
            <p className="text-xs text-gray-500 mb-3">
              Las notas de Pedagogía, las asignaciones Pedagogo-Coordinador y las decisiones de Revisión de Fotos
              sobreviven a "Borrar TODOS los datos" (más abajo) y a los borrados de Coordinador/Líder de arriba, a
              propósito, para reconectarse solas si vuelves a subir la misma cédula. Usa esto si de verdad quieres
              borrar ese historial para siempre.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="text-xs text-gray-600 block mb-1">¿Qué borrar?</label>
                <select
                  value={historyType}
                  onChange={(e) => handleHistoryTypeChange(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="notes">Notas de Pedagogía</option>
                  <option value="assignments">Asignaciones Pedagogo-Coordinador</option>
                  <option value="photoReviews">Decisiones de Revisión de Fotos</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-gray-600 block mb-1">¿De dónde?</label>
                <select
                  value={historyScope}
                  onChange={(e) => setHistoryScope(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="all">Todo</option>
                  <option value="coordinator">Un Coordinador</option>
                  {historyType !== 'assignments' && <option value="leader">Un Líder</option>}
                </select>
              </div>
            </div>

            {historyScope === 'coordinator' && (
              <select
                value={historyCoordinator}
                onChange={(e) => setHistoryCoordinator(e.target.value)}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                <option value="">Selecciona un coordinador...</option>
                {coordinators.map((c) => (
                  <option key={c.personCedula} value={c.personCedula}>
                    {c.person.firstName} {c.person.lastName} (CC {c.personCedula})
                  </option>
                ))}
              </select>
            )}

            {historyScope === 'leader' && (
              <LeaderSearchSelect leaders={leaders} value={historyLeader} onChange={setHistoryLeader} />
            )}

            {loadingHistoryPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {historyPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Hay: <strong>{historyPreview[HISTORY_TYPES[historyType].countKey]}</strong>{' '}
                  {historyPreview[HISTORY_TYPES[historyType].countKey] === 1
                    ? HISTORY_TYPES[historyType].singular
                    : HISTORY_TYPES[historyType].plural}
                </p>
              </div>
            )}

            <button
              onClick={handleDeleteHistory}
              disabled={!historyPreview?.[HISTORY_TYPES[historyType].countKey] || deletingHistory}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {deletingHistory ? 'Borrando...' : `Borrar ${HISTORY_TYPES[historyType].plural}`}
            </button>
          </div>

          {/* Borrar TODO */}
          <div className="bg-white rounded-lg shadow p-4 border-2 border-red-300">
            <p className="font-medium text-red-700 mb-1">⚠ Borrar TODOS los datos</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina TODOS los Grupos, Coordinadores, Líderes, Afiliados, el historial de cruces (Cruzado
              ingresado/no ingresado), y las Personas que no tengan una credencial de acceso. Las credenciales
              (usuarios y contraseñas) se conservan intactas. Esta acción es irreversible.
            </p>

            <label className="text-xs text-gray-600 block mb-1">
              Escribe <strong>BORRAR TODO</strong> para habilitar el botón:
            </label>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="w-full border border-red-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-red-400"
              placeholder="BORRAR TODO"
            />

            <button
              onClick={handleWipeAll}
              disabled={confirmText !== 'BORRAR TODO' || wiping}
              className="bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {wiping ? 'Borrando...' : 'Borrar todos los datos del sistema'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default SettingsPanel