import { useState, useEffect } from 'react'
import DiscreetNotice from './DiscreetNotice.jsx'
import NeutralWordsNotice from './NeutralWordsNotice.jsx'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { plural } from '../utils/plural.js'
import { removalBody } from '../utils/removalReasons.js'
import RemovalReasonPicker from './RemovalReasonPicker.jsx'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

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
          {titleCaseName(`${selected.person?.firstName ?? ''} ${selected.person?.lastName ?? ''}`)} (CC {selected.personCedula})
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
    return matchesWords(search, `${l.person.firstName} ${l.person.lastName}`, l.personCedula)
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
              {titleCaseName(`${l.person?.firstName ?? ''} ${l.person?.lastName ?? ''}`)} <span className="text-gray-400">(CC {l.personCedula})</span>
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

  if (type === 'orphanedPersons') {
    // Sin alcance (nunca "Un Coordinador" ni "Un Líder") — por definición, una
    // Persona huérfana ya no pertenece a ninguno.
    return { previewUrl: '/system/orphaned-persons/preview-delete', deleteUrl: '/system/orphaned-persons' }
  }

  // type === 'photoReviews'
  if (scope === 'all') return { previewUrl: '/affiliates/photo-reviews/preview-delete-all', deleteUrl: '/affiliates/photo-reviews' }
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
  orphanedPersons: {
    label: 'Personas sin usar, con ubicación o con foto',
    singular: 'persona',
    plural: 'personas',
    countKey: 'persons',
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

// "1234567, 7654321" o una por línea — lo que Jorge pegue desde su Excel o
// escriba a mano — se queda solo con tokens de puros dígitos, sin repetidos.
function parseCedulaList(text) {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((c) => c.trim())
        .filter((c) => /^\d+$/.test(c)),
    ),
  ]
}

function SettingsPanel({ user } = {}) {
  // Preguntas y código de seguridad en una ventana de la app (no la del navegador)
  const [confirm, confirmDialog] = useConfirm()
  // Una campaña Edil solo tiene los borrados de su información: sin los
  // interruptores (son de Pedagogos y Líderes, que no tiene) ni el historial
  // de Pedagogía y fotos (ver utils/campaignFeatures.js).
  const hasToggles = useCampaignHas('settingsToggles')
  const hasCredentials = useCampaignHas('credentials')
  const hasPedagogy = useCampaignHas('pedagogy')
  const [coordinators, setCoordinators] = useState([])
  const [selectedCoordinator, setSelectedCoordinator] = useState('')
  const [preview, setPreview] = useState(null)
  const [loadingPreview, setLoadingPreview] = useState(false)

  const [leaders, setLeaders] = useState([])
  const [selectedLeader, setSelectedLeader] = useState('')
  const [leaderPreview, setLeaderPreview] = useState(null)
  const [loadingLeaderPreview, setLoadingLeaderPreview] = useState(false)

  // Borrar por lista de cédulas (Afiliados y Líderes) — alternativa quirúrgica
  // a "Borrar TODO": solo toca exactamente las cédulas que se pegan acá.
  const [affiliateCedulasText, setAffiliateCedulasText] = useState('')
  const [affiliateCedulasPreview, setAffiliateCedulasPreview] = useState(null)
  const [loadingAffiliateCedulasPreview, setLoadingAffiliateCedulasPreview] = useState(false)
  // El motivo (opcional) para toda la lista: queda en el rastro de eliminados
  const [affiliateCedulasReason, setAffiliateCedulasReason] = useState('')
  const [affiliateCedulasNote, setAffiliateCedulasNote] = useState('')

  const [leaderCedulasText, setLeaderCedulasText] = useState('')
  const [leaderCedulasPreview, setLeaderCedulasPreview] = useState(null)
  const [loadingLeaderCedulasPreview, setLoadingLeaderCedulasPreview] = useState(false)

  const [historyType, setHistoryType] = useState('notes')
  const [historyScope, setHistoryScope] = useState('all')
  const [historyCoordinator, setHistoryCoordinator] = useState('')
  const [historyLeader, setHistoryLeader] = useState('')
  const [historyPreview, setHistoryPreview] = useState(null)
  const [loadingHistoryPreview, setLoadingHistoryPreview] = useState(false)

  const [confirmText, setConfirmText] = useState('')

  const [settings, setSettings] = useState(null)
  const [municipalities, setMunicipalities] = useState([])
  const [settingsError, setSettingsError] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  // «Avisarme de descargas grandes»: lo que se está escribiendo (null: lo guardado)
  const [alertDraft, setAlertDraft] = useState(null)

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
    api
      .get('/coordinators')
      .then((res) => setCoordinators(res.data))
      .catch(() => {})
    api
      .get('/leaders')
      .then((res) => setLeaders(res.data))
      .catch(() => {})
    fetchSettings()
  }, [])

  // Dónde votan los afiliados según el censo, para elegir el municipio que ven los Líderes
  useEffect(() => {
    if (!hasToggles) return
    api
      .get('/system/settings/municipalities')
      .then((res) => setMunicipalities(res.data))
      .catch(() => {})
  }, [hasToggles])

  async function handleLeadersMunicipalityChange(name) {
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { leadersMunicipality: name || null })
      setSettings(response.data)
    } catch (err) {
      showError('No se pudo guardar la configuración', err)
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleToggleHideNotFound() {
    const next = !settings.hideNotFoundFromLeaders
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { hideNotFoundFromLeaders: next })
      setSettings(response.data)
    } catch (err) {
      showError('No se pudo guardar la configuración', err)
    } finally {
      setSavingSettings(false)
    }
  }

  // «Los líderes solo ven nombre y cédula» (apagado si nunca se tocó)
  async function handleToggleLeadersOnlyName() {
    const next = !settings.leadersOnlyNameAndCedula
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { leadersOnlyNameAndCedula: next })
      setSettings(response.data)
    } catch (err) {
      showError('No se pudo guardar la configuración', err)
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleToggleRequireLocation() {
    const next = !settings.requireLocation
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { requireLocation: next })
      setSettings(response.data)
    } catch (err) {
      showError('No se pudo guardar la configuración', err)
    } finally {
      setSavingSettings(false)
    }
  }

  // «Los Pedagogos ven el historial de visitas» (apagado si nunca se tocó)
  async function handleTogglePedagogosHistory() {
    const next = !settings.pedagogosSeeHistory
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { pedagogosSeeHistory: next })
      setSettings(response.data)
    } catch (err) {
      showError('No se pudo guardar la configuración', err)
    } finally {
      setSavingSettings(false)
    }
  }

  // «Avisarme de descargas grandes» (el aviso del Inicio; 0 = no avisar, ver docs/contexto.md, punto 11)
  async function handleSaveAlertFrom() {
    setSavingSettings(true)
    try {
      const response = await api.patch('/system/settings', { bigDownloadAlert: Number(alertDraft) })
      setSettings(response.data)
      setAlertDraft(null)
    } catch (err) {
      showError('No se pudo guardar el aviso', err)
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
    } catch (err) {
      showError('No se pudo consultar qué se borraría', err)
    } finally {
      setLoadingPreview(false)
    }
  }

  async function handleWipeCoordinator() {
    const coord = coordinators.find((c) => c.personCedula === selectedCoordinator)
    const coordName = `${coord.person.firstName} ${coord.person.lastName}`

    // Pregunta, pide el código y borra en la misma ventana (ver ConfirmDialog)
    const data = await confirm({
      title: `¿Borrar a ${titleCaseName(coordName)}?`,
      message: `Junto con ${plural(preview.leaders, 'líder', 'líderes')} y ${plural(preview.affiliates, 'afiliado', 'afiliados')} (contando a cada líder como afiliado suyo). Esta acción no se puede deshacer.`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) =>
        api.delete(`/system/wipe-coordinator/${selectedCoordinator}`, { data: { specialCode } }).then((r) => r.data),
      done: (d) =>
        `Se borraron: ${plural(d.deleted.coordinators, 'coordinador', 'coordinadores')}, ${plural(d.deleted.leaders, 'líder', 'líderes')} y ${plural(d.deleted.affiliates, 'afiliado', 'afiliados')}.`,
    })
    if (!data) return
    setSelectedCoordinator('')
    setPreview(null)
    api
      .get('/coordinators')
      .then((res) => setCoordinators(res.data))
      .catch(() => {})
  }

  async function handleLeaderSelect(cedula) {
    setSelectedLeader(cedula)
    setLeaderPreview(null)
    if (!cedula) return

    setLoadingLeaderPreview(true)
    try {
      const response = await api.get(`/system/wipe-leader/${cedula}/preview`)
      setLeaderPreview(response.data)
    } catch (err) {
      showError('No se pudo consultar qué se borraría', err)
    } finally {
      setLoadingLeaderPreview(false)
    }
  }

  async function handleWipeLeader() {
    const leader = leaders.find((l) => l.personCedula === selectedLeader)
    const leaderName = `${leader.person.firstName} ${leader.person.lastName}`

    const data = await confirm({
      title: `¿Borrar a ${titleCaseName(leaderName)}?`,
      message: `Junto con ${plural(leaderPreview.affiliates, 'afiliado', 'afiliados')} (contando al líder). Esta acción no se puede deshacer.`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.delete(`/system/wipe-leader/${selectedLeader}`, { data: { specialCode } }).then((r) => r.data),
      done: (d) => `Se borraron: ${plural(d.deleted.leaders, 'líder', 'líderes')} y ${plural(d.deleted.affiliates, 'afiliado', 'afiliados')}.`,
    })
    if (!data) return
    setSelectedLeader('')
    setLeaderPreview(null)
    api
      .get('/leaders')
      .then((res) => setLeaders(res.data))
      .catch(() => {})
  }

  async function handlePreviewAffiliatesByCedulas() {
    const cedulas = parseCedulaList(affiliateCedulasText)
    setAffiliateCedulasPreview(null)
    if (cedulas.length === 0) return

    setLoadingAffiliateCedulasPreview(true)
    try {
      const response = await api.post('/system/wipe-affiliates-by-cedulas/preview', { cedulas })
      setAffiliateCedulasPreview({ ...response.data, cedulas })
    } catch (err) {
      showError('No se pudo consultar qué se borraría', err)
    } finally {
      setLoadingAffiliateCedulasPreview(false)
    }
  }

  async function handleWipeAffiliatesByCedulas() {
    if (!affiliateCedulasPreview) return
    const { cedulas, found, notFound } = affiliateCedulasPreview

    const data = await confirm({
      title: `¿Borrar ${plural(found, 'afiliado', 'afiliados')} de esta lista?`,
      message: `${notFound > 0 ? `${notFound} cédula(s) no se encontraron y se ignoran. ` : ''}Esta acción no se puede deshacer.`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) =>
        api
          .delete('/system/wipe-affiliates-by-cedulas', {
            data: { cedulas, specialCode, ...removalBody(affiliateCedulasReason, affiliateCedulasNote) },
          })
          .then((r) => r.data),
      done: (d) => `Se borraron ${plural(d.deleted, 'afiliado', 'afiliados')}.`,
    })
    if (!data) return
    setAffiliateCedulasText('')
    setAffiliateCedulasPreview(null)
    setAffiliateCedulasReason('')
    setAffiliateCedulasNote('')
  }

  async function handlePreviewLeadersByCedulas() {
    const cedulas = parseCedulaList(leaderCedulasText)
    setLeaderCedulasPreview(null)
    if (cedulas.length === 0) return

    setLoadingLeaderCedulasPreview(true)
    try {
      const response = await api.post('/system/wipe-leaders-by-cedulas/preview', { cedulas })
      setLeaderCedulasPreview({ ...response.data, cedulas })
    } catch (err) {
      showError('No se pudo consultar qué se borraría', err)
    } finally {
      setLoadingLeaderCedulasPreview(false)
    }
  }

  async function handleWipeLeadersByCedulas() {
    if (!leaderCedulasPreview) return
    const { cedulas, leaders: leaderCount, affiliates: affiliateCount } = leaderCedulasPreview

    const data = await confirm({
      title: `¿Borrar ${plural(leaderCount, 'líder', 'líderes')} de esta lista?`,
      message: `Junto con ${plural(affiliateCount, 'afiliado', 'afiliados')} (contando a cada líder como afiliado suyo). Esta acción no se puede deshacer.`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.delete('/system/wipe-leaders-by-cedulas', { data: { cedulas, specialCode } }).then((r) => r.data),
      done: (d) => `Se borraron: ${plural(d.leaders, 'líder', 'líderes')} y ${plural(d.affiliates, 'afiliado', 'afiliados')}.`,
    })
    if (!data) return
    setLeaderCedulasText('')
    setLeaderCedulasPreview(null)
    api
      .get('/leaders')
      .then((res) => setLeaders(res.data))
      .catch(() => {})
  }

  // ---- Borrar historial guardado (notas, asignaciones, decisiones de fotos) ----
  useEffect(() => {
    // Una campaña sin esta sección (Edil) no la pide: el servidor la rechazaría
    const req = hasToggles ? getHistoryRequest(historyType, historyScope, historyCoordinator, historyLeader) : null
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
  }, [hasToggles, historyType, historyScope, historyCoordinator, historyLeader])

  function handleHistoryTypeChange(type) {
    setHistoryType(type)
    if (type === 'assignments' && historyScope === 'leader') {
      setHistoryScope('all')
      setHistoryLeader('')
    }
    // Personas huérfanas no tiene alcance — por definición ya no son de
    // ningún Coordinador ni Líder.
    if (type === 'orphanedPersons' && historyScope !== 'all') {
      setHistoryScope('all')
      setHistoryCoordinator('')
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
          ? `Coordinador: ${titleCaseName(coordinatorName(coordinators, historyCoordinator))}`
          : `Líder: ${titleCaseName(leaderName(leaders, historyLeader))}`

    // Mismo código de seguridad que los demás borrados (el servidor también lo exige)
    const data = await confirm({
      title: `¿Borrar ${count} ${count === 1 ? info.singular : info.plural}?`,
      message: `${info.label}. Alcance: ${scopeText}. Esta acción no se puede deshacer.`,
      confirmLabel: 'Borrar',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.delete(req.deleteUrl, { params: req.params, data: { specialCode } }).then((r) => r.data),
      done: (d) => (d.deleted === 1 ? `Se borró 1 ${info.singular}.` : `Se borraron ${plural(d.deleted, info.singular, info.plural)}.`),
    })
    if (!data) return
    setHistoryPreview({ [info.countKey]: 0 })
  }

  async function handleWipeAll() {
    if (confirmText !== 'BORRAR TODO') return

    const data = await confirm({
      title: '¿Borrar TODOS los datos?',
      message:
        'Se borrarán TODOS los Grupos, Coordinadores, Líderes, Afiliados, el historial de cruces, el registro de afiliados eliminados y las Personas sin credencial. Esto NO se puede deshacer.',
      confirmLabel: 'Borrar todo',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.delete('/system/wipe-all', { data: { specialCode } }).then((r) => r.data),
      done: ({ deleted: d }) =>
        `Se borraron: ${plural(d.groups, 'grupo', 'grupos')}, ${plural(d.coordinators, 'coordinador', 'coordinadores')}, ${plural(d.leaders, 'líder', 'líderes')}, ${plural(d.affiliates, 'afiliado', 'afiliados')}, ${plural(d.claimAttempts, 'cruce', 'cruces')} y ${plural(d.persons, 'persona', 'personas')}.`,
    })
    if (!data) return
    setConfirmText('')
    window.location.reload()
  }

  return (
    <div>
      {confirmDialog}
      <h2 className="text-lg font-bold text-gray-800 mb-1">Configuración</h2>
      <p className="text-sm text-gray-600 mb-4">
        Zona de administración de datos. Las credenciales (usuarios y contraseñas) nunca se tocan aquí.
      </p>
      <DiscreetNotice campaign={user?.campaign} />
      <NeutralWordsNotice campaign={user?.campaign} />
      <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded px-3 py-2 mb-4">
        🛟 Antes de cada borrado de esta página se guarda solo un respaldo de la campaña. Si algo se borra por error, el Super Admin lo
        puede restaurar.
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
          {!settings.clientMode && hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-gray-800 mb-1">Ocultar a los Líderes los afiliados sin censo</p>
                  <p className="text-xs text-gray-500">
                    Con esto prendido, un Líder (y cada Líder dentro del panel de su Coordinador) deja de ver en su lista a los afiliados
                    que no aparecen en el censo — no tiene sentido movilizar a alguien que no tiene dónde votar. No se borra nada: en
                    Organización, Informes y Exportar siguen apareciendo siempre TODOS los registros que ingresó cada Líder.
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

          {/* «Los líderes solo ven nombre y cédula»: en la lista donde el Líder
              sube los volantes, cada afiliado le llega solo con nombre y cédula
              (lo recorta el servidor). Solo cuenta para quien entra como Líder,
              también el coordinador que es líder con «Ver como: Líder». */}
          {!settings.clientMode && hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-gray-800 mb-1">Los líderes solo ven nombre y cédula</p>
                  <p className="text-xs text-gray-500">
                    En la lista donde el líder sube los volantes, cada afiliado sale solo con su nombre y su cédula: sin teléfono, dirección,
                    barrio, ciudad, puesto ni mesa. Lo demás no cambia. Lo prendes y lo apagas cuando quieras.
                  </p>
                </div>
                <button
                  role="switch"
                  aria-label="Los líderes solo ven nombre y cédula"
                  aria-checked={settings.leadersOnlyNameAndCedula ?? false}
                  onClick={handleToggleLeadersOnlyName}
                  disabled={savingSettings}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${
                    settings.leadersOnlyNameAndCedula ? 'bg-purple-600' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      settings.leadersOnlyNameAndCedula ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
              <p className={`text-xs mt-2 ${settings.leadersOnlyNameAndCedula ? 'text-purple-700' : 'text-gray-500'}`}>
                {settings.leadersOnlyNameAndCedula
                  ? 'Prendido: los líderes solo ven el nombre y la cédula de sus afiliados. También el coordinador que es líder, cuando entra como líder («Ver como: Líder»). Les cambia en menos de un minuto.'
                  : 'Apagado: los líderes ven a sus afiliados como siempre.'}
              </p>
            </div>
          )}

          {/* Solo un municipio para los Líderes (ej. Barranquilla): el día de
              elecciones, a quien vota en otro municipio no le toca este equipo.
              Mismo alcance que el de arriba, y tampoco se borra nada. */}
          {!settings.clientMode && hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <p className="font-medium text-gray-800 mb-1">Mostrar a los Líderes solo los afiliados de un municipio</p>
              <p className="text-xs text-gray-500 mb-3">
                Con un municipio elegido, un Líder (y cada Líder dentro del panel de su Coordinador) solo ve en su lista a los afiliados que
                según el censo votan en ese municipio — los que votan en otro o no están en el censo dejan de aparecerle. No se borra nada:
                en Organización, Informes y Exportar siguen apareciendo siempre TODOS.
              </p>
              <select
                aria-label="Municipio que ven los Líderes"
                value={settings.leadersMunicipality ?? ''}
                onChange={(e) => handleLeadersMunicipalityChange(e.target.value)}
                disabled={savingSettings}
                className="w-full sm:w-auto max-w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-50"
              >
                <option value="">Todos los municipios</option>
                {settings.leadersMunicipality && !municipalities.some((m) => m.name === settings.leadersMunicipality) && (
                  <option value={settings.leadersMunicipality}>{settings.leadersMunicipality} (sin afiliados hoy)</option>
                )}
                {municipalities.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} ({m.affiliates.toLocaleString('es-CO')} afiliado{m.affiliates === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
              {settings.leadersMunicipality && (
                <p className="text-xs text-purple-700 mt-2">
                  Ahora los Líderes solo ven a los afiliados que votan en {settings.leadersMunicipality}.
                </p>
              )}
            </div>
          )}

          {/* Exigir ubicación a los Pedagogos (de Líderes y de Afiliados) antes de
              dejarlos entrar a su panel — para que salgan en el mapa de "dónde
              están" del Admin. Si algún Pedagogo tiene problemas activando el
              permiso en su celular, aquí se puede apagar sin bloquear a nadie. */}
          {hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-gray-800 mb-1">Exigir ubicación a los Pedagogos</p>
                  <p className="text-xs text-gray-500">
                    Con esto prendido, ni el Pedagogo de Líderes ni el de Afiliados pueden entrar a su panel sin antes dar permiso de
                    ubicación — así aparecen en el mapa de "dónde están" (Pedagogía → Mapa). Si lo apagas, entran sin que se les pida nada;
                    simplemente no van a salir en ese mapa.
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.requireLocation ?? false}
                  onClick={handleToggleRequireLocation}
                  disabled={savingSettings}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${
                    settings.requireLocation ? 'bg-purple-600' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      settings.requireLocation ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* Si el Pedagogo de Líderes ve las visitas anteriores de cada líder (lo que se anotó, las fotos y
              quién fue). Apagado: solo el estado del líder y cuántas veces lo visitó él; el servidor no le da
              las notas. El Admin, el Supervisor y el Visor siguen viendo todo en Pedagogía. */}
          {hasToggles && hasPedagogy && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium text-gray-800 mb-1">Los Pedagogos ven el historial de visitas</p>
                  <p className="text-xs text-gray-500">
                    Con esto apagado, el Pedagogo de Líderes no ve las visitas anteriores de cada líder: ni lo que se anotó, ni las fotos,
                    ni quién fue. Solo anota la suya y ve cuántas veces lo visitó él. Tú las sigues viendo todas en Pedagogía. Vale para
                    todos los pedagogos y lo puedes cambiar cuando quieras.
                  </p>
                  <p className="text-xs text-purple-700 mt-2">
                    {settings.pedagogosSeeHistory
                      ? 'Prendido: cada pedagogo ve, en la ficha del líder, las visitas anteriores.'
                      : 'Apagado: los pedagogos solo ven el estado de cada líder y cuántas veces lo visitaron ellos.'}
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.pedagogosSeeHistory ?? false}
                  aria-label="Los Pedagogos ven el historial de visitas"
                  onClick={handleTogglePedagogosHistory}
                  disabled={savingSettings}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${
                    settings.pedagogosSeeHistory ? 'bg-purple-600' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      settings.pedagogosSeeHistory ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* El aviso de descargas grandes en el Inicio (ver Historial, docs/contexto.md punto 11) */}
          {hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
              <p className="font-medium text-gray-800 mb-1">Avisarme de descargas grandes</p>
              <p className="text-xs text-gray-500 mb-3">
                Te sale un aviso en el Inicio cuando otra persona descarga, imprime o comparte más de este número de personas con celular o
                dirección. Lo que descargas tú no te avisa, y todo queda en Administración › Historial. Con 0 no avisa.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs text-gray-600">
                  Avisar desde (personas)
                  <input
                    type="number"
                    min="0"
                    step="100"
                    inputMode="numeric"
                    value={alertDraft ?? settings.bigDownloadAlert ?? 1000}
                    onChange={(e) => setAlertDraft(e.target.value)}
                    className="w-40 min-h-11 border border-gray-300 rounded px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleSaveAlertFrom}
                  disabled={savingSettings || alertDraft === null || alertDraft === '' || Number(alertDraft) === settings.bigDownloadAlert}
                  className="min-h-11 px-4 rounded bg-purple-600 text-white text-sm font-medium disabled:opacity-50"
                >
                  Guardar
                </button>
              </div>
              <p className="text-xs text-purple-700 mt-2">
                {(settings.bigDownloadAlert ?? 1000) > 0
                  ? `Ahora: avisa cuando son más de ${(settings.bigDownloadAlert ?? 1000).toLocaleString('es-CO')} personas.`
                  : 'Ahora: no avisa.'}
              </p>
            </div>
          )}

          {/* Borrar un coordinador puntual */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar datos de un Coordinador específico</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina a ese Coordinador, todos sus Líderes, y todos los Afiliados de esos Líderes.
              {hasCredentials &&
                ' Sus credenciales de acceso NO se tocan — si quieres quitarles el login también, hazlo en el panel de Credenciales.'}
            </p>

            <select
              value={selectedCoordinator}
              onChange={(e) => handleCoordinatorSelect(e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              <option value="">Selecciona un coordinador...</option>
              {coordinators.map((c) => (
                <option key={c.personCedula} value={c.personCedula}>
                  {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)} (CC {c.personCedula})
                </option>
              ))}
            </select>

            {loadingPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {preview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{plural(preview.leaders, 'líder', 'líderes')}</strong> y{' '}
                  <strong>{plural(preview.affiliates, 'afiliado', 'afiliados')}</strong> (contando a cada líder como afiliado suyo)
                </p>
              </div>
            )}

            <button
              onClick={handleWipeCoordinator}
              disabled={!selectedCoordinator}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              Borrar este Coordinador y todo lo suyo
            </button>
          </div>

          {/* Borrar un líder puntual */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar datos de un Líder específico</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina a ese Líder y todos sus Afiliados.
              {hasCredentials &&
                ' Sus credenciales de acceso NO se tocan — si quieres quitarles el login también, hazlo en el panel de Credenciales.'}
            </p>

            <LeaderSearchSelect leaders={leaders} value={selectedLeader} onChange={handleLeaderSelect} />

            {loadingLeaderPreview && <p className="text-sm text-gray-500 mb-2">Consultando...</p>}

            {leaderPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{plural(leaderPreview.affiliates, 'afiliado', 'afiliados')}</strong> (contando al líder)
                </p>
              </div>
            )}

            <button
              onClick={handleWipeLeader}
              disabled={!selectedLeader}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              Borrar este Líder y todo lo suyo
            </button>
          </div>

          {/* Borrar Afiliados por lista de cédulas */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar Afiliados por lista de cédulas</p>
            <p className="text-xs text-gray-500 mb-3">
              Pega las cédulas que ya no te interesan (una por línea, o separadas por comas) — solo se borran ESAS, el resto de la base no
              se toca.
              {hasPedagogy && ' Útil para limpiar, por ejemplo, la lista de "marcados para eliminar" de Pedagogía de Afiliados.'}
            </p>

            <textarea
              value={affiliateCedulasText}
              onChange={(e) => {
                setAffiliateCedulasText(e.target.value)
                setAffiliateCedulasPreview(null)
              }}
              placeholder={'1234567\n7654321\n...'}
              rows={4}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 font-mono focus:outline-none focus:ring-2 focus:ring-orange-400"
            />

            <button
              onClick={handlePreviewAffiliatesByCedulas}
              disabled={loadingAffiliateCedulasPreview}
              className="text-sm text-orange-700 border border-orange-300 px-3 py-1.5 rounded hover:bg-orange-50 disabled:opacity-50 mb-3 block"
            >
              {loadingAffiliateCedulasPreview ? 'Consultando...' : 'Consultar'}
            </button>

            {affiliateCedulasPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{plural(affiliateCedulasPreview.found, 'afiliado', 'afiliados')}</strong>
                  {affiliateCedulasPreview.notFound > 0 && (
                    <>
                      {' '}
                      —{' '}
                      {affiliateCedulasPreview.notFound === 1
                        ? '1 cédula de la lista no es afiliado y se ignora'
                        : `${plural(affiliateCedulasPreview.notFound, 'cédula', 'cédulas')} de la lista no son afiliados y se ignoran`}
                    </>
                  )}
                </p>
                {affiliateCedulasPreview.found > 0 && (
                  <div className="mt-3 pt-3 border-t border-orange-200">
                    <RemovalReasonPicker
                      many={affiliateCedulasPreview.found > 1}
                      reason={affiliateCedulasReason}
                      note={affiliateCedulasNote}
                      onReason={setAffiliateCedulasReason}
                      onNote={setAffiliateCedulasNote}
                    />
                  </div>
                )}
              </div>
            )}

            <button
              onClick={handleWipeAffiliatesByCedulas}
              disabled={!affiliateCedulasPreview || affiliateCedulasPreview.found === 0}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              Borrar estos Afiliados
            </button>
          </div>

          {/* Borrar Líderes por lista de cédulas */}
          <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
            <p className="font-medium text-gray-800 mb-1">Borrar Líderes por lista de cédulas</p>
            <p className="text-xs text-gray-500 mb-3">
              Pega las cédulas de los líderes que ya no te interesan — se borran junto con TODOS sus afiliados (igual que borrar un líder
              uno por uno arriba, pero varios de una vez).
            </p>

            <textarea
              value={leaderCedulasText}
              onChange={(e) => {
                setLeaderCedulasText(e.target.value)
                setLeaderCedulasPreview(null)
              }}
              placeholder={'1234567\n7654321\n...'}
              rows={4}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 font-mono focus:outline-none focus:ring-2 focus:ring-orange-400"
            />

            <button
              onClick={handlePreviewLeadersByCedulas}
              disabled={loadingLeaderCedulasPreview}
              className="text-sm text-orange-700 border border-orange-300 px-3 py-1.5 rounded hover:bg-orange-50 disabled:opacity-50 mb-3 block"
            >
              {loadingLeaderCedulasPreview ? 'Consultando...' : 'Consultar'}
            </button>

            {leaderCedulasPreview && (
              <div className="bg-orange-50 border border-orange-200 rounded p-3 mb-3 text-sm">
                <p className="text-orange-800">
                  Se borrarán: <strong>{plural(leaderCedulasPreview.leaders, 'líder', 'líderes')}</strong> y{' '}
                  <strong>{plural(leaderCedulasPreview.affiliates, 'afiliado', 'afiliados')}</strong> (contando a cada líder como afiliado suyo)
                </p>
              </div>
            )}

            <button
              onClick={handleWipeLeadersByCedulas}
              disabled={!leaderCedulasPreview || leaderCedulasPreview.leaders === 0}
              className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
            >
              Borrar estos Líderes
            </button>
          </div>

          {/* Borrar historial guardado: notas de Pedagogía, asignaciones
              Pedagogo-Coordinador, decisiones de Revisión de Fotos y Personas
              geocodificadas sin usar — las cuatro sobreviven a "Borrar TODO" y
              a los borrados de Coordinador/Líder de arriba a propósito (las
              tres primeras se reconectan solas por cédula; las Personas
              geocodificadas igual, si se vuelven a subir con la misma
              dirección). Aquí sí se pueden borrar para siempre. */}
          {hasToggles && (
            <div className="bg-white rounded-lg shadow p-4 mb-4 border border-orange-200">
              <p className="font-medium text-gray-800 mb-1">Borrar historial guardado</p>
              <p className="text-xs text-gray-500 mb-3">
                Las notas de Pedagogía, las asignaciones Pedagogo-Coordinador, las decisiones de Revisión de Fotos y las Personas ya
                geocodificadas o con foto de la persona sobreviven a "Borrar TODOS los datos" (más abajo) y a los borrados de Coordinador/Líder de arriba, a
                propósito, para reconectarse solas si vuelves a subir la misma cédula. Usa esto si de verdad quieres borrar algo de eso para
                siempre.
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
                    <option value="orphanedPersons">Personas sin usar, con ubicación o con foto</option>
                  </select>
                </div>

                {historyType !== 'orphanedPersons' && (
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
                )}
              </div>

              {historyType === 'orphanedPersons' && (
                <p className="text-xs text-gray-400 mb-3">
                  Personas que ya no son Afiliado, Líder ni Coordinador de nadie (por eso no tiene alcance: por definición ya no pertenecen
                  a ningún Coordinador o Líder).
                </p>
              )}

              {historyScope === 'coordinator' && (
                <select
                  value={historyCoordinator}
                  onChange={(e) => setHistoryCoordinator(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-orange-400"
                >
                  <option value="">Selecciona un coordinador...</option>
                  {coordinators.map((c) => (
                    <option key={c.personCedula} value={c.personCedula}>
                      {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)} (CC {c.personCedula})
                    </option>
                  ))}
                </select>
              )}

              {historyScope === 'leader' && <LeaderSearchSelect leaders={leaders} value={historyLeader} onChange={setHistoryLeader} />}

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
                disabled={!historyPreview?.[HISTORY_TYPES[historyType].countKey]}
                className="bg-orange-600 text-white text-sm px-4 py-2 rounded hover:bg-orange-700 disabled:opacity-50"
              >
                Borrar {HISTORY_TYPES[historyType].plural}
              </button>
            </div>
          )}

          {/* Borrar TODO */}
          <div className="bg-white rounded-lg shadow p-4 border-2 border-red-300">
            <p className="font-medium text-red-700 mb-1">⚠ Borrar TODOS los datos</p>
            <p className="text-xs text-gray-500 mb-3">
              Elimina TODOS los Grupos, Coordinadores, Líderes, Afiliados, el historial de cruces (Cruzado ingresado/no ingresado), el
              registro de afiliados eliminados (al subir la base otra vez, nadie sale como «ya se había eliminado») y las Personas que no
              tengan una credencial de acceso. Las credenciales (usuarios y contraseñas) se conservan intactas. Antes de
              borrar se guarda un respaldo (solo el Super Admin lo puede restaurar).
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
              disabled={confirmText !== 'BORRAR TODO'}
              className="bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Borrar todos los datos del sistema
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default SettingsPanel
