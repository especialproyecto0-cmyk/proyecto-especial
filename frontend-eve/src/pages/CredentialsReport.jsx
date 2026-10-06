import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { roleLabel, isStructureRole, ROLE_LABELS } from '../utils/roles.js'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'
import { orderLine } from '../utils/reportSortFields.js'

// Rol en el orden de siempre (Admin, Coordinador, Líder, ...), no alfabético
const ROLE_RANK = Object.fromEntries(Object.keys(ROLE_LABELS).map((role, i) => [role, i]))
const FIELDS = [
  { id: 'rol', label: 'Rol', type: 'number', get: (u) => ROLE_RANK[u.role] ?? 99, dirLabels: { asc: 'Admin primero', desc: 'Admin al final' } },
  ...personFields(
    (u) => u.person,
    (u) => u.personCedula,
  ),
  { id: 'usuario', label: 'Usuario', type: 'text', get: (u) => u.username },
]
const LEVELS = { orden: { fields: FIELDS, initial: 'rol' }, orden2: { fields: FIELDS, initial: 'apellido' } }

// Directorio de quién tiene acceso HOY — sin contraseñas, porque esas nunca quedan
// guardadas en ningún lado después de generarse (por seguridad). Para repartir
// contraseñas recién creadas, usa el panel "Credenciales" al momento de generarlas.
function CredentialsReport() {
    const [allUsers, setUsers] = useState([])
    const [leaders, setLeaders] = useState([])
    const [coordinators, setCoordinators] = useState([])
    const [loading, setLoading] = useState(true)
    const [format, setFormat] = useState('combined')
    const [groupCode, setGroupCode] = useState('')
    const sort = useReportSort('credentials', LEVELS)
    const specs = [sort.values.orden, sort.values.orden2]
    const byLastName = lastNameFirst(specs)
    const nameHeader = byLastName ? 'Apellidos y nombres' : 'Nombre'

    // Con un grupo elegido solo quedan sus Coordinadores y Líderes — el equipo
    // de apoyo (Admin, Revisores, Pedagogos...) no pertenece a ningún grupo.
    const users = useMemo(() => {
        if (!groupCode) return allUsers
        const scoped = scopeByGroup({ coordinators, leaders }, groupCode)
        const inGroup = new Set([...scoped.coordinators, ...scoped.leaders].map((p) => p.personCedula))
        return allUsers.filter((u) => isStructureRole(u.role) && inGroup.has(u.personCedula))
    }, [allUsers, coordinators, leaders, groupCode])
    const sortedUsers = sortRows(users, specs, FIELDS, (u) => u.personCedula)

    // "TOTAL: 120 usuarios" con cuántos hay de cada rol
    function totalRow(list, columns) {
        const byRole = Object.keys(ROLE_LABELS)
            .map((role) => [role, list.filter((u) => u.role === role).length])
            .filter(([, n]) => n > 0)
            .map(([role, n]) => `${n} ${roleLabel(role)}`)
            .join(' · ')
        return { ...Object.fromEntries(columns.map((c) => [c, ''])), [nameHeader]: `TOTAL: ${list.length} usuario${list.length === 1 ? '' : 's'}`, Rol: byRole }
    }

    useEffect(() => {
        Promise.all([api.get('/users'), api.get('/leaders'), api.get('/coordinators')]).then(
            ([usersRes, leadersRes, coordsRes]) => {
                setUsers(usersRes.data)
                setLeaders(leadersRes.data)
                setCoordinators(coordsRes.data)
                setLoading(false)
            },
        )
    }, [])

    function coordinatorNameForUser(user) {
        if (user.role !== 'leader') return ''
        const leader = leaders.find((l) => l.personCedula === user.personCedula)
        const coord = coordinators.find((c) => c.personCedula === leader?.coordinatorCedula)
        return coord ? `${coord.person.firstName} ${coord.person.lastName}` : ''
    }

    function buildCombinedRows() {
        const rows = sortedUsers.map((u, index) => ({
            '#': index + 1,
            [nameHeader]: personName(u.person, byLastName),
            Cédula: u.personCedula,
            Usuario: u.username,
            Rol: roleLabel(u.role),
            Coordinador: coordinatorNameForUser(u),
        }))
        if (rows.length > 0) rows.push(totalRow(sortedUsers, Object.keys(rows[0])))
        return rows
    }

    // Agrupa: Líderes van bajo la hoja/página de SU coordinador; Coordinadores
    // aparte; y el equipo de apoyo (Admin, Revisores, Pedagogos...) en otra.
    function buildGroups() {
        const groupMap = new Map()

        sortedUsers.forEach((u) => {
            let groupKey, groupLabel

            if (u.role === 'leader') {
                const leader = leaders.find((l) => l.personCedula === u.personCedula)
                const coord = coordinators.find((c) => c.personCedula === leader?.coordinatorCedula)
                groupKey = coord?.personCedula || 'sin-coordinador'
                groupLabel = coord ? `Coordinador: ${coord.person.firstName} ${coord.person.lastName}` : 'Sin coordinador asignado'
            } else if (u.role === 'coordinator') {
                groupKey = 'coordinadores'
                groupLabel = 'Coordinadores'
            } else {
                groupKey = 'equipo-apoyo'
                groupLabel = 'Equipo de apoyo'
            }

            if (!groupMap.has(groupKey)) {
                groupMap.set(groupKey, { label: groupLabel, rows: [], users: [] })
            }

            const group = groupMap.get(groupKey)
            group.users.push(u)
            group.rows.push({
                '#': group.rows.length + 1,
                [nameHeader]: personName(u.person, byLastName),
                Cédula: u.personCedula,
                Usuario: u.username,
                Rol: roleLabel(u.role),
            })
        })

        // Equipo de apoyo, luego Coordinadores, luego cada coordinador con sus líderes (A → Z)
        const rank = (key) => (key === 'equipo-apoyo' ? 0 : key === 'coordinadores' ? 1 : key === 'sin-coordinador' ? 3 : 2)
        const entries = sortRows(
            Array.from(groupMap.entries()).map(([key, g]) => ({ key, ...g })),
            ['rank', 'label'],
            [
                { id: 'rank', type: 'number', get: (g) => rank(g.key) },
                { id: 'label', type: 'text', get: (g) => g.label },
            ],
        )
        return entries.map(({ key, label, rows, users: groupUsers }) => ({
            sheetName: key.startsWith('coordinadores') || key === 'equipo-apoyo' ? label : `${label} ${key.slice(-4)}`,
            sectionTitle: `${label} — ${rows.length} persona${rows.length !== 1 ? 's' : ''}`,
            rows: [...rows, totalRow(groupUsers, Object.keys(rows[0]))],
        }))
    }

    async function handleDownloadExcel() {
        const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
        if (format === 'combined') {
            exportToExcel(buildCombinedRows(), 'Credenciales', `reporte_credenciales_${todayStamp()}.xlsx`)
        } else {
            exportGroupedToExcel(buildGroups(), `reporte_credenciales_${todayStamp()}.xlsx`)
        }
    }

    async function handleDownloadPdf() {
        const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
        const options = { subtitle: orderLine([{ specs, fields: FIELDS }]) }
        if (format === 'combined') {
            exportToPdf('Reporte de Credenciales', buildCombinedRows(), `reporte_credenciales_${todayStamp()}.pdf`, options)
        } else {
            exportGroupedToPdf('Reporte de Credenciales', buildGroups(), `reporte_credenciales_${todayStamp()}.pdf`, options)
        }
    }

    if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

    return (
        <div className="bg-white rounded-lg shadow p-4">
            <p className="font-medium text-gray-800 mb-1">Reporte de Credenciales</p>
            <p className="text-xs text-gray-500 mb-3">
                Directorio de quién tiene acceso hoy — sin contraseñas (esas solo se muestran una vez, al generarlas o
                restablecerlas, en el panel "Credenciales"). {users.length} usuarios con acceso.
            </p>

            <div className="mb-3">
                <GroupSelect value={groupCode} onChange={setGroupCode} />
            </div>

            <div className="flex gap-4 mb-3 text-sm">
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" name="credFormat" checked={format === 'combined'} onChange={() => setFormat('combined')} className="accent-purple-600" />
                    <span className="text-gray-700">Todo junto (una sola tabla)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" name="credFormat" checked={format === 'separate'} onChange={() => setFormat('separate')} className="accent-purple-600" />
                    <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
                </label>
            </div>

            <SortControls
                className="mb-3"
                sort={sort}
                rows={[
                    { level: 'orden', label: 'Ordenar por', fields: FIELDS },
                    { level: 'orden2', label: 'luego por', fields: FIELDS, optional: true },
                ]}
            />

            <div className="flex gap-2">
                <button
                    onClick={handleDownloadExcel}
                    disabled={users.length === 0}
                    className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                >
                    Ver Excel
                </button>
                <button
                    onClick={handleDownloadPdf}
                    disabled={users.length === 0}
                    className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
                >
                    Ver PDF
                </button>
            </div>
        </div>
    )
}

export default CredentialsReport