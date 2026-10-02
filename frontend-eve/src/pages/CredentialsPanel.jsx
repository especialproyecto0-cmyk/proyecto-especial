import { useState, useEffect, useMemo } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'

// Si el heartbeat de esa persona llegó hace menos de esto, la consideramos "en línea".
// El frontend manda un heartbeat cada 30s, así que 90s da margen de sobra sin marcar
// a alguien como desconectado solo porque justo no le tocaba mandar el siguiente.
const ONLINE_THRESHOLD_MS = 90_000

function isOnline(user) {
  if (!user.lastSeenAt) return false
  return Date.now() - new Date(user.lastSeenAt).getTime() < ONLINE_THRESHOLD_MS
}

function formatLastSeen(lastSeenAt) {
  if (!lastSeenAt) return 'Nunca ha entrado'
  const diffMs = Date.now() - new Date(lastSeenAt).getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return 'Hace un momento'
  if (diffMin < 60) return `Hace ${diffMin} min`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `Hace ${diffHours} h`
  const diffDays = Math.floor(diffHours / 24)
  return `Hace ${diffDays} d`
}

function CredentialsPanel() {
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)

  const [selectedCedulas, setSelectedCedulas] = useState(new Set())
  const [generating, setGenerating] = useState(false)
  const [generated, setGenerated] = useState(null)
  const [generatedFormat, setGeneratedFormat] = useState('combined')

  // Filtros compartidos entre las secciones de Líderes y de Usuarios con acceso
  const [leaderSearch, setLeaderSearch] = useState('')
  const [coordinatorFilterForLeaders, setCoordinatorFilterForLeaders] = useState('todos')
  const [coordinatorSearch, setCoordinatorSearch] = useState('')
  // Filtro por rol de "Usuarios con acceso" — para ubicar rápido, por ejemplo,
  // a todos los Pedagogos de Afiliados sin tener que leer fila por fila.
  const [roleFilter, setRoleFilter] = useState('todos')

  // Selección para acciones en lote en "Usuarios con acceso"
  const [selectedUserCedulas, setSelectedUserCedulas] = useState(new Set())

  // Confirmación "escribe para habilitar" del borrado masivo de TODAS las
  // credenciales — mismo patrón que "Borrar TODO" en Configuración, porque
  // esto también es irreversible y afecta a todo el mundo de una sola vez.
  const [deleteAllConfirmText, setDeleteAllConfirmText] = useState('')
  const [deletingAll, setDeletingAll] = useState(false)

  // Alta de un Revisor de fotos — a diferencia de Coordinador/Líder, esta persona
  // no viene de ningún Excel cargado, así que no hay "candidatos" para elegir:
  // el Admin la escribe de una vez aquí. Sin cédula: no hace falta (son pocos y
  // se ubican por el nombre) y así, si esa misma persona ya es Coordinador o
  // Líder en otra parte del sistema, esta cuenta nueva no choca con la suya.
  const [reviewerForm, setReviewerForm] = useState({ firstName: '', lastName: '' })
  const [creatingReviewer, setCreatingReviewer] = useState(false)

  // Alta de un Pedagogo — mismo patrón que el Revisor de fotos (cuenta sintética,
  // sin cédula real, se le asignan Coordinadores después en el panel de Pedagogía).
  const [pedagogoForm, setPedagogoForm] = useState({ firstName: '', lastName: '' })
  const [creatingPedagogo, setCreatingPedagogo] = useState(false)

  // Alta de un Pedagogo de Afiliados — rol y credenciales totalmente aparte
  // del Pedagogo de Líderes, aunque sea la misma persona en la vida real (se
  // le asignan líderes después en el panel de Pedagogía de Afiliados).
  const [pedagogoAfiliadosForm, setPedagogoAfiliadosForm] = useState({ firstName: '', lastName: '' })
  const [creatingPedagogoAfiliados, setCreatingPedagogoAfiliados] = useState(false)

  // Alta de un Supervisor — mismo patrón de cuenta sintética; un "admin"
  // recortado (ver UserRole en el backend para qué sí y qué no puede ver).
  const [supervisorForm, setSupervisorForm] = useState({ firstName: '', lastName: '' })
  const [creatingSupervisor, setCreatingSupervisor] = useState(false)

  // Alta de un Visor — mismo patrón de cuenta sintética; solo consulta, no
  // puede crear, asignar, marcar ni borrar nada en ninguna pantalla.
  const [viewerForm, setViewerForm] = useState({ firstName: '', lastName: '' })
  const [creatingViewer, setCreatingViewer] = useState(false)

  // Alta de un Llamador — mismo patrón de cuenta sintética; sin asignación,
  // solo busca y registra llamadas a Afiliados (ver CallsAdminPanel).
  const [llamadorForm, setLlamadorForm] = useState({ firstName: '', lastName: '' })
  const [creatingLlamador, setCreatingLlamador] = useState(false)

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

    // Refresco silencioso cada 30s (sin tocar "loading"), solo para que el estado
    // en línea/desconectado se vaya actualizando mientras tienes esta pantalla abierta
    const intervalId = setInterval(refreshUsersOnly, 30_000)
    return () => clearInterval(intervalId)
  }, [])

  async function loadData() {
    setLoading(true)
    try {
      const [coordsRes, leadersRes, usersRes] = await Promise.all([
        api.get('/coordinators'),
        api.get('/leaders'),
        api.get('/users'),
      ])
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
  const coordinatorCedulaByLeaderCedula = useMemo(() => {
    const map = {}
    leaders.forEach((l) => (map[l.personCedula] = l.coordinatorCedula))
    return map
  }, [leaders])

  const coordinatorCandidates = coordinators.filter((c) => !cedulasWithUser.has(c.personCedula))

  const leaderCandidates = leaders
    .filter((l) => !cedulasWithUser.has(l.personCedula))
    .filter((l) => coordinatorFilterForLeaders === 'todos' || l.coordinatorCedula === coordinatorFilterForLeaders)
    .filter((l) => {
      if (leaderSearch === '') return true
      const fullName = `${l.person.firstName} ${l.person.lastName}`.toLowerCase()
      return fullName.includes(leaderSearch.toLowerCase()) || l.personCedula.includes(leaderSearch)
    })

  // Filtro de "Usuarios con acceso": por nombre/cédula/usuario + por coordinador (solo aplica a filas de Líder) + por rol
  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      coordinatorSearch === '' ||
      `${u.person?.firstName} ${u.person?.lastName}`.toLowerCase().includes(coordinatorSearch.toLowerCase()) ||
      u.personCedula.includes(coordinatorSearch) ||
      u.username.toLowerCase().includes(coordinatorSearch.toLowerCase())

    const matchesRole = roleFilter === 'todos' || u.role === roleFilter

    const matchesCoordinatorFilter =
      coordinatorFilterForLeaders === 'todos' ||
      (u.role === 'leader' && coordinatorCedulaByLeaderCedula[u.personCedula] === coordinatorFilterForLeaders)

    return matchesSearch && matchesRole && matchesCoordinatorFilter
  })

  const onlineCount = filteredUsers.filter(isOnline).length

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
    const candidates = []
    coordinatorCandidates.forEach((c) => {
      if (selectedCedulas.has(c.personCedula)) candidates.push({ personCedula: c.personCedula, role: 'coordinator' })
    })
    leaderCandidates.forEach((l) => {
      if (selectedCedulas.has(l.personCedula)) candidates.push({ personCedula: l.personCedula, role: 'leader' })
    })

    if (candidates.length === 0) return

    setGenerating(true)
    try {
      const response = await api.post('/users/bulk-generate', { candidates })
      setGenerated(response.data)
      setSelectedCedulas(new Set())
      loadData()
    } catch {
      alert('Error al generar credenciales')
    } finally {
      setGenerating(false)
    }
  }

  async function handleCreateReviewer(e) {
    e.preventDefault()
    const firstName = reviewerForm.firstName.trim()
    const lastName = reviewerForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingReviewer(true)
    try {
      const response = await api.post('/users/reviewers', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setReviewerForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el revisor')
    } finally {
      setCreatingReviewer(false)
    }
  }

  async function handleCreatePedagogo(e) {
    e.preventDefault()
    const firstName = pedagogoForm.firstName.trim()
    const lastName = pedagogoForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingPedagogo(true)
    try {
      const response = await api.post('/users/pedagogos', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setPedagogoForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el pedagogo')
    } finally {
      setCreatingPedagogo(false)
    }
  }

  async function handleCreatePedagogoAfiliados(e) {
    e.preventDefault()
    const firstName = pedagogoAfiliadosForm.firstName.trim()
    const lastName = pedagogoAfiliadosForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingPedagogoAfiliados(true)
    try {
      const response = await api.post('/users/pedagogos-afiliados', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setPedagogoAfiliadosForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el pedagogo de afiliados')
    } finally {
      setCreatingPedagogoAfiliados(false)
    }
  }

  async function handleCreateSupervisor(e) {
    e.preventDefault()
    const firstName = supervisorForm.firstName.trim()
    const lastName = supervisorForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingSupervisor(true)
    try {
      const response = await api.post('/users/supervisores', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setSupervisorForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el supervisor')
    } finally {
      setCreatingSupervisor(false)
    }
  }

  async function handleCreateViewer(e) {
    e.preventDefault()
    const firstName = viewerForm.firstName.trim()
    const lastName = viewerForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingViewer(true)
    try {
      const response = await api.post('/users/visores', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setViewerForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el visor')
    } finally {
      setCreatingViewer(false)
    }
  }

  async function handleCreateLlamador(e) {
    e.preventDefault()
    const firstName = llamadorForm.firstName.trim()
    const lastName = llamadorForm.lastName.trim()
    if (!firstName || !lastName) return

    setCreatingLlamador(true)
    try {
      const response = await api.post('/users/llamadores', { firstName, lastName })
      setGenerated([{ ...response.data, success: true }])
      setLlamadorForm({ firstName: '', lastName: '' })
      loadData()
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el llamador')
    } finally {
      setCreatingLlamador(false)
    }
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
          return { firstName: String(clean.NOMBRES ?? '').trim(), lastName: String(clean.APELLIDOS ?? '').trim() }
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
    try {
      const response = await api.post('/users/staff/bulk-generate', { role: staffBulkRole, people: staffBulkRows })
      setGenerated(response.data)
      setStaffBulkRows([])
      setStaffBulkFileName('')
      loadData()
    } catch (err) {
      setStaffBulkError(err.response?.data?.message || 'Error al generar las credenciales')
    } finally {
      setStaffBulkUploading(false)
    }
  }

  async function handleDeleteAccess(personCedula, name) {
    if (!confirm(`¿Quitar el acceso de ${name}? Ya no podrá iniciar sesión.`)) return
    try {
      await api.delete(`/users/by-cedula/${personCedula}`)
      loadData()
    } catch {
      alert('Error al eliminar el acceso')
    }
  }

  async function handleBulkDeleteAccess() {
    if (selectedUserCedulas.size === 0) return
    if (!confirm(`¿Quitar el acceso a ${selectedUserCedulas.size} persona(s)? No podrán volver a iniciar sesión.`)) return

    try {
      await Promise.all(
        Array.from(selectedUserCedulas).map((cedula) => api.delete(`/users/by-cedula/${cedula}`)),
      )
      setSelectedUserCedulas(new Set())
      loadData()
    } catch {
      alert('Error al eliminar algunas credenciales')
    }
  }

  // Quita el acceso a TODO el mundo excepto Admin, sin importar el filtro/búsqueda
  // actual de la tabla — a diferencia de handleBulkDeleteAccess, que solo borra lo
  // seleccionado a mano.
  async function handleDeleteAllAccess() {
    if (deleteAllConfirmText !== 'BORRAR CREDENCIALES') return
    const targets = users.filter((u) => u.role !== 'admin')
    if (targets.length === 0) return
    if (!confirm(`¿Quitar el acceso a las ${targets.length} credenciales que NO son de Admin? Esta acción no se puede deshacer.`))
      return

    setDeletingAll(true)
    try {
      await Promise.all(targets.map((u) => api.delete(`/users/by-cedula/${u.personCedula}`)))
      setDeleteAllConfirmText('')
      setSelectedUserCedulas(new Set())
      loadData()
    } catch {
      alert('Error al eliminar algunas credenciales')
    } finally {
      setDeletingAll(false)
    }
  }

  async function handleResetPassword(personCedula, role) {
    let specialCode = undefined

    if (role === 'admin') {
      specialCode = prompt('Esta es la cuenta de Admin — ingresa el código de seguridad para continuar:')
      if (specialCode === null) return // canceló
    }

    try {
      const response = await api.patch(`/users/by-cedula/${personCedula}/reset-password`, { specialCode })
      setGenerated([{ ...response.data, success: true }])
    } catch (err) {
      alert(err.response?.data?.message || 'Error al restablecer la contraseña')
    }
  }

  function roleLabel(role) {
    if (role === 'coordinator') return 'Coordinador'
    if (role === 'leader') return 'Líder'
    if (role === 'reviewer') return 'Revisor'
    if (role === 'pedagogo') return 'Pedagogo de Líderes'
    if (role === 'pedagogo_afiliados') return 'Pedagogo de Afiliados'
    if (role === 'supervisor') return 'Supervisor'
    if (role === 'viewer') return 'Visor'
    if (role === 'llamador') return 'Llamador'
    if (role === 'admin') return 'Admin'
    return '—'
  }

  function generatedToRows() {
    return generated
      .filter((g) => g.success)
      .map((g) => ({
        Rol: roleLabel(g.role),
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
        Rol: roleLabel(g.role),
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

  if (loading) {
    return <div className="p-4 text-center text-gray-500">Cargando...</div>
  }

  return (
    <div>
      <h2 className="text-lg font-bold text-gray-800 mb-1">Generar credenciales</h2>
      <p className="text-sm text-gray-600 mb-4">
        Crea usuario y contraseña automáticos para Coordinadores y Líderes que todavía no tienen acceso al sistema.
      </p>

      {generated && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-4">
          <div className="flex justify-between items-center mb-2">
            <p className="text-sm font-medium text-yellow-800">
              ⚠ Guarda esto ahora — las contraseñas no se pueden volver a ver después
            </p>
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
              Descargar Excel
            </button>
            <button onClick={downloadPdf} className="bg-yellow-700 text-white text-xs px-3 py-1.5 rounded hover:bg-yellow-800">
              Descargar PDF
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
                      {g.success ? `${g.firstName} ${g.lastName}` : g.personCedula || `${g.firstName ?? ''} ${g.lastName ?? ''}`.trim() || '—'}
                    </td>
                    <td className="px-3 py-2 text-gray-600">{roleLabel(g.role)}</td>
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

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Revisor de fotos</p>
        <p className="text-xs text-gray-400 mb-3">
          Solo puede entrar a aprobar/rechazar fotos — no ve censo, credenciales ni el resto de la organización.
        </p>
        <form onSubmit={handleCreateReviewer} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={reviewerForm.firstName}
              onChange={(e) => setReviewerForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={reviewerForm.lastName}
              onChange={(e) => setReviewerForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingReviewer}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingReviewer ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Pedagogo de Líderes</p>
        <p className="text-xs text-gray-400 mb-3">
          Visita líderes de campo y deja notas de pedagogía — asígnale sus Coordinadores desde el panel de Pedagogía.
        </p>
        <form onSubmit={handleCreatePedagogo} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={pedagogoForm.firstName}
              onChange={(e) => setPedagogoForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={pedagogoForm.lastName}
              onChange={(e) => setPedagogoForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingPedagogo}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingPedagogo ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Pedagogo de Afiliados</p>
        <p className="text-xs text-gray-400 mb-3">
          Rol y credenciales aparte del Pedagogo de Líderes — sube la foto de cada afiliado por ronda, asígnale sus líderes desde el panel de Pedagogía de Afiliados.
        </p>
        <form onSubmit={handleCreatePedagogoAfiliados} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={pedagogoAfiliadosForm.firstName}
              onChange={(e) => setPedagogoAfiliadosForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={pedagogoAfiliadosForm.lastName}
              onChange={(e) => setPedagogoAfiliadosForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingPedagogoAfiliados}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingPedagogoAfiliados ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Supervisor</p>
        <p className="text-xs text-gray-400 mb-3">
          Un "admin" recortado: ve y trabaja Organización, Informes (menos Credenciales), Gráficas, Comparar con otra Base de Datos, Pedagogía
          (Líderes y Afiliados) y Mapa de planeación — sin Revisión de Fotos, Credenciales, Censo Electoral, Cargas ni Configuración.
        </p>
        <form onSubmit={handleCreateSupervisor} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={supervisorForm.firstName}
              onChange={(e) => setSupervisorForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={supervisorForm.lastName}
              onChange={(e) => setSupervisorForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingSupervisor}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingSupervisor ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Visor</p>
        <p className="text-xs text-gray-400 mb-3">
          Solo consulta: ve Organización, Informes (menos Credenciales), Gráficas, Pedagogía (Líderes y Afiliados), Mapa de planeación y
          Transporte — pero no puede crear, asignar, marcar, borrar ni calcular nada en ninguna de esas pantallas (ni Pedagogía ni
          Transporte dejan que dispare un cálculo que cueste dinero). Sin Revisión de Fotos, Credenciales, Censo Electoral, Cargas ni
          Configuración, igual que Supervisor.
        </p>
        <form onSubmit={handleCreateViewer} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={viewerForm.firstName}
              onChange={(e) => setViewerForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={viewerForm.lastName}
              onChange={(e) => setViewerForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingViewer}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingViewer ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Crear un Llamador</p>
        <p className="text-xs text-gray-400 mb-3">
          Busca Afiliados libremente (sin asignación) y registra el resultado de cada llamada — no ve nada más del sistema. El historial
          de llamadas, con quién llamó cada una, se revisa desde "Llamadas" en el menú del Admin.
        </p>
        <form onSubmit={handleCreateLlamador} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nombres</label>
            <input
              type="text"
              value={llamadorForm.firstName}
              onChange={(e) => setLlamadorForm((f) => ({ ...f, firstName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Apellidos</label>
            <input
              type="text"
              value={llamadorForm.lastName}
              onChange={(e) => setLlamadorForm((f) => ({ ...f, lastName: e.target.value }))}
              className="border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
              required
            />
          </div>
          <button
            type="submit"
            disabled={creatingLlamador}
            className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creatingLlamador ? 'Creando...' : 'Crear y generar credenciales'}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-4">
        <p className="text-sm font-medium text-gray-700 mb-1">Carga masiva de staff</p>
        <p className="text-xs text-gray-400 mb-3">
          Sube un Excel con las columnas <span className="text-green-700">NOMBRES</span> y{' '}
          <span className="text-green-700">APELLIDOS</span> para crear de un golpe varias cuentas del mismo rol (Revisor, Pedagogo de
          Líderes, Pedagogo de Afiliados, Supervisor, Visor o Llamador) — mismo patrón que crearlas una por una arriba.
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
              <option value="reviewer">Revisor de fotos</option>
              <option value="pedagogo">Pedagogo de Líderes</option>
              <option value="pedagogo_afiliados">Pedagogo de Afiliados</option>
              <option value="supervisor">Supervisor</option>
              <option value="viewer">Visor</option>
              <option value="llamador">Llamador</option>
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
              ✓ {staffBulkFileName} — {staffBulkRows.length} persona{staffBulkRows.length !== 1 ? 's' : ''} detectada
              {staffBulkRows.length !== 1 ? 's' : ''}
            </p>
          </div>
        )}

        <button
          onClick={handleStaffBulkGenerate}
          disabled={staffBulkRows.length === 0 || staffBulkUploading}
          className="bg-purple-600 text-white px-4 py-1.5 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {staffBulkUploading ? 'Creando...' : `Crear ${staffBulkRows.length || ''} cuenta${staffBulkRows.length === 1 ? '' : 's'} y generar credenciales`}
        </button>
      </div>

      {/* Filtro por Coordinador — afecta tanto la lista de Líderes sin credenciales como la tabla de Usuarios con acceso */}
      <div className="flex gap-2 mb-4">
        <select
          value={coordinatorFilterForLeaders}
          onChange={(e) => setCoordinatorFilterForLeaders(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los coordinadores</option>
          {coordinators.map((c) => (
            <option key={c.personCedula} value={c.personCedula}>
              {c.person.firstName} {c.person.lastName}
            </option>
          ))}
        </select>
        <p className="text-xs text-gray-400 self-center">
          Filtra los líderes (arriba y abajo) por su coordinador
        </p>
      </div>

      <CandidateSection
        title="Coordinadores sin credenciales"
        candidates={coordinatorCandidates}
        selectedCedulas={selectedCedulas}
        onToggle={toggleSelection}
        onToggleAll={() => toggleSelectAll(coordinatorCandidates)}
      />

      <CandidateSection
        title="Líderes sin credenciales"
        candidates={leaderCandidates}
        selectedCedulas={selectedCedulas}
        onToggle={toggleSelection}
        onToggleAll={() => toggleSelectAll(leaderCandidates)}
        search={leaderSearch}
        onSearchChange={setLeaderSearch}
      />

      <button
        onClick={handleGenerate}
        disabled={selectedCedulas.size === 0 || generating}
        className="bg-purple-600 text-white px-4 py-2 rounded text-sm hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed mb-6"
      >
        {generating ? 'Generando...' : `Generar credenciales (${selectedCedulas.size} seleccionados)`}
      </button>

      <hr className="border-gray-200 mb-6" />

      <h3 className="text-md font-bold text-gray-800 mb-3">Usuarios con acceso</h3>

      <div className="flex gap-2 mb-3">
        <input
          type="text"
          placeholder="Buscar por nombre, cédula o usuario..."
          value={coordinatorSearch}
          onChange={(e) => setCoordinatorSearch(e.target.value)}
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="todos">Todos los roles</option>
          <option value="admin">Admin</option>
          <option value="coordinator">Coordinador</option>
          <option value="leader">Líder</option>
          <option value="reviewer">Revisor</option>
          <option value="pedagogo">Pedagogo de Líderes</option>
          <option value="pedagogo_afiliados">Pedagogo de Afiliados</option>
          <option value="supervisor">Supervisor</option>
          <option value="viewer">Visor</option>
          <option value="llamador">Llamador</option>
        </select>
        {selectedUserCedulas.size > 0 && (
          <button
            onClick={handleBulkDeleteAccess}
            className="bg-red-600 text-white text-sm px-3 py-2 rounded hover:bg-red-700"
          >
            Eliminar acceso ({selectedUserCedulas.size})
          </button>
        )}
      </div>

      <p className="text-xs text-gray-500 mb-2">
        Mostrando {filteredUsers.length} de {users.length} · <span className="text-green-600 font-medium">{onlineCount} en línea ahora</span>
      </p>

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
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Cédula</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Usuario</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Rol</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Coordinador</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Estado</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600 whitespace-nowrap">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map((u) => (
              <tr key={u.id} className="border-t border-gray-100 hover:bg-gray-50">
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
                <td className="px-4 py-3 text-gray-800 whitespace-nowrap">
                  {u.person?.firstName} {u.person?.lastName}
                </td>
                <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{u.personCedula}</td>
                <td className="px-4 py-3 font-mono text-gray-700 whitespace-nowrap">{u.username}</td>
                <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{roleLabel(u.role)}</td>
                <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                  {u.role === 'leader'
                    ? coordinatorNameByCedula[coordinatorCedulaByLeaderCedula[u.personCedula]] || '—'
                    : '—'}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {isOnline(u) ? (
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
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex gap-3">
                    <button
                      onClick={() => handleResetPassword(u.personCedula, u.role)}
                      className="text-blue-600 text-xs hover:underline"
                    >
                      Restablecer
                    </button>
                    {u.role !== 'admin' && (
                      <button
                        onClick={() => handleDeleteAccess(u.personCedula, `${u.person?.firstName} ${u.person?.lastName}`)}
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
      </div>

      {filteredUsers.length === 0 && (
        <p className="text-center text-gray-400 py-8">No se encontraron usuarios con ese filtro</p>
      )}

      <div className="bg-white rounded-lg shadow p-4 mt-6 border-2 border-red-300">
        <p className="font-medium text-red-700 mb-1">⚠ Borrar TODAS las credenciales</p>
        <p className="text-xs text-gray-500 mb-3">
          Quita el acceso de TODOS los Coordinadores, Líderes, Revisores, Pedagogos (de Líderes y de Afiliados), Supervisores, Visores y
          Llamadores ({users.filter((u) => u.role !== 'admin').length} en
          total) — la cuenta de Admin nunca se toca. Nadie más va a poder iniciar sesión hasta que generes credenciales
          nuevas. Esta acción es irreversible.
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
          disabled={deleteAllConfirmText !== 'BORRAR CREDENCIALES' || deletingAll}
          className="bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {deletingAll ? 'Borrando...' : 'Borrar todas las credenciales (menos Admin)'}
        </button>
      </div>
    </div>
  )
}

function CandidateSection({ title, candidates, selectedCedulas, onToggle, onToggleAll, search, onSearchChange }) {
  const hasSearch = onSearchChange !== undefined

  return (
    <div className="bg-white rounded-lg shadow p-4 mb-4">
      <div className="flex justify-between items-center mb-2">
        <p className="text-sm font-medium text-gray-700">
          {title} <span className="text-gray-400">({candidates.length})</span>
        </p>
        {candidates.length > 0 && (
          <button onClick={onToggleAll} className="text-xs text-purple-600 hover:underline">
            {candidates.every((c) => selectedCedulas.has(c.personCedula)) ? 'Deseleccionar todos' : 'Seleccionar todos'}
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
          {hasSearch ? 'Nadie coincide con ese filtro' : 'Todos ya tienen credenciales ✓'}
        </p>
      ) : (
        <div className="max-h-48 overflow-y-auto space-y-1">
          {candidates.map((c) => (
            <label key={c.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
              <input
                type="checkbox"
                checked={selectedCedulas.has(c.personCedula)}
                onChange={() => onToggle(c.personCedula)}
                className="accent-purple-600"
              />
              <span className="text-gray-700">
                {c.person.firstName} {c.person.lastName}
              </span>
              <span className="text-gray-400 text-xs">CC {c.personCedula}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export default CredentialsPanel