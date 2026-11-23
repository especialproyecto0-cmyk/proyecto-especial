import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { PHOTO_COLUMNS, omitColumns, omitColumnsInGroups } from '../utils/photoColumns.js'
import { getReportAffiliates } from '../utils/reportData.js'
import { affiliatesByLeader, affiliatesOf } from '../utils/byLeader.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import PersonPicker from './PersonPicker.jsx'
import SortControls from './SortControls.jsx'
import useReportSort from '../hooks/useReportSort.js'
import { lastNameFirst, personFields, personName, sortRows } from '../utils/reportSort.js'
import { groupSortFields, orderLine } from '../utils/reportSortFields.js'

// Orden: los coordinadores elegidos, y sus líderes
const COORD_FIELDS = groupSortFields()
const LEADER_FIELDS = [
    ...personFields(
        (r) => r.leader.person,
        (r) => r.leader.personCedula,
    ),
    { id: 'afiliados', label: 'Total afiliados', type: 'number', get: (r) => r.total, dir: 'desc' },
    { id: 'encenso', label: 'En censo', type: 'number', get: (r) => r.inCensus, dir: 'desc' },
    { id: 'sincenso', label: 'Sin censo', type: 'number', get: (r) => r.notInCensus, dir: 'desc' },
]
const SORT_LEVELS = {
    grupos: { fields: COORD_FIELDS, initial: 'nombre' },
    orden: { fields: LEADER_FIELDS, initial: 'nombre' },
    orden2: { fields: LEADER_FIELDS, initial: '' },
}
const STAT_KEYS = ['total', 'inCensus', 'notInCensus', 'approved', 'rejected', 'uploaded', 'noPhoto']

function CoordinatorsReport() {
  // Campaña Edil: sin fotos, así que sin sus columnas (ver utils/photoColumns.js).
  const hiddenColumns = useCampaignHas('photos') ? [] : PHOTO_COLUMNS
    const [allCoordinators, setCoordinators] = useState([])
    const [allLeaders, setLeaders] = useState([])
    const [allAffiliates, setAffiliates] = useState([])
    const [loading, setLoading] = useState(true)
    const [groupCode, setGroupCode] = useState('')

    const { coordinators, leaders, affiliates } = useMemo(
        () => scopeByGroup({ coordinators: allCoordinators, leaders: allLeaders, affiliates: allAffiliates }, groupCode),
        [allCoordinators, allLeaders, allAffiliates, groupCode],
    )
    // Los afiliados de cada líder, una sola vez (ver utils/byLeader.js)
    const byLeader = useMemo(() => affiliatesByLeader(affiliates), [affiliates])

    function handleGroupChange(code) {
        setGroupCode(code)
        setSelected(new Set())
    }

    const [search, setSearch] = useState('')
    const [selected, setSelected] = useState(new Set())
    const [format, setFormat] = useState('combined') // 'combined' | 'separate'
    const sort = useReportSort('coordinators', SORT_LEVELS)
    const leaderSpecs = [sort.values.orden, sort.values.orden2]
    const coordByLastName = lastNameFirst([sort.values.grupos])
    const leaderByLastName = lastNameFirst(leaderSpecs)

    useEffect(() => {
        Promise.all([api.get('/coordinators'), api.get('/leaders'), getReportAffiliates(api, { set: 'resumen' })]).then(
            ([coordsRes, leadersRes, affiliatesRes]) => {
                setCoordinators(coordsRes.data)
                setLeaders(leadersRes.data)
                setAffiliates(affiliatesRes.data)
                setLoading(false)
            },
        )
    }, [])

    const filteredCoordinators = coordinators.filter((c) => {
        if (search === '') return true
        const fullName = `${c.person.firstName} ${c.person.lastName}`.toLowerCase()
        return fullName.includes(search.toLowerCase()) || c.personCedula.includes(search)
    })



    function leaderStats(leaderCedula) {
        const leaderAffiliates = affiliatesOf(byLeader, leaderCedula)
        return {
            total: leaderAffiliates.length,
            inCensus: leaderAffiliates.filter((a) => a.crossStatus === 'found').length,
            // "Sin censo" junta both not_crossed (todavía no se ha cruzado) y
            // not_found (se cruzó y no apareció) — lo que le importa al
            // Coordinador es "cuáles no están confirmados todavía", no por qué.
            notInCensus: leaderAffiliates.filter((a) => a.crossStatus !== 'found').length,
            approved: leaderAffiliates.filter((a) => a.photoStatus === 'approved').length,
            rejected: leaderAffiliates.filter((a) => a.photoStatus === 'rejected').length,
            uploaded: leaderAffiliates.filter((a) => a.photoStatus === 'uploaded').length,
            noPhoto: leaderAffiliates.filter((a) => a.photoStatus === 'pending').length,
        }
    }

    // Los coordinadores elegidos con sus líderes (y las cifras de cada uno), en el orden elegido
    function orderedCoordinators() {
        const targets = coordinators
            .filter((c) => selected.has(c.personCedula))
            .map((coord) => {
                const stats = leaders
                    .filter((l) => l.coordinatorCedula === coord.personCedula)
                    .map((leader) => ({ leader, ...leaderStats(leader.personCedula) }))
                return {
                    coord,
                    cedula: coord.personCedula,
                    person: coord.person,
                    count: stats.reduce((sum, r) => sum + r.total, 0),
                    leaderStats: sortRows(stats, leaderSpecs, LEADER_FIELDS, (r) => r.leader.personCedula),
                }
            })
        return sortRows(targets, [sort.values.grupos], COORD_FIELDS, (t) => t.cedula)
    }

    // ---- FORMATO "Todo junto": una sola tabla con TODOS los coordinadores seleccionados, numerada, con subtotal por coordinador y total general ----
    function buildCombinedRows() {
        const targets = orderedCoordinators()
        const rows = []
        let counter = 0
        const grand = { total: 0, inCensus: 0, notInCensus: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

        targets.forEach(({ coord, leaderStats: coordLeaders }) => {
            const coordName = personName(coord.person, coordByLastName)
            const sub = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]))

            coordLeaders.forEach((s) => {
                const leader = s.leader
                counter++
                STAT_KEYS.forEach((k) => {
                    grand[k] += s[k]
                    sub[k] += s[k]
                })

                rows.push({
                    '#': counter,
                    'CC Coordinador': coord.personCedula,
                    'Nombre Coordinador': coordName,
                    'CC Líder': leader.personCedula,
                    'Nombre Líder': personName(leader.person, leaderByLastName),
                    'Total Afiliados': s.total,
                    'En censo': s.inCensus,
                    'Sin censo': s.notInCensus,
                    Aprobados: s.approved,
                    Rechazados: s.rejected,
                    'Por validar': s.uploaded,
                    'Sin foto': s.noPhoto,
                })
            })

            // Subtotal de cada coordinador cuando van varios en la misma tabla
            if (targets.length > 1 && coordLeaders.length > 0) {
                rows.push({
                    '#': '',
                    'CC Coordinador': coord.personCedula,
                    'Nombre Coordinador': coordName,
                    'CC Líder': '',
                    'Nombre Líder': 'Subtotal',
                    'Total Afiliados': sub.total,
                    'En censo': sub.inCensus,
                    'Sin censo': sub.notInCensus,
                    Aprobados: sub.approved,
                    Rechazados: sub.rejected,
                    'Por validar': sub.uploaded,
                    'Sin foto': sub.noPhoto,
                })
            }
        })

        if (rows.length > 0) {
            rows.push({
                '#': '',
                'CC Coordinador': '',
                'Nombre Coordinador': '',
                'CC Líder': '',
                'Nombre Líder': 'TOTAL GENERAL',
                'Total Afiliados': grand.total,
                'En censo': grand.inCensus,
                'Sin censo': grand.notInCensus,
                Aprobados: grand.approved,
                Rechazados: grand.rejected,
                'Por validar': grand.uploaded,
                'Sin foto': grand.noPhoto,
            })
        }

        return rows
    }

    // ---- FORMATO "Por coordinador": un grupo (hoja/página) independiente por cada uno ----
    function buildGroups() {
        return orderedCoordinators().map(({ coord, leaderStats: coordLeaders }) => {
            const coordName = personName(coord.person, coordByLastName)

            const grand = { total: 0, inCensus: 0, notInCensus: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

            const rows = coordLeaders.map((s, index) => {
                const leader = s.leader
                grand.total += s.total
                grand.inCensus += s.inCensus
                grand.notInCensus += s.notInCensus
                grand.approved += s.approved
                grand.rejected += s.rejected
                grand.uploaded += s.uploaded
                grand.noPhoto += s.noPhoto

                return {
                    '#': index + 1,
                    'CC Líder': leader.personCedula,
                    'Nombre Líder': personName(leader.person, leaderByLastName),
                    'Total Afiliados': s.total,
                    'En censo': s.inCensus,
                    'Sin censo': s.notInCensus,
                    Aprobados: s.approved,
                    Rechazados: s.rejected,
                    'Por validar': s.uploaded,
                    'Sin foto': s.noPhoto,
                }
            })

            if (rows.length > 0) {
                rows.push({
                    '#': '',
                    'CC Líder': '',
                    'Nombre Líder': 'TOTAL',
                    'Total Afiliados': grand.total,
                    'En censo': grand.inCensus,
                    'Sin censo': grand.notInCensus,
                    Aprobados: grand.approved,
                    Rechazados: grand.rejected,
                    'Por validar': grand.uploaded,
                    'Sin foto': grand.noPhoto,
                })
            }

            return {
                sheetName: `${coordName} ${coord.personCedula.slice(-4)}`,
                sectionTitle: `Coordinador: ${coordName} (CC ${coord.personCedula}) — ${coordLeaders.length} líderes, ${grand.total} afiliados`,
                rows,
            }
        })
    }

    async function handleDownloadExcel() {
        const { exportToExcel, exportGroupedToExcel, todayStamp } = await import('../utils/reportUtils.js')
        if (format === 'combined') {
            exportToExcel(omitColumns(buildCombinedRows(), hiddenColumns), 'Coordinadores', `reporte_coordinadores_${todayStamp()}.xlsx`)
        } else {
            exportGroupedToExcel(omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_coordinadores_${todayStamp()}.xlsx`)
        }
    }

    async function handleDownloadPdf() {
        const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
        const options = {
            subtitle: orderLine([
                { who: 'coordinadores', specs: [sort.values.grupos], fields: COORD_FIELDS },
                { who: 'líderes', specs: leaderSpecs, fields: LEADER_FIELDS },
            ]),
        }
        if (format === 'combined') {
            exportToPdf('Reporte por Coordinador', omitColumns(buildCombinedRows(), hiddenColumns), `reporte_coordinadores_${todayStamp()}.pdf`, options)
        } else {
            exportGroupedToPdf('Reporte por Coordinador', omitColumnsInGroups(buildGroups(), hiddenColumns), `reporte_coordinadores_${todayStamp()}.pdf`, options)
        }
    }

    if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

    return (
        <div>
            <div className="bg-white rounded-lg shadow p-4 mb-4">
                <p className="font-medium text-gray-800 mb-1">Reporte por Coordinador</p>
                <p className="text-xs text-gray-500 mb-3">
                    Sus Líderes y cuántos afiliados tiene cada uno, con el desglose de verificación.
                </p>

                <div className="flex flex-wrap gap-2 mb-2">
                    <GroupSelect value={groupCode} onChange={handleGroupChange} />
                    <input
                        type="text"
                        placeholder="Buscar coordinador..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="flex-1 min-w-48 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                    />
                </div>

                <PersonPicker people={filteredCoordinators} selected={selected} onChange={setSelected} />

                {/* Selector de formato — aplica tanto a Excel como a PDF */}
                <div className="flex gap-4 mb-3 text-sm">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                            type="radio"
                            name="format"
                            checked={format === 'combined'}
                            onChange={() => setFormat('combined')}
                            className="accent-purple-600"
                        />
                        <span className="text-gray-700">Todo junto (una sola tabla)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                            type="radio"
                            name="format"
                            checked={format === 'separate'}
                            onChange={() => setFormat('separate')}
                            className="accent-purple-600"
                        />
                        <span className="text-gray-700">Por coordinador (hoja/página aparte)</span>
                    </label>
                </div>

                <SortControls
                    className="mb-3"
                    sort={sort}
                    rows={[
                        { level: 'grupos', label: 'Coordinadores por', fields: COORD_FIELDS },
                        { level: 'orden', label: 'Líderes por', fields: LEADER_FIELDS },
                        { level: 'orden2', label: 'luego por', fields: LEADER_FIELDS, optional: true },
                    ]}
                />

                <div className="flex gap-2">
                    <button
                        onClick={handleDownloadExcel}
                        disabled={selected.size === 0}
                        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                    >
                        Ver Excel
                    </button>
                    <button
                        onClick={handleDownloadPdf}
                        disabled={selected.size === 0}
                        className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
                    >
                        Ver PDF
                    </button>
                </div>
            </div>
        </div>
    )
}

export default CoordinatorsReport