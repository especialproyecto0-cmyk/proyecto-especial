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

  const [selectedLeaderForNotes, setSelectedLeaderForNotes] = useState('')
  const [notesPreview, setNotesPreview] = useState(null)
  const [loadingNotesPreview, setLoadingNotesPreview] = useState(false)
  const [deletingNotes, setDeletingNotes] = useState(false)

  const [allNotesPreview, setAllNotesPreview] = useState(null)
  const [deletingAllNotes, setDeletingAllNotes] = useState(false)

  const [photoReviewsPreview, setPhotoReviewsPreview] = useState(null)
  const [deletingPhotoReviews, setDeletingPhotoReviews] = useState(false)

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
    api.get('/pedagogy/notes/preview-delete-all').then((res) => setAllNotesPreview(res.data)).catch(() => {})
    api.get('/affiliates/photo-reviews/preview-delete-all').then((res) => setPhotoReviewsPreview(res.data)).catch(() => {})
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

  async function handleLeaderForNotesSelect(cedula) {
    setSelectedLeaderForNotes(cedula)
    setNotesPreview(null)
    if (!cedula) return

    setLoadingNotesPreview(true)
    try {
      const response = await api.get(`/pedagogy/leaders/${cedula}/notes/preview-delete`)
      setNotesPreview(response.data)
    } catch {
      alert('Error al consultar cuántas notas hay')
    } finally {
      setLoadingNotesPreview(false)
    }
  }

  async function handleDeleteNotes() {
    const leader = leaders.find((l) => l.personCedula === selectedLeaderForNotes)
    const leaderName = `${leader.person.firstName} ${leader.person.lastName}`

    if (!confirm(`¿Borrar las ${notesPreview.notes} notas de Pedagogía de ${leaderName}? Esta acción no se puede deshacer.`))
      return

    setDeletingNotes(true)
    try {
      const response = await api.delete(`/pedagogy/leaders/${selectedLeaderForNotes}/notes`)
      alert(`Listo. Se borraron ${response.data.deleted} notas.`)
      setSelectedLeaderForNotes('')
      setNotesPreview(null)
      setAllNotesPreview((prev) => (prev ? { notes: Math.max(0, prev.notes - response.data.deleted) } : prev))
    } catch {
      alert('Error al borrar las notas')
    } finally {
      setDeletingNotes(false)
    }
  }

  async function handleDeleteAllNotes() {
    if (
      !confirm(
        `¿Borrar TODAS las ${allNotesPreview.notes} notas de Pedagogía de TODOS los líderes? Esta acción no se puede deshacer.`,
      )
    )
      return

    setDeletingAllNotes(true)
    try {
      const response = await api.delete('/pedagogy/notes')
      alert(`Listo. Se borraron ${response.data.deleted} notas.`)
      setAllNotesPreview({ notes: 0 })
    } catch {
      alert('Error al borrar las notas')
    } finally {
      setDeletingAllNotes(false)
    }
  }

  async function handleDeleteAllPhotoReviews() {
    if (
      !confirm(
        `¿Borrar DEFINITIVAMENTE las ${photoReviewsPreview.count} decisiones de Revisión de Fotos guardadas? Después de esto, si se borra y se vuelve a subir un afiliado, su foto reconectada quedará pendiente de revisar de cero — no se puede deshacer.`,
      )
    )
      return

    setDeletingPhotoReviews(true)
    try {
      const response = await api.delete('/affiliates/photo-reviews')
      alert(`Listo. Se borraron ${response.data.deleted} decisiones.`)
      setPhotoReviewsPreview({ count: 0 })
    } catch {
      alert('Error al borrar el historial de aprobación de fotos')
    } finally {
      setDeletingPhotoReviews(false)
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

          {/* Borrar las notas de Pedagogía de un líder puntual (no lo borra a él ni a sus afiliados) */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar notas de Pedagogía de un Líder específico</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina TODAS las visitas de campo (notas, y las fotos que tengan) registradas para ese Líder, y le
              limpia el estado. No toca al Líder ni a sus Afiliados — eso es otra herramienta, aquí arriba.
            </p>

            <LeaderSearchSelect leaders={leaders} value={selectedLeaderForNotes} onChange={handleLeaderForNotesSelect} />

            {loadingNotesPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {notesPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{notesPreview.notes}</strong> nota{notesPreview.notes !== 1 ? 's' : ''}
                </p>
              </div>
            )}

            <button
              onClick={handleDeleteNotes}
              disabled={!selectedLeaderForNotes || !notesPreview?.notes || deletingNotes}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {deletingNotes ? 'Borrando...' : 'Borrar las notas de este Líder'}
            </button>
          </div>

          {/* Borrar TODAS las notas de Pedagogía, de todos los líderes juntos */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar TODAS las notas de Pedagogía</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina TODAS las visitas de campo (notas, y las fotos que tengan) de TODOS los líderes juntos, y les
              limpia el estado. No toca a los Líderes ni a sus Afiliados — eso es otra herramienta, aquí arriba. Útil
              para empezar de cero con Pedagogía. "Borrar TODOS los datos" (más abajo) ya NO borra estas notas —
              sobreviven a propósito y se reconectan solas si vuelves a subir el mismo líder; usa este botón si
              quieres borrarlas de verdad.
            </p>

            {allNotesPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Hay en total: <strong>{allNotesPreview.notes}</strong> nota{allNotesPreview.notes !== 1 ? 's' : ''}
                </p>
              </div>
            )}

            <button
              onClick={handleDeleteAllNotes}
              disabled={!allNotesPreview?.notes || deletingAllNotes}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {deletingAllNotes ? 'Borrando...' : 'Borrar TODAS las notas de Pedagogía'}
            </button>
          </div>

          {/* Borrar DEFINITIVAMENTE el historial de aprobación de fotos de Afiliados */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar historial de aprobación de fotos de Afiliados</p>
            <p className="text-xs text-gray-500 mb-3">
              Cuando apruebas o rechazas la foto de un afiliado, esa decisión se guarda aparte para poder
              reconectarla sola si más adelante borras y vuelves a subir ese afiliado con la misma cédula (así no
              tienes que volver a aprobar lo que ya habías revisado). "Borrar TODOS los datos" (más abajo) NO borra
              este historial — sobrevive a propósito. Usa este botón si de verdad quieres borrarlo para siempre: las
              fotos que se reconecten después quedarán pendientes de revisar de cero.
            </p>

            {photoReviewsPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Hay en total: <strong>{photoReviewsPreview.count}</strong> decisión{photoReviewsPreview.count !== 1 ? 'es' : ''} guardada
                  {photoReviewsPreview.count !== 1 ? 's' : ''}
                </p>
              </div>
            )}

            <button
              onClick={handleDeleteAllPhotoReviews}
              disabled={!photoReviewsPreview?.count || deletingPhotoReviews}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              {deletingPhotoReviews ? 'Borrando...' : 'Borrar historial de aprobación de fotos'}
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