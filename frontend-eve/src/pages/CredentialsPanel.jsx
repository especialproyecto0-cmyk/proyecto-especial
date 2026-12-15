import { useState, useEffect, useMemo, useRef } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'
import { roleLabel, rolesLabel } from '../utils/roles.js'
import PersonLink from './PersonLink.jsx'
import StaffAccountForm from './StaffAccountForm.jsx'
import VisorAuxCard from './VisorAuxCard.jsx'
import { STAFF_ROLES } from '../utils/staffRoles.js'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
import { PHONE_PAGE_SIZE } from '../utils/screen.js'
import useIsPhone from '../hooks/useIsPhone.js'
import {
  ACCOUNT_STATUS_FILTERS,
  accountStatusCounts,
  isBlocked,
  isLoginPaused,
  isMe,
  isOnline,
  isSuspended,
  loginPausedText,
  matchesAccountStatus,
  suspendedSince,
} from '../utils/accountStatus.js'
import { accessExpired, accessLabel } from '../utils/accessDeadline.js'
import AccessDeadlineDialog from './AccessDeadlineDialog.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showInfo, showSuccess } from '../utils/notice.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { ACCOUNTS_PART, partsOf, sendInParts } from '../utils/inParts.js'
import PartsProgress from './PartsProgress.jsx'
import { sinceSentence } from '../utils/sinceText.js'
import { RemovedAccountsList } from './RemovedAccounts.jsx'
import useRemovedTotal from '../hooks/useRemovedTotal.js'
import { deleteNote } from '../utils/removedAccounts.js'
import { currentUser } from '../utils/reportFormats.js'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

// «Tú» junto al nombre de quien está mirando la lista (punto 50)
function MeBadge() {
  return <span className="ml-1.5 inline-block rounded-full bg-purple-100 px-1.5 py-0.5 text-[11px] font-semibold text-purple-700 align-middle">Tú</span>
}

// "Hace 12 minutos", "Ayer a las 6:15 p. m.", "El 12 de octubre" (ver utils/sinceText.js;
// antes, a los 8 meses, decía «Hace 240 d»)
function formatLastSeen(lastSeenAt) {
  if (!lastSeenAt) return 'Nunca ha entrado'
  return sinceSentence(lastSeenAt)
}

function CredentialsPanel() {
  // Preguntas (y el código del Admin) en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedCedulas, setSelectedCedulas] = useState(new Set())
  const [generating, setGenerating] = useState(false)
  const [generated, setGenerated] = useState(null)
  // Lo que va de a partes (punto 58): { what, done, total } mientras se generan o restablecen
  const [progress, setProgress] = useState(null)
  const generatedRef = useRef(null)
  const [generatedFormat, setGeneratedFormat] = useState('combined')

  // Filtros compartidos entre las secciones de Líderes y de Usuarios con acceso
  const [leaderSearch, setLeaderSearch] = useState('')
  // El buscador de «Coordinadores sin credenciales» (punto 75)
  const [coordinatorCandidateSearch, setCoordinatorCandidateSearch] = useState('')
  const [coordinatorFilterForLeaders, setCoordinatorFilterForLeaders] = useState('todos')
  const [coordinatorSearch, setCoordinatorSearch] = useState('')
  // Filtro por rol de "Usuarios con acceso" — para ubicar rápido, por ejemplo,
  // a todos los Pedagogos de Afiliados sin tener que leer fila por fila.
  const [roleFilter, setRoleFilter] = useState('todos')

  // Selección para acciones en lote en "Usuarios con acceso"
  const [selectedUserCedulas, setSelectedUserCedulas] = useState(new Set())
  // Todos / Activos / Vence pronto / Suspendidos (ver utils/accountStatus.js), o «Eliminados»
  // (las cuentas de staff eliminadas, para recuperarlas: punto 49)
  const [statusFilter, setStatusFilter] = useState('todos')
  const [removedKey, setRemovedKey] = useState(0)
  const removedTotal = useRemovedTotal('users', removedKey)
  const removedChanged = () => setRemovedKey((n) => n + 1)
  // Confirmación de Suspender o Eliminar: { kind: 'suspend' | 'delete', cedulas, name }
  // (+ coordinators y leaders: los líderes que digitan de los coordinadores elegidos, punto 92)
  const [accountDialog, setAccountDialog] = useState(null)
  const withLeaderDigit = useCampaignHas('leaderDigit')
  const [accountBusy, setAccountBusy] = useState(false)
  // Plazo de acceso: { cedulas, name, many, hasPlazo, withVisor } (ver AccessDeadlineDialog)
  const [plazoDialog, setPlazoDialog] = useState(null)
  const [plazoError, setPlazoError] = useState('')

  // Confirmación "escribe para habilitar" del borrado masivo de TODAS las
  // credenciales — mismo patrón que "Borrar TODO" en Configuración, porque
  // esto también es irreversible y afecta a todo el mundo de una sola vez.
  const [deleteAllConfirmText, setDeleteAllConfirmText] = useState('')

  // Rol elegido en "Crear una cuenta de staff" (ver StaffAccountForm).
  const [staffRoleChoice, setStaffRoleChoice] = useState(STAFF_ROLES[0].role)

  // Carga masiva de staff: un Excel de NOMBRES/APELLIDOS crea varias cuentas
  // del mismo rol de una sola vez — mismas 4 cuentas de arriba, un golpe nada
  // más. Se parsea en el navegador (igual que ExcelUploadCard) y se manda ya
  // como JSON, no como archivo: el backend no necesita leer el Excel, solo
  // crear las cuentas.
  const [staffBulkRole, setStaffBulkRole] = useState('reviewer')
  const [staffBulkRows, setStaffBulkRows] = useState([])
  const [staffBulkFileName, setStaffBulkFileName] = useState('')
  const [staffBulkUploading, setStaffBulkUploading] = useState(false)
  const [staffBulkError, setStaffBulkError] = useState('')

  useEffect(() => {
    loadData()
  }, [])

  // Refresco silencioso cada 30s (sin tocar "loading"), solo para que el estado
  // en línea/desconectado se vaya actualizando mientras tienes esta pantalla abierta
  useVisibleInterval(refreshUsersOnly, 30_000)

  async function loadData() {
    setLoading(true)
    try {
      const [coordsRes, leadersRes, usersRes] = await Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/users')])
      setCoordinators(coordsRes.data)
      setLeaders(leadersRes.data)
      setUsers(usersRes.data)
    } catch (err) {
      console.error('Error cargando datos', err)
    } finally {
      setLoading(false)
    }
  }

  // Igual que loadData, pero solo users y sin tocar el spinner de carga general —
  // para el refresco automático de "quién está en línea"
  async function refreshUsersOnly() {
    try {
      const usersRes = await api.get('/users')
      setUsers(usersRes.data)
    } catch {
      // silencioso — si falla un refresco puntual, el siguiente lo intenta de nuevo
    }
  }

  const cedulasWithUser = useMemo(() => new Set(users.map((u) => u.personCedula)), [users])
  const coordinatorNameByCedula = useMemo(() => {
    const map = {}
    coordinators.forEach((c) => (map[c.personCedula] = `${c.person.firstName} ${c.person.lastName}`))
    return map
  }, [coordinators])
  // El Visor de cada Auxiliar del Visor (helperOf = la cédula de la persona del Visor)
  const visorNameByCedula = useMemo(() => {
    const map = {}
    users.forEach((u) => {
      if (u.role === 'viewer') map[u.personCedula] = `${u.person?.firstName ?? ''} ${u.person?.lastName ?? ''}`.trim() || u.username
    })
    return map
  }, [users])
  const coordinatorCedulaByLeaderCedula = useMemo(() => {
    const map = {}
    leaders.forEach((l) => (map[l.personCedula] = l.coordinatorCedula))
    return map
  }, [leaders])

  const coordinatorCandidates = coordinators.filter(
    (c) => !cedulasWithUser.has(c.personCedula) && matchesWords(coordinatorCandidateSearch, `${c.person.firstName} ${c.person.lastName}`, c.personCedula),
  )

  const leaderCandidates = leaders
    .filter((l) => !cedulasWithUser.has(l.personCedula))
    .filter((l) => coordinatorFilterForLeaders === 'todos' || l.coordinatorCedula === coordinatorFilterForLeaders)
    .filter((l) => matchesWords(leaderSearch, `${l.person.firstName} ${l.person.lastName}`, l.personCedula))

  // Filtro de "Usuarios con acceso": por nombre/cédula/usuario + por coordinador
  // (solo aplica a filas de Líder) + por rol; y encima Todos/Activos/Suspendidos
  // (las cifras de esos tres botones salen de lo filtrado hasta aquí).
  const usersBeforeStatus = users.filter((u) => {
    const matchesSearch = matchesWords(coordinatorSearch, u.person?.firstName, u.person?.lastName, u.personCedula, u.username)

    const matchesRole = roleFilter === 'todos' || u.role === roleFilter

    const matchesCoordinatorFilter =
      coordinatorFilterForLeaders === 'todos' ||
      (u.role === 'leader' && coordinatorCedulaByLeaderCedula[u.personCedula] === coordinatorFilterForLeaders)

    return matchesSearch && matchesRole && matchesCoordinatorFilter
  })
  const statusCounts = accountStatusCounts(usersBeforeStatus)
  const filteredUsers = usersBeforeStatus.filter((u) => matchesAccountStatus(u, statusFilter))

  // Lo mismo que el botón «En línea» (antes contaba a todos los que alguna vez entraron, punto 50)
  const onlineCount = statusCounts.online
  const me = currentUser()

  function toggleSelection(cedula) {
    setSelectedCedulas((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }

  function toggleSelectAll(candidates) {
    setSelectedCedulas((prev) => {
      const next = new Set(prev)
      const allSelected = candidates.every((c) => next.has(c.personCedula))
      candidates.forEach((c) => {
        if (allSelected) next.delete(c.personCedula)
        else next.add(c.personCedula)
      })
      return next
    })
  }

  function toggleUserSelection(cedula) {
    setSelectedUserCedulas((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }

  function toggleSelectAllUsers() {
    setSelectedUserCedulas((prev) => {
      const next = new Set(prev)
      const deletable = filteredUsers.filter((u) => u.role !== 'admin')
      const allSelected = deletable.every((u) => next.has(u.personCedula))
      deletable.forEach((u) => {
        if (allSelected) next.delete(u.personCedula)
        else next.add(u.personCedula)
      })
      return next
    })
  }

  async function handleGenerate() {
    // Todos los marcados, también los que la búsqueda o el filtro de coordinador ya no muestran
    // (el botón los cuenta a todos)
    const candidates = []
    coordinators.forEach((c) => {
      if (!cedulasWithUser.has(c.personCedula) && selectedCedulas.has(c.personCedula))
        candidates.push({ personCedula: c.personCedula, role: 'coordinator' })
    })
    leaders.forEach((l) => {
      if (!cedulasWithUser.has(l.personCedula) && selectedCedulas.has(l.personCedula)) candidates.push({ personCedula: l.personCedula, role: 'leader' })
    })

    if (candidates.length === 0) return

    // De a partes, con avance (punto 58); quien es coordinador y líder va entero en la misma parte
    const parts = partsOf(candidates, ACCOUNTS_PART, (c) => c.personCedula)
    setGenerating(true)
    try {
      const rows = await sendInParts(
        parts,
        (part, info) => api.post('/users/bulk-generate', { candidates: part, part: info }).then((r) => r.data),
        (done, total) => parts.length > 1 && setProgress({ what: 'Generando credenciales', done, total }),
      )
      setGenerated(rows)
      setSelectedCedulas(new Set())
      loadData()
    } catch (err) {
      showPartialFailure('No se pudieron generar las credenciales', err, 'Generar')
    } finally {
      setGenerating(false)
      setProgress(null)
    }
  }

  // Si una parte falla a mitad: lo que ya salió se muestra igual (para descargarlo) y se dice qué hacer
  function showPartialFailure(title, err, again) {
    const done = err?.done ?? []
    if (done.length === 0) {
      showError(title, err)
      return
    }
    setGenerated(done)
    setSelectedCedulas(new Set())
    setSelectedUserCedulas(new Set())
    loadData()
    showError(
      `Se cortó a mitad: van ${done.length.toLocaleString('es-CO')} de ${(err.total ?? done.length).toLocaleString('es-CO')}`,
      err,
      `Las que salieron están arriba: descárgalas ahora. Las demás no: escógelas y toca «${again}» otra vez. Si a alguien le aparece cuenta y no está en la lista de arriba, dale «Contraseña nueva».`,
    )
  }

  function handleStaffBulkFile(e) {
    const file = e.target.files[0]
    if (!file) return

    setStaffBulkError('')
    setStaffBulkRows([])
    setStaffBulkFileName(file.name)

    const reader = new FileReader()
    reader.onload = (event) => {
      const wb = XLSX.read(event.target.result, { type: 'array' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json(sheet)

      const rows = rawRows
        .map((row) => {
          const clean = {}
          for (const key in row) clean[key.trim().toUpperCase()] = row[key]
          return {
            firstName: String(clean.NOMBRES ?? '').trim(),
            lastName: String(clean.APELLIDOS ?? '').trim(),
          }
        })
        .filter((r) => r.firstName || r.lastName)

      if (rows.length === 0) {
        setStaffBulkError('No se encontraron las columnas NOMBRES/APELLIDOS con datos en ese archivo')
      }
      setStaffBulkRows(rows)
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleStaffBulkGenerate() {
    if (staffBulkRows.length === 0) return

    setStaffBulkUploading(true)
    setStaffBulkError('')
    const parts = partsOf(staffBulkRows, ACCOUNTS_PART)
    try {
      const rows = await sendInParts(
        parts,
        (part, info) => api.post('/users/staff/bulk-generate', { role: staffBulkRole, people: part, part: info }).then((r) => r.data),
        (done, total) => parts.length > 1 && setProgress({ what: 'Creando las cuentas', done, total }),
      )
      setGenerated(rows)
      setStaffBulkRows([])
      setStaffBulkFileName('')
      loadData()
      // Los que ya existieron con ese rol: se crearon igual; si son los mismos, se recuperan (punto 49)
      const existed = rows.filter((r) => r.existedBefore).map((r) => `${r.firstName} ${r.lastName}`)
      if (existed.length)
        showInfo(
          existed.length === 1 ? 'Esta persona ya había tenido cuenta' : `${existed.length} personas ya habían tenido cuenta`,
          `${existed.slice(0, 5).join(', ')}${existed.length > 5 ? '…' : ''}: se les creó una cuenta nueva. Si son las mismas personas, recupera sus cuentas de antes en «Eliminados» (con su usuario y su historial) y elimina las nuevas.`,
        )
    } catch (err) {
      if (err?.done?.length) {
        // Se cortó a mitad: las que salieron se muestran arriba; quedan las filas que faltan
        setStaffBulkRows(staffBulkRows.slice(err.sent))
        showPartialFailure('No se pudieron crear las cuentas', err, 'Crear')
      } else setStaffBulkError(err.response?.data?.message || 'Error al generar las credenciales')
    } finally {
      setStaffBulkUploading(false)
      setProgress(null)
    }
  }

  // Abrir Suspender o Eliminar. Si entre los elegidos hay coordinadores con líderes que pueden digitar
  // su propia gente (punto 92), la ventana pregunta qué hacer con ellos antes de seguir.
  function openAccountDialog(dialog) {
    const coordinators = withLeaderDigit
      ? dialog.cedulas.filter((c) => users.find((u) => u.personCedula === c)?.role === 'coordinator').slice(0, 5000)
      : []
    setAccountDialog({ ...dialog, coordinators, leaders: coordinators.length ? null : 0 })
    if (!coordinators.length) return
    api
      .post('/leader-digit/of-coordinators', { cedulas: coordinators })
      .then((res) => setAccountDialog((d) => (d && d.cedulas === dialog.cedulas ? { ...d, leaders: res.data.leaders ?? 0 } : d)))
      .catch(() => setAccountDialog((d) => (d && d.cedulas === dialog.cedulas ? { ...d, leaders: 0 } : d)))
  }

  // «Apagarles digitar también»: después de suspender o eliminar a sus coordinadores
  async function leadersOffAfter(dialog, choice) {
    if (choice !== 'off' || !dialog?.coordinators?.length) return
    try {
      const { data } = await api.post('/leader-digit/off-for-coordinators', { cedulas: dialog.coordinators })
      showSuccess(
        data.leaders === 1 ? 'Su líder ya no puede digitar.' : `Sus ${data.leaders.toLocaleString('es-CO')} líderes ya no pueden digitar.`,
      )
    } catch (err) {
      showError('No se pudo apagarles digitar a sus líderes', err, 'Hazlo en Digitadores › Líderes que digitan.')
    }
  }

  // Eliminar no se puede deshacer (si vuelve, es una cuenta nueva): el diálogo
  // ofrece primero suspender. Sirve para uno o para los marcados.
  async function deleteAccounts(cedulas, choice = '') {
    const dialog = accountDialog
    setAccountBusy(true)
    try {
      await Promise.all(cedulas.map((cedula) => api.delete(`/users/by-cedula/${cedula}`)))
      await leadersOffAfter(dialog, choice)
      setAccountDialog(null)
      setSelectedUserCedulas(new Set())
      loadData()
      removedChanged()
    } catch (err) {
      showError(cedulas.length > 1 ? 'No se pudieron eliminar algunas credenciales' : 'No se pudo eliminar el acceso', err)
    } finally {
      setAccountBusy(false)
    }
  }

  // Plazo de acceso (uno o los marcados): hasta esa fecha y hora pueden
  // entrar; null lo quita. Ampliarlo deja entrar otra vez a quien ya venció.
  async function saveAccessUntil(cedulas, until) {
    setAccountBusy(true)
    setPlazoError('')
    try {
      await api.post('/users/access-until', { cedulas, until: until ? until.toISOString() : null })
      setPlazoDialog(null)
      setSelectedUserCedulas(new Set())
      await refreshUsersOnly()
    } catch (err) {
      setPlazoError(err.response?.data?.message || 'No se pudo guardar el plazo')
    } finally {
      setAccountBusy(false)
    }
  }

  function openPlazo(chosenUsers) {
    setPlazoError('')
    setPlazoDialog({
      cedulas: chosenUsers.map((u) => u.personCedula),
      name: chosenUsers.length === 1 ? fullNameOf(chosenUsers[0]) : howMany(chosenUsers.length),
      many: chosenUsers.length > 1,
      hasPlazo: chosenUsers.some((u) => u.accessUntil),
      // El plazo de un Visor alcanza a sus auxiliares (hallazgo n.º 105): la ventana lo dice
      withVisor: chosenUsers.some((u) => u.role === 'viewer'),
    })
  }

  // Suspender: sale de la app al instante y no puede volver a entrar; nada
  // suyo se borra. Reactivar: vuelve con el mismo usuario y contraseña.
  async function setAccountsSuspended(cedulas, suspend, choice = '') {
    const dialog = accountDialog
    setAccountBusy(true)
    try {
      await api.post(suspend ? '/users/suspend' : '/users/reactivate', { cedulas })
      if (suspend) await leadersOffAfter(dialog, choice)
      setAccountDialog(null)
      setSelectedUserCedulas(new Set())
      await refreshUsersOnly()
    } catch (err) {
      showError(suspend ? 'No se pudo suspender' : 'No se pudo reactivar', err)
    } finally {
      setAccountBusy(false)
    }
  }

  // Desbloquear: quita la pausa por intentos fallidos al entrar (5 seguidos =
  // 15 minutos sin poder entrar); puede volver a intentar de una vez.
  async function unlockLogin(cedulas) {
    setAccountBusy(true)
    try {
      await api.post('/users/unlock-login', { cedulas })
      setSelectedUserCedulas(new Set())
      await refreshUsersOnly()
    } catch (err) {
      showError('No se pudo desbloquear', err)
    } finally {
      setAccountBusy(false)
    }
  }

  // Contraseña nueva a todos los marcados (nunca a un Admin ni a un Visor: esas van
  // una por una, con el código). Las nuevas salen arriba, para descargarlas y repartirlas.
  async function handleBulkResetPasswords() {
    if (selectedUserCedulas.size === 0) return
    const n = selectedUserCedulas.size
    // Pregunta y genera en la misma ventana (ver ConfirmDialog)
    const parts = partsOf(Array.from(selectedUserCedulas), ACCOUNTS_PART)
    let partial = null
    const data = await confirm({
      title: `¿Contraseña nueva para ${n === 1 ? '1 persona' : `${n.toLocaleString('es-CO')} personas`}?`,
      message: 'La que tienen hoy deja de servir: tendrás que entregarles la nueva (sale la lista para descargar en Excel o PDF).',
      confirmLabel: 'Dar contraseña nueva',
      busyLabel: 'Generando…',
      // De a partes, con avance (punto 58)
      action: () =>
        sendInParts(
          parts,
          (part, info) => api.post('/users/bulk-reset-password', { cedulas: part, part: info }).then((r) => r.data),
          (done, total) => parts.length > 1 && setProgress({ what: 'Dando contraseñas nuevas', done, total }),
        )
          .catch((err) => {
            partial = err
            throw err
          })
          .finally(() => setProgress(null)),
    })
    if (!data) {
      // Si se cortó a mitad, las que sí salieron se muestran igual
      if (partial?.done?.length) showPartialFailure('No se pudieron dar todas las contraseñas', partial, 'Contraseña nueva')
      return
    }
    setGenerated(data)
    setSelectedUserCedulas(new Set())
  }

  // Las contraseñas nuevas salen en el recuadro de arriba: si se generaron
  // desde la lista (más abajo), se lleva la pantalla hasta allá para verlas.
  useEffect(() => {
    if (generated) generatedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [generated])

  // Quita el acceso a TODO el mundo excepto Admin, sin importar el filtro/búsqueda
  // actual de la tabla — a diferencia de "Eliminar acceso" de los marcados, que solo borra lo
  // seleccionado a mano.
  async function handleDeleteAllAccess() {
    if (deleteAllConfirmText !== 'BORRAR CREDENCIALES') return
    const targets = users.filter((u) => u.role !== 'admin')
    if (targets.length === 0) return
    // Como los demás borrados grandes: con el código de seguridad, un respaldo antes
    // y todo de una vez en el servidor (antes iba una petición por cuenta)
    const done = await confirm({
      title: `¿Quitar el acceso a ${targets.length.toLocaleString('es-CO')} ${targets.length === 1 ? 'credencial' : 'credenciales'}?`,
      message:
        'Todas las que no son de Admin. Las personas y sus datos se quedan; solo se van las cuentas. Las de staff quedan en «Eliminados», para recuperarlas de una en una. Antes se guarda un respaldo.',
      confirmLabel: 'Quitar el acceso',
      danger: true,
      code: true,
      busyLabel: 'Borrando…',
      action: (specialCode) => api.post('/users/delete-all-access', { specialCode }).then((r) => r.data),
      done: (d) =>
        `${d.deleted === 1 ? 'Se quitó el acceso a 1 credencial.' : `Se quitó el acceso a ${d.deleted.toLocaleString('es-CO')} credenciales.`}${
          d.recoverable ? ` ${d.recoverable === 1 ? 'La de staff quedó' : `Las ${d.recoverable.toLocaleString('es-CO')} de staff quedaron`} en «Eliminados».` : ''
        }`,
    })
    if (done) {
      setDeleteAllConfirmText('')
      setSelectedUserCedulas(new Set())
    }
    loadData()
    removedChanged()
  }

  async function handleResetPassword(personCedula, role) {
    // La cuenta de Admin y la del Visor piden el código de seguridad, en una ventana de la app
    // (la del Visor, porque con su contraseña se leen sus notas, que son privadas)
    if (role === 'admin' || role === 'viewer') {
      const data = await confirm({
        title: role === 'admin' ? '¿Contraseña nueva para la cuenta de Admin?' : '¿Contraseña nueva para el Visor?',
        message:
          role === 'admin'
            ? 'La que tiene hoy deja de servir.'
            : 'La que tiene hoy deja de servir. Pide el código porque con ella se leen sus notas, que son privadas.',
        confirmLabel: 'Dar contraseña nueva',
        code: true,
        busyLabel: 'Generando…',
        action: (specialCode) => api.patch(`/users/by-cedula/${personCedula}/reset-password`, { specialCode }).then((r) => r.data),
      })
      if (data) {
        // Su propia cuenta: el servidor manda un pase nuevo para este equipo (sigue
        // adentro; sus otras sesiones se cierran)
        const { access_token: keepHere, ...shown } = data
        if (keepHere) localStorage.setItem('token', keepHere)
        setGenerated([{ ...shown, success: true }])
      }
      return
    }

    try {
      const response = await api.patch(`/users/by-cedula/${personCedula}/reset-password`)
      setGenerated([{ ...response.data, success: true }])
    } catch (err) {
      showError('No se pudo restablecer la contraseña', err)
    }
  }

  function generatedToRows() {
    return generated
      .filter((g) => g.success)
      .map((g) => ({
        Rol: rolesLabel(g.roles, g.role),
        Nombre: `${g.firstName} ${g.lastName}`,
        Cédula: g.personCedula,
        Usuario: g.username,
        Contraseña: g.password,
      }))
  }

  // Agrupa las credenciales recién generadas por Coordinador — los Líderes quedan
  // en la hoja/página de SU coordinador; los Coordinadores (y Admin) van en un grupo aparte
  function generatedToGroups() {
    const successful = generated.filter((g) => g.success)
    const groupMap = new Map()

    successful.forEach((g) => {
      let groupKey, groupLabel

      if (g.role === 'leader') {
        const coordCedula = coordinatorCedulaByLeaderCedula[g.personCedula]
        const coordName = coordinatorNameByCedula[coordCedula]
        groupKey = coordCedula || 'sin-coordinador'
        groupLabel = coordName ? `Coordinador: ${coordName}` : 'Sin coordinador asignado'
      } else if (g.role === 'reviewer') {
        groupKey = 'revisores-nuevos'
        groupLabel = 'Revisores de fotos (nuevos)'
      } else if (g.role === 'pedagogo') {
        groupKey = 'pedagogos-nuevos'
        groupLabel = 'Pedagogos (nuevos)'
      } else if (g.role === 'pedagogo_afiliados') {
        groupKey = 'pedagogos-afiliados-nuevos'
        groupLabel = 'Pedagogos de Afiliados (nuevos)'
      } else if (g.role === 'supervisor') {
        groupKey = 'supervisores-nuevos'
        groupLabel = 'Supervisores (nuevos)'
      } else if (g.role === 'viewer') {
        groupKey = 'visores-nuevos'
        groupLabel = 'Visores (nuevos)'
      } else if (g.role === 'llamador') {
        groupKey = 'llamadores-nuevos'
        groupLabel = 'Llamadores (nuevos)'
      } else {
        groupKey = 'coordinadores-nuevos'
        groupLabel = 'Coordinadores (nuevos)'
      }

      if (!groupMap.has(groupKey)) {
        groupMap.set(groupKey, { label: groupLabel, rows: [] })
      }

      groupMap.get(groupKey).rows.push({
        Rol: rolesLabel(g.roles, g.role),
        Nombre: `${g.firstName} ${g.lastName}`,
        Cédula: g.personCedula,
        Usuario: g.username,
        Contraseña: g.password,
      })
    })

    return Array.from(groupMap.entries()).map(([key, { label, rows }]) => ({
      sheetName: `${label} ${key.slice(-4)}`,
      sectionTitle: label,
      rows,
    }))
  }

  async function downloadExcel() {
    const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
    if (generatedFormat === 'combined') {
      exportToExcel(generatedToRows(), 'Credenciales', `credenciales_${todayStamp()}.xlsx`)
    } else {
      exportGroupedToExcel(generatedToGroups(), `credenciales_${todayStamp()}.xlsx`)
    }
    setGenerated(null)
  }

  async function downloadPdf() {
    const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (generatedFormat === 'combined') {
      exportToPdf('Credenciales Generadas', generatedToRows(), `credenciales_${todayStamp()}.pdf`)
    } else {
      exportGroupedToPdf('Credenciales Generadas', generatedToGroups(), `credenciales_${todayStamp()}.pdf`)
    }
    setGenerated(null)
  }

  const phone = useIsPhone()
  // En el celular, la lista de usuarios va como tarjetas y de a 30 (con más de
  // mil cuentas eran decenas de pantallas); en computador la tabla sigue igual.
  const {
    visible: phoneUsers,
    remaining: phoneUsersRemaining,
    showMore: showMorePhoneUsers,
  } = useShowMore(filteredUsers, `${coordinatorSearch}|${roleFilter}|${coordinatorFilterForLeaders}|${statusFilter}`, PHONE_PAGE_SIZE)
  // En computador, la tabla de a 100 (con 3.000 líderes con cuenta eran decenas de miles de
  // elementos en la página, punto 58); «Seleccionar todos los filtrados» sigue siendo con todos
  const {
    visible: deskUsers,
    remaining: deskUsersRemaining,
    showMore: showMoreDeskUsers,
  } = useShowMore(filteredUsers, `${coordinatorSearch}|${roleFilter}|${coordinatorFilterForLeaders}|${statusFilter}`, DESK_PAGE_SIZE)
  const selectableFilteredUsers = filteredUsers.filter((u) => u.role !== 'admin')
  const selectedUsers = users.filter((u) => selectedUserCedulas.has(u.personCedula))
  const selectedActive = selectedUsers.filter((u) => !isSuspended(u)).map((u) => u.personCedula)
  const selectedSuspended = selectedUsers.filter(isSuspended).map((u) => u.personCedula)
  const selectedPaused = selectedUsers.filter((u) => isLoginPaused(u) && !isBlocked(u)).map((u) => u.personCedula)
  const fullNameOf = (u) => titleCaseName(`${u.person?.firstName ?? ''} ${u.person?.lastName ?? ''}`)
  const howMany = (n) => (n === 1 ? '1 persona' : `${n} personas`)
  const allFilteredSelected =
    selectableFilteredUsers.length > 0 && selectableFilteredUsers.every((u) => selectedUserCedulas.has(u.personCedula))

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando...</div>
  }

  return (
    <div>
      {confirmDialog}
      <PartsProgress progress={progress} />
      <h2 className="text-lg font-bold text-gray-800 mb-1">Generar credenciales</h2>
      <p className="text-sm text-gray-600 mb-4">
        Crea usuario y contraseña automáticos para Coordinadores y Líderes que todavía no tienen acceso al sistema.
      </p>

      {generated && (
        <div ref={generatedRef} className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-4 scroll-mt-4">
          <div className="flex justify-between items-center mb-2">
            <p className="text-sm font-medium text-yellow-800">⚠ Guarda esto ahora — las contraseñas no se pueden volver a ver después</p>
            <button
              onClick={() => setGenerated(null)}
              className="text-yellow-700 text-xs px-2 py-1.5 rounded hover:bg-yellow-100"
              title="Ocultar"
            >
              ✕
            </button>
          </div>

          <div className="flex gap-4 mb-2 text-sm">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="generatedFormat"
                checked={generatedFormat === 'combined'}
                onChange={() => setGeneratedFormat('combined')}
                className="accent-yellow-600"
              />
              <span className="text-yellow-800">Todo junto</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="generatedFormat"
                checked={generatedFormat === 'separate'}
                onChange={() => setGeneratedFormat('separate')}
                className="accent-yellow-600"
              />
              <span className="text-yellow-800">Por coordinador (para repartir a cada uno)</span>
            </label>
          </div>

          <div className="flex gap-2 mb-2">
            <button onClick={downloadExcel} className="bg-yellow-600 text-white text-xs px-3 py-1.5 rounded hover:bg-yellow-700">
              Ver Excel
            </button>
            <button onClick={downloadPdf} className="bg-yellow-700 text-white text-xs px-3 py-1.5 rounded hover:bg-yellow-800">
              Ver PDF
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto border border-yellow-100 rounded bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Nombre</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Rol</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Usuario</th>
                  <th className="text-left px-3 py-2 font-medium text-gray-600">Contraseña</th>
                </tr>
              </thead>
              <tbody>
                {generated.map((g, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-gray-700">
                      {g.success
                        ? `${g.firstName} ${g.lastName}`
                        : g.personCedula || `${g?.firstName ?? ''} ${g?.lastName ?? ''}`.trim() || '—'}
                    </td>
                    <td className="px-3 py-2 text-gray-600">{rolesLabel(g.roles, g.role)}</td>
                    <td className="px-3 py-2 font-mono text-gray-800">{g.success ? g.username : '—'}</td>
                    <td className="px-3 py-2 font-mono text-gray-800">
                      {g.success ? g.password : <span className="text-red-500">{g.message}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <StaffAccountForm
        role={staffRoleChoice}
        onRoleChange={setStaffRoleChoice}
        onCreated={(account) => {
          setGenerated([{ ...account, success: true }])
          loadData()
        }}
        onRecovered={() => {
          refreshUsersOnly()
          removedChanged()
        }}
      />

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Carga masiva de staff</p>
        <p className="text-xs text-gray-400 mb-3">
          Sube un Excel con las columnas <span className="text-green-700">NOMBRES</span> y <span className="text-green-700">APELLIDOS</span>{' '}
          para crear de un golpe varias cuentas del mismo rol (Revisor, Pedagogo de Líderes, Pedagogo de Afiliados, Supervisor, Visor o
          Llamador) — igual que crearlas una por una arriba.
        </p>

        <div className="flex flex-wrap items-end gap-2 mb-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Rol</label>
            <select
              value={staffBulkRole}
              onChange={(e) => setStaffBulkRole(e.target.value)}
              disabled={staffBulkUploading}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              {STAFF_ROLES.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Excel (NOMBRES, APELLIDOS)</label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={handleStaffBulkFile}
              disabled={staffBulkUploading}
              className="text-sm text-gray-600"
            />
          </div>
        </div>

        {staffBulkError && <p className="text-xs text-red-600 mb-2">{staffBulkError}</p>}

        {staffBulkRows.length > 0 && (
          <div className="bg-green-50 border border-green-200 rounded p-3 mb-2">
            <p className="text-sm text-green-700 font-medium">
              ✓ {staffBulkFileName} — {staffBulkRows.length} persona
              {staffBulkRows.length !== 1 ? 's' : ''} detectada
              {staffBulkRows.length !== 1 ? 's' : ''}
            </p>
          </div>
        )}

        <button
          onClick={handleStaffBulkGenerate}
          disabled={staffBulkRows.length === 0 || staffBulkUploading}
          className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {staffBulkUploading
            ? 'Creando...'
            : `Crear ${staffBulkRows.length || ''} cuenta${staffBulkRows.length === 1 ? '' : 's'} y generar credenciales`}
        </button>
      </div>

      {/* Filtro por Coordinador — afecta tanto la lista de Líderes sin credenciales como la tabla de Usuarios con acceso */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <select
          value={coordinatorFilterForLeaders}
          onChange={(e) => setCoordinatorFilterForLeaders(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los coordinadores</option>
          {coordinators.map((c) => (
            <option key={c.personCedula} value={c.personCedula}>
              {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
            </option>
          ))}
        </select>
        <p className="text-xs text-gray-400 sm:self-center">Filtra los líderes (arriba y abajo) por su coordinador</p>
      </div>

      <CandidateSection
        title="Coordinadores sin credenciales"
        candidates={coordinatorCandidates}
        selectedCedulas={selectedCedulas}
        onToggle={toggleSelection}
        onToggleAll={() => toggleSelectAll(coordinatorCandidates)}
        search={coordinatorCandidateSearch}
        onSearchChange={setCoordinatorCandidateSearch}
      />

      <CandidateSection
        title="Líderes sin credenciales"
        candidates={leaderCandidates}
        selectedCedulas={selectedCedulas}
        onToggle={toggleSelection}
        onToggleAll={() => toggleSelectAll(leaderCandidates)}
        search={leaderSearch}
        onSearchChange={setLeaderSearch}
        filtered={coordinatorFilterForLeaders !== 'todos'}
      />

      <button
        onClick={handleGenerate}
        disabled={selectedCedulas.size === 0 || generating}
        className="bg-purple-600 text-white px-4 py-2 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed mb-6"
      >
        {generating ? 'Generando...' : `Generar credenciales (${selectedCedulas.size.toLocaleString('es-CO')} seleccionados)`}
      </button>

      <hr className="border-gray-200 mb-6" />

      {/* Los Auxiliares del Visor (punto 60): cada Visor con los suyos */}
      <VisorAuxCard />

      <h3 className="text-md font-bold text-gray-800 mb-3">Usuarios con acceso</h3>

      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <input
          type="text"
          placeholder="Buscar por nombre, cédula o usuario..."
          value={coordinatorSearch}
          onChange={(e) => setCoordinatorSearch(e.target.value)}
          className="sm:flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los roles</option>
          <option value="admin">Admin</option>
          <option value="coordinator">Coordinador</option>
          <option value="ayudante">Ayudante de coordinador</option>
          <option value="leader">Líder</option>
          <option value="digitador">Digitador</option>
          <option value="reviewer">Revisor</option>
          <option value="pedagogo">Pedagogo de Líderes</option>
          <option value="pedagogo_afiliados">Pedagogo de Afiliados</option>
          <option value="supervisor">Supervisor</option>
          <option value="viewer">Visor</option>
          <option value="visor_aux">Auxiliar del Visor</option>
          <option value="llamador">Llamador</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-2" role="group" aria-label="Estado de la cuenta">
        {ACCOUNT_STATUS_FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setStatusFilter(id)}
            aria-pressed={statusFilter === id}
            className={`h-8 px-3 rounded-full border text-sm ${
              id === 'online'
                ? statusFilter === id
                  ? 'bg-green-600 text-white border-green-600'
                  : 'bg-white text-green-700 border-green-300 hover:bg-green-50'
                : statusFilter === id
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
            }`}
          >
            {label} <span className="font-semibold">{statusCounts[id].toLocaleString('es-CO')}</span>
          </button>
        ))}
        <span aria-hidden="true" className="hidden sm:inline-block w-px h-6 bg-gray-300 mx-1" />
        <button
          type="button"
          onClick={() => setStatusFilter('eliminados')}
          aria-pressed={statusFilter === 'eliminados'}
          className={`h-8 px-3 rounded-full border text-sm ${
            statusFilter === 'eliminados' ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
          }`}
        >
          Eliminados <span className="font-semibold">{removedTotal.toLocaleString('es-CO')}</span>
        </button>
      </div>

      {statusFilter === 'eliminados' ? (
        <RemovedAccountsList
          base="users"
          search={coordinatorSearch}
          role={roleFilter === 'todos' ? '' : roleFilter}
          onRecovered={() => {
            refreshUsersOnly()
            removedChanged()
          }}
        />
      ) : (
        <>
      {selectedUserCedulas.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3 bg-white rounded-lg shadow px-3 py-2">
          <span className="text-sm font-medium text-gray-800 mr-1">
            {selectedUserCedulas.size === 1 ? '1 marcado' : `${selectedUserCedulas.size.toLocaleString('es-CO')} marcados`}
          </span>
          <button
            onClick={handleBulkResetPasswords}
            className="bg-amber-600 text-white text-sm px-3 py-2 rounded hover:bg-amber-700 disabled:opacity-50"
          >
            Restablecer contraseña ({selectedUserCedulas.size.toLocaleString('es-CO')})
          </button>
          <button
            onClick={() => openPlazo(selectedUsers)}
            className="bg-purple-700 text-white text-sm px-3 py-2 rounded hover:bg-purple-800"
          >
            Poner plazo ({selectedUserCedulas.size})
          </button>
          {selectedActive.length > 0 && (
            <button
              onClick={() => openAccountDialog({ kind: 'suspend', cedulas: selectedActive, name: howMany(selectedActive.length) })}
              className="bg-amber-800 text-white text-sm px-3 py-2 rounded hover:bg-amber-900"
            >
              Suspender ({selectedActive.length})
            </button>
          )}
          {selectedPaused.length > 0 && (
            <button
              onClick={() => unlockLogin(selectedPaused)}
              disabled={accountBusy}
              className="bg-green-600 text-white text-sm px-3 py-2 rounded hover:bg-green-700 disabled:opacity-50"
            >
              Desbloquear ({selectedPaused.length})
            </button>
          )}
          {selectedSuspended.length > 0 && (
            <button
              onClick={() => setAccountsSuspended(selectedSuspended, false)}
              disabled={accountBusy}
              className="bg-green-600 text-white text-sm px-3 py-2 rounded hover:bg-green-700 disabled:opacity-50"
            >
              Reactivar ({selectedSuspended.length})
            </button>
          )}
          <button
            onClick={() =>
              openAccountDialog({ kind: 'delete', cedulas: Array.from(selectedUserCedulas), name: howMany(selectedUserCedulas.size) })
            }
            className="bg-red-600 text-white text-sm px-3 py-2 rounded hover:bg-red-700"
          >
            Eliminar acceso ({selectedUserCedulas.size.toLocaleString('es-CO')})
          </button>
        </div>
      )}

      <p className="text-xs text-gray-500 mb-2">
        Mostrando {filteredUsers.length.toLocaleString('es-CO')} de {users.length.toLocaleString('es-CO')} ·{' '}
        <button
          type="button"
          onClick={() => setStatusFilter('online')}
          className="text-green-600 font-medium underline"
          title="Ver solo los que están en línea"
        >
          {onlineCount} en línea ahora
        </button>
      </p>

      {/* Celular: tarjetas */}
      {phone && (
        <div>
          {selectableFilteredUsers.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-gray-600 mb-2 px-1">
              <input type="checkbox" onChange={toggleSelectAllUsers} checked={allFilteredSelected} className="accent-purple-600 w-5 h-5" />
              Seleccionar todos los filtrados ({selectableFilteredUsers.length.toLocaleString('es-CO')})
            </label>
          )}
          <div className="space-y-2">
            {phoneUsers.map((u) => (
              <div key={u.id} className={`rounded-lg shadow px-4 py-3 ${isBlocked(u) ? 'bg-gray-50' : 'bg-white'}`}>
                <div className="flex items-start gap-3">
                  {u.role !== 'admin' ? (
                    <input
                      type="checkbox"
                      checked={selectedUserCedulas.has(u.personCedula)}
                      onChange={() => toggleUserSelection(u.personCedula)}
                      className="accent-purple-600 w-5 h-5 mt-0.5 shrink-0"
                      aria-label="Seleccionar"
                    />
                  ) : (
                    <span className="w-5 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <PersonLink cedula={u.personCedula} className="font-medium">
                          {titleCaseName(`${u.person?.firstName ?? ''} ${u.person?.lastName ?? ''}`)}
                        </PersonLink>
                        {isMe(u, me) && <MeBadge />}
                      </span>
                      {isSuspended(u) ? (
                        <SuspendedBadge />
                      ) : accessExpired(u) ? (
                        <SuspendedBadge text="⏱ Plazo vencido" />
                      ) : isLoginPaused(u) ? (
                        <PausedBadge />
                      ) : isOnline(u) ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-green-600 text-xs font-medium">
                          <span className="w-2 h-2 rounded-full bg-green-500"></span>
                          En línea
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center gap-1 text-gray-400 text-xs">
                          <span className="w-2 h-2 rounded-full bg-gray-300"></span>
                          {formatLastSeen(u.lastSeenAt)}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600">
                      CC {u.personCedula} · <span className="font-mono text-gray-700">{u.username}</span>
                    </p>
                    <p className="text-sm text-gray-500">
                      {roleLabel(u.role)}
                      {u.role === 'leader' &&
                        coordinatorNameByCedula[coordinatorCedulaByLeaderCedula[u.personCedula]] &&
                        ` · Coord. ${coordinatorNameByCedula[coordinatorCedulaByLeaderCedula[u.personCedula]]}`}
                      {u.role === 'ayudante' && coordinatorNameByCedula[u.helperOf] && ` · de ${coordinatorNameByCedula[u.helperOf]}`}
                      {u.role === 'visor_aux' && visorNameByCedula[u.helperOf] && ` · de ${visorNameByCedula[u.helperOf]}`}
                      {isSuspended(u) && ` · ${suspendedSince(u)}`}
                    </p>
                    {u.accessUntil && <PlazoPill user={u} />}
                    {isLoginPaused(u) && !isBlocked(u) && (
                      <p className="text-xs text-orange-700 mt-1">Muchos intentos fallidos al entrar · {loginPausedText(u)}</p>
                    )}
                    <div className="flex flex-wrap gap-2 mt-2">
                      {isLoginPaused(u) && !isBlocked(u) && (
                        <button
                          onClick={() => unlockLogin([u.personCedula])}
                          disabled={accountBusy}
                          className="text-white bg-green-600 text-sm border border-green-600 rounded px-3 py-1.5 disabled:opacity-50"
                        >
                          Desbloquear
                        </button>
                      )}
                      {isSuspended(u) ? (
                        <button
                          onClick={() => setAccountsSuspended([u.personCedula], false)}
                          disabled={accountBusy}
                          className="text-white bg-green-600 text-sm border border-green-600 rounded px-3 py-1.5 disabled:opacity-50"
                        >
                          Reactivar
                        </button>
                      ) : accessExpired(u) ? (
                        <button
                          onClick={() => openPlazo([u])}
                          className="text-white bg-green-600 text-sm border border-green-600 rounded px-3 py-1.5"
                        >
                          Ampliar plazo
                        </button>
                      ) : (
                        <button
                          onClick={() => handleResetPassword(u.personCedula, u.role)}
                          className="text-blue-700 text-sm border border-blue-200 rounded px-3 py-1.5"
                        >
                          Restablecer
                        </button>
                      )}
                      {u.role !== 'admin' && !isBlocked(u) && (
                        <button
                          onClick={() => openPlazo([u])}
                          className="text-purple-700 text-sm border border-purple-200 rounded px-3 py-1.5"
                        >
                          Plazo
                        </button>
                      )}
                      {u.role !== 'admin' && !isBlocked(u) && (
                        <button
                          onClick={() => openAccountDialog({ kind: 'suspend', cedulas: [u.personCedula], name: fullNameOf(u) })}
                          className="text-amber-700 text-sm border border-amber-300 rounded px-3 py-1.5"
                        >
                          Suspender
                        </button>
                      )}
                      {u.role !== 'admin' && (
                        <button
                          onClick={() => openAccountDialog({ kind: 'delete', cedulas: [u.personCedula], name: fullNameOf(u) })}
                          className="text-red-700 text-sm border border-red-200 rounded px-3 py-1.5"
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <ShowMoreButton remaining={phoneUsersRemaining} onClick={showMorePhoneUsers} />
        </div>
      )}

      {/* Computador: tabla */}
      {!phone && (
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3">
                  <input
                    type="checkbox"
                    onChange={toggleSelectAllUsers}
                    checked={
                      filteredUsers.filter((u) => u.role !== 'admin').length > 0 &&
                      filteredUsers.filter((u) => u.role !== 'admin').every((u) => selectedUserCedulas.has(u.personCedula))
                    }
                    className="accent-purple-600"
                  />
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Nombre</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Usuario</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Rol</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Estado</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Plazo</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {deskUsers.map((u) => (
                <tr key={u.id} className={`border-t border-gray-100 ${isBlocked(u) ? 'bg-gray-50 text-gray-500' : 'hover:bg-gray-50'}`}>
                  <td className="px-4 py-3">
                    {u.role !== 'admin' && (
                      <input
                        type="checkbox"
                        checked={selectedUserCedulas.has(u.personCedula)}
                        onChange={() => toggleUserSelection(u.personCedula)}
                        className="accent-purple-600"
                      />
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-800">
                    <PersonLink cedula={u.personCedula}>
                      {titleCaseName(`${u.person?.firstName ?? ''} ${u.person?.lastName ?? ''}`)}
                    </PersonLink>
                    {isMe(u, me) && <MeBadge />}
                    {/* La cédula va debajo del nombre: así cabe Acciones sin correr la tabla de lado */}
                    <span className="block text-xs text-gray-400 whitespace-nowrap">CC {u.personCedula}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-gray-700 whitespace-nowrap">{u.username}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {roleLabel(u.role)}
                    {/* El coordinador del líder, debajo del rol: así cabe la columna de Plazo */}
                    {u.role === 'leader' && coordinatorNameByCedula[coordinatorCedulaByLeaderCedula[u.personCedula]] && (
                      <span className="block text-xs text-gray-400">
                        Coord. {coordinatorNameByCedula[coordinatorCedulaByLeaderCedula[u.personCedula]]}
                      </span>
                    )}
                    {/* El Ayudante: de qué coordinador es (ver Cargas › Digitadores › Coordinadores) */}
                    {u.role === 'ayudante' && coordinatorNameByCedula[u.helperOf] && (
                      <span className="block text-xs text-gray-400">de {coordinatorNameByCedula[u.helperOf]}</span>
                    )}
                    {/* El Auxiliar del Visor: de qué Visor es (ver «Auxiliares del Visor» arriba) */}
                    {u.role === 'visor_aux' && visorNameByCedula[u.helperOf] && (
                      <span className="block text-xs text-gray-400">de {visorNameByCedula[u.helperOf]}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {isSuspended(u) ? (
                      <>
                        <SuspendedBadge />
                        <span className="block text-xs text-gray-400 mt-0.5">{suspendedSince(u)}</span>
                      </>
                    ) : accessExpired(u) ? (
                      <SuspendedBadge text="⏱ Plazo vencido" />
                    ) : isLoginPaused(u) ? (
                      <>
                        <PausedBadge />
                        <span className="block text-xs text-gray-400 mt-0.5">{loginPausedText(u)}</span>
                      </>
                    ) : isOnline(u) ? (
                      <span className="inline-flex items-center gap-1 text-green-600 text-xs font-medium">
                        <span className="w-2 h-2 rounded-full bg-green-500"></span>
                        En línea
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-gray-400 text-xs" title={formatLastSeen(u.lastSeenAt)}>
                        <span className="w-2 h-2 rounded-full bg-gray-300"></span>
                        {formatLastSeen(u.lastSeenAt)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-xs">{u.role === 'admin' ? '—' : <PlazoText user={u} />}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex gap-3">
                      {isLoginPaused(u) && !isBlocked(u) && (
                        <button
                          onClick={() => unlockLogin([u.personCedula])}
                          disabled={accountBusy}
                          className="text-green-700 text-xs font-semibold hover:underline disabled:opacity-50"
                        >
                          Desbloquear
                        </button>
                      )}
                      {isSuspended(u) ? (
                        <button
                          onClick={() => setAccountsSuspended([u.personCedula], false)}
                          disabled={accountBusy}
                          className="text-green-700 text-xs font-semibold hover:underline disabled:opacity-50"
                        >
                          Reactivar
                        </button>
                      ) : accessExpired(u) ? (
                        <button onClick={() => openPlazo([u])} className="text-green-700 text-xs font-semibold hover:underline">
                          Ampliar plazo
                        </button>
                      ) : (
                        <button
                          onClick={() => handleResetPassword(u.personCedula, u.role)}
                          className="text-blue-600 text-xs hover:underline"
                        >
                          Restablecer
                        </button>
                      )}
                      {u.role !== 'admin' && !isBlocked(u) && (
                        <button onClick={() => openPlazo([u])} className="text-purple-700 text-xs hover:underline">
                          Plazo
                        </button>
                      )}
                      {u.role !== 'admin' && !isBlocked(u) && (
                        <button
                          onClick={() => openAccountDialog({ kind: 'suspend', cedulas: [u.personCedula], name: fullNameOf(u) })}
                          className="text-amber-700 text-xs hover:underline"
                        >
                          Suspender
                        </button>
                      )}
                      {u.role !== 'admin' && (
                        <button
                          onClick={() => openAccountDialog({ kind: 'delete', cedulas: [u.personCedula], name: fullNameOf(u) })}
                          className="text-red-600 text-xs hover:underline"
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 pb-3">
            <ShowMoreButton remaining={deskUsersRemaining} onClick={showMoreDeskUsers} />
          </div>
        </div>
      )}

      {filteredUsers.length === 0 && <p className="text-center text-gray-400 py-8">No se encontraron usuarios con ese filtro</p>}
        </>
      )}

      {plazoDialog && (
        <AccessDeadlineDialog
          name={plazoDialog.name}
          many={plazoDialog.many}
          hasPlazo={plazoDialog.hasPlazo}
          withVisor={plazoDialog.withVisor}
          busy={accountBusy}
          error={plazoError}
          onCancel={() => setPlazoDialog(null)}
          onSave={(until) => saveAccessUntil(plazoDialog.cedulas, until)}
          onRemove={() => saveAccessUntil(plazoDialog.cedulas, null)}
        />
      )}

      {accountDialog && (
        <AccountDialog
          dialog={accountDialog}
          roles={accountDialog.cedulas.map((c) => users.find((u) => u.personCedula === c)?.role).filter(Boolean)}
          activeCedulas={accountDialog.cedulas.filter((c) => !isBlocked(users.find((u) => u.personCedula === c)))}
          busy={accountBusy}
          onCancel={() => setAccountDialog(null)}
          onSuspend={(cedulas, choice) => setAccountsSuspended(cedulas, true, choice)}
          onDelete={(cedulas, choice) => deleteAccounts(cedulas, choice)}
        />
      )}

      <div className="bg-white rounded-lg shadow p-4 mt-6 border-2 border-red-300">
        <p className="font-medium text-red-700 mb-1">⚠ Borrar TODAS las credenciales</p>
        <p className="text-xs text-gray-500 mb-3">
          Quita el acceso de TODOS los Coordinadores, Líderes, Revisores, Pedagogos (de Líderes y de Afiliados), Supervisores, Visores,
          Llamadores, Digitadores y Ayudantes ({users.filter((u) => u.role !== 'admin').length.toLocaleString('es-CO')} en total) — la cuenta
          de Admin nunca se toca. Nadie más va a poder iniciar sesión hasta que generes credenciales nuevas. Las cuentas de staff quedan en
          «Eliminados»: las puedes recuperar de una en una. Antes de borrar te pide el código de seguridad y guarda un respaldo.
        </p>

        <label className="text-xs text-gray-600 block mb-1">
          Escribe <strong>BORRAR CREDENCIALES</strong> para habilitar el botón:
        </label>
        <input
          type="text"
          value={deleteAllConfirmText}
          onChange={(e) => setDeleteAllConfirmText(e.target.value)}
          className="w-full border border-red-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-red-400"
          placeholder="BORRAR CREDENCIALES"
        />

        <button
          onClick={handleDeleteAllAccess}
          disabled={deleteAllConfirmText !== 'BORRAR CREDENCIALES'}
          className="bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Borrar todas las credenciales (menos Admin)
        </button>
      </div>
    </div>
  )
}

const CANDIDATES_STEP = 50
const DESK_PAGE_SIZE = 100

function CandidateSection({ title, candidates, selectedCedulas, onToggle, onToggleAll, search, onSearchChange, filtered = false }) {
  const hasSearch = onSearchChange !== undefined
  // De a 50 (con 2.500 líderes sin cuenta la página se ponía lenta, sobre todo en el celular; punto 58).
  // «Seleccionar todos» marca a todos los de la lista, también a los que no se ven todavía.
  const { visible, remaining, showMore } = useShowMore(candidates, `${search ?? ''}|${candidates.length}`, CANDIDATES_STEP)
  const allSelected = candidates.length > 0 && candidates.every((c) => selectedCedulas.has(c.personCedula))

  return (
    <div className="bg-white rounded-lg shadow p-4 mb-4">
      <div className="flex justify-between items-center mb-2">
        <p className="text-sm font-medium text-gray-700">
          {title} <span className="text-gray-400">({candidates.length.toLocaleString('es-CO')})</span>
        </p>
        {candidates.length > 0 && (
          <button onClick={onToggleAll} className="text-xs text-purple-600 hover:underline">
            {allSelected ? 'Deseleccionar todos' : `Seleccionar todos${candidates.length > CANDIDATES_STEP ? ` (${candidates.length.toLocaleString('es-CO')})` : ''}`}
          </button>
        )}
      </div>

      {hasSearch && (
        <input
          type="text"
          placeholder="Buscar por nombre o cédula..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
      )}

      {candidates.length === 0 ? (
        <p className="text-xs text-gray-400">
          {search?.trim() ? `Nadie con «${search.trim()}»` : filtered ? 'Nadie con ese filtro' : 'Todos ya tienen credenciales ✓'}
        </p>
      ) : (
        <div className="max-h-48 overflow-y-auto space-y-1">
          {visible.map((c) => (
            <label key={c.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
              <input
                type="checkbox"
                checked={selectedCedulas.has(c.personCedula)}
                onChange={() => onToggle(c.personCedula)}
                className="accent-purple-600"
              />
              <span className="text-gray-700">
                {titleCaseName(`${c.person?.firstName ?? ''} ${c.person?.lastName ?? ''}`)}
              </span>
              <span className="text-gray-400 text-xs">CC {c.personCedula}</span>
            </label>
          ))}
          <ShowMoreButton remaining={remaining} onClick={showMore} />
        </div>
      )}
    </div>
  )
}

// Muchos intentos fallidos al entrar (ver utils/accountStatus.js): naranja,
// para no confundirla con Suspendido
function PausedBadge() {
  return (
    <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-300 rounded-full px-2 py-0.5">
      ⏳ En pausa
    </span>
  )
}

function SuspendedBadge({ text = '⏸ Suspendido' }) {
  return (
    <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-100 border border-amber-300 rounded-full px-2 py-0.5">
      {text}
    </span>
  )
}

// El plazo de acceso de la cuenta (ver utils/accessDeadline.js): gris si falta
// tiempo, naranja con menos de 24 horas, apagado si ya venció.
const PLAZO_TONE = {
  none: 'text-gray-400',
  normal: 'text-gray-600',
  soon: 'text-orange-700 font-semibold',
  expired: 'text-gray-400',
}

function PlazoText({ user }) {
  const { text, tone } = accessLabel(user)
  return <span className={PLAZO_TONE[tone]}>{tone === 'soon' ? `⏱ ${text}` : text}</span>
}

function PlazoPill({ user }) {
  const { text, tone } = accessLabel(user)
  const look = tone === 'soon' ? 'bg-orange-50 border border-orange-300 text-orange-700 font-semibold' : 'bg-gray-100 text-gray-600'
  return <span className={`inline-flex items-center gap-1 mt-1.5 text-xs rounded-full px-2 py-0.5 ${look}`}>⏱ {text}</span>
}

// Confirmación de Suspender, y de Eliminar ofreciendo suspender en su lugar
// (eliminar no se puede deshacer: si vuelve, es una cuenta nueva sin historial).
// activeCedulas: de las elegidas, las que todavía no están suspendidas.
// Si entre los elegidos hay coordinadores con líderes que digitan (dialog.leaders > 0), pregunta qué
// hacer con ellos y no deja seguir hasta escoger (punto 92). dialog.leaders null: todavía se cuentan.
function AccountDialog({ dialog, roles = [], activeCedulas, busy, onCancel, onSuspend, onDelete }) {
  const isDelete = dialog.kind === 'delete'
  const button = 'h-11 px-4 rounded text-sm font-medium disabled:opacity-50'
  const [choice, setChoice] = useState('')
  const checking = dialog.leaders === null
  const asks = dialog.leaders > 0
  const blocked = busy || checking || (asks && !choice)
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={busy ? undefined : onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-dialog-title"
        className="bg-white rounded-xl p-5 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="account-dialog-title" className="font-semibold text-gray-800 mb-2">
          {isDelete ? `¿Eliminar el acceso de ${dialog.name}?` : `¿Suspender a ${dialog.name}?`}
        </p>
        {isDelete ? (
          <>
            <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1 mb-2">
              <li>
                Sale de la app <b>al instante</b> y no puede volver a entrar.
              </li>
              {deleteNote(roles).map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            {activeCedulas.length > 0 && (
              <p className="text-sm text-gray-600 mb-4">
                Si solo es por un tiempo, <b>suspéndelo</b>: sigue en la lista de siempre.
              </p>
            )}
          </>
        ) : (
          <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1 mb-4">
            <li>
              Sale de la app <b>al instante</b> y no puede volver a entrar.
            </li>
            <li>
              <b>No se borra nada</b>: sus notas, fotos y asignaciones se quedan.
            </li>
            <li>Lo reactivas cuando quieras, con el mismo usuario.</li>
          </ul>
        )}
        {checking && <p className="text-sm text-gray-500 mb-3">Revisando si sus líderes digitan…</p>}
        {asks && (
          <fieldset className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
            <legend className="px-1 text-sm font-semibold text-amber-900">
              {dialog.leaders === 1
                ? '1 de sus líderes puede digitar su propia gente. ¿Qué hacemos con él?'
                : `${dialog.leaders.toLocaleString('es-CO')} de sus líderes pueden digitar su propia gente. ¿Qué hacemos con ellos?`}
            </legend>
            {[
              ['keep', 'Que sigan digitando', 'Lo que digitan lo revisa el verificador, como siempre. En «Líderes que digitan» te sale el aviso.'],
              ['off', 'Apagarles digitar también', 'Dejan de poder digitar. Si lo reactivas, no se les vuelve a prender solo.'],
            ].map(([value, label, detail]) => (
              <label
                key={value}
                className={`mt-2 flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm cursor-pointer ${
                  choice === value ? 'border-amber-700 bg-white' : 'border-amber-200'
                }`}
              >
                <input
                  type="radio"
                  name="leaders-choice"
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-amber-700"
                />
                <span>
                  <b className="text-gray-800">{label}</b>
                  <span className="block text-gray-600">{detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className={`flex gap-2 ${isDelete ? 'flex-col' : ''}`}>
          {isDelete && activeCedulas.length > 0 && (
            <button
              onClick={() => onSuspend(activeCedulas, choice)}
              disabled={blocked}
              className={`${button} bg-amber-700 text-white hover:bg-amber-800`}
            >
              Mejor suspender
            </button>
          )}
          {isDelete && (
            <button
              onClick={() => onDelete(dialog.cedulas, choice)}
              disabled={blocked}
              className={`${button} border border-red-300 text-red-700 hover:bg-red-50`}
            >
              {busy ? 'Eliminando…' : 'Eliminar de todas formas'}
            </button>
          )}
          <button
            onClick={onCancel}
            disabled={busy}
            className={`${button} ${isDelete ? '' : 'flex-1'} border border-gray-300 text-gray-600 hover:bg-gray-50`}
          >
            Cancelar
          </button>
          {!isDelete && (
            <button
              onClick={() => onSuspend(dialog.cedulas, choice)}
              disabled={blocked}
              className={`${button} flex-1 bg-amber-700 text-white hover:bg-amber-800`}
            >
              {busy ? 'Suspendiendo…' : 'Suspender'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default CredentialsPanel
