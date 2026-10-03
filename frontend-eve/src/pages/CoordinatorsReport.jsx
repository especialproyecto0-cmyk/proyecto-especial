import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import GroupSelect from './GroupSelect.jsx'
import { scopeByGroup } from '../utils/groupScope.js'
import { FichaLink } from './PersonLink.jsx'

function CoordinatorsReport() {
    const [allCoordinators, setCoordinators] = useState([])
    const [allLeaders, setLeaders] = useState([])
    const [allAffiliates, setAffiliates] = useState([])
    const [loading, setLoading] = useState(true)
    const [groupCode, setGroupCode] = useState('')

    const { coordinators, leaders, affiliates } = useMemo(
        () => scopeByGroup({ coordinators: allCoordinators, leaders: allLeaders, affiliates: allAffiliates }, groupCode),
        [allCoordinators, allLeaders, allAffiliates, groupCode],
    )

    function handleGroupChange(code) {
        setGroupCode(code)
        setSelected(new Set())
    }

    const [search, setSearch] = useState('')
    const [selected, setSelected] = useState(new Set())
    const [format, setFormat] = useState('combined') // 'combined' | 'separate'

    useEffect(() => {
        Promise.all([api.get('/coordinators'), api.get('/leaders'), api.get('/affiliates')]).then(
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

    function toggle(cedula) {
        setSelected((prev) => {
            const next = new Set(prev)
            if (next.has(cedula)) next.delete(cedula)
            else next.add(cedula)
            return next
        })
    }

    function toggleAll() {
        setSelected((prev) => {
            const next = new Set(prev)
            const allSelected = filteredCoordinators.every((c) => next.has(c.personCedula))
            filteredCoordinators.forEach((c) => {
                if (allSelected) next.delete(c.personCedula)
                else next.add(c.personCedula)
            })
            return next
        })
    }

    function leaderStats(leaderCedula) {
        const leaderAffiliates = affiliates.filter((a) => a.leaderCedula === leaderCedula)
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

    // ---- FORMATO "Todo junto": una sola tabla con TODOS los coordinadores seleccionados, numerada, con un total general ----
    function buildCombinedRows() {
        const targetCoordinators = coordinators.filter((c) => selected.has(c.personCedula))
        const rows = []
        let counter = 0
        const grand = { total: 0, inCensus: 0, notInCensus: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

        targetCoordinators.forEach((coord) => {
            const coordName = `${coord.person.firstName} ${coord.person.lastName}`
            const coordLeaders = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)

            coordLeaders.forEach((leader) => {
                counter++
                const s = leaderStats(leader.personCedula)
                grand.total += s.total
                grand.inCensus += s.inCensus
                grand.notInCensus += s.notInCensus
                grand.approved += s.approved
                grand.rejected += s.rejected
                grand.uploaded += s.uploaded
                grand.noPhoto += s.noPhoto

                rows.push({
                    '#': counter,
                    'CC Coordinador': coord.personCedula,
                    'Nombre Coordinador': coordName,
                    'CC Líder': leader.personCedula,
                    'Nombre Líder': `${leader.person.firstName} ${leader.person.lastName}`,
                    'Total Afiliados': s.total,
                    'En censo': s.inCensus,
                    'Sin censo': s.notInCensus,
                    Aprobados: s.approved,
                    Rechazados: s.rejected,
                    'Por validar': s.uploaded,
                    'Sin foto': s.noPhoto,
                })
            })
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
        const targetCoordinators = coordinators.filter((c) => selected.has(c.personCedula))

        return targetCoordinators.map((coord) => {
            const coordLeaders = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)
            const coordName = `${coord.person.firstName} ${coord.person.lastName}`

            const grand = { total: 0, inCensus: 0, notInCensus: 0, approved: 0, rejected: 0, uploaded: 0, noPhoto: 0 }

            const rows = coordLeaders.map((leader, index) => {
                const s = leaderStats(leader.personCedula)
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
                    'Nombre Líder': `${leader.person.firstName} ${leader.person.lastName}`,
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
            exportToExcel(buildCombinedRows(), 'Coordinadores', `reporte_coordinadores_${todayStamp()}.xlsx`)
        } else {
            exportGroupedToExcel(buildGroups(), `reporte_coordinadores_${todayStamp()}.xlsx`)
        }
    }

    async function handleDownloadPdf() {
        const { exportToPdf, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
        if (format === 'combined') {
            exportToPdf('Reporte por Coordinador', buildCombinedRows(), `reporte_coordinadores_${todayStamp()}.pdf`)
        } else {
            exportGroupedToPdf('Reporte por Coordinador', buildGroups(), `reporte_coordinadores_${todayStamp()}.pdf`)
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

                <div className="flex justify-between items-center mb-2">
                    <p className="text-xs text-gray-500">{selected.size} seleccionados</p>
                    <button onClick={toggleAll} className="text-xs text-purple-600 hover:underline">
                        {filteredCoordinators.every((c) => selected.has(c.personCedula)) && filteredCoordinators.length > 0
                            ? 'Deseleccionar todos'
                            : 'Seleccionar todos'}
                    </button>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1 mb-3 border border-gray-100 rounded p-2">
                    {filteredCoordinators.map((c) => (
                        <label key={c.personCedula} className="flex items-center gap-2 text-sm py-1 cursor-pointer hover:bg-gray-50 rounded px-1">
                            <input
                                type="checkbox"
                                checked={selected.has(c.personCedula)}
                                onChange={() => toggle(c.personCedula)}
                                className="accent-purple-600"
                            />
                            <span className="text-gray-700">
                                {c.person.firstName} {c.person.lastName}
                            </span>
                            <span className="text-gray-400 text-xs">CC {c.personCedula}</span>
                            <FichaLink cedula={c.personCedula} />
                        </label>
                    ))}
                </div>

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

                <div className="flex gap-2">
                    <button
                        onClick={handleDownloadExcel}
                        disabled={selected.size === 0}
                        className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
                    >
                        Descargar Excel
                    </button>
                    <button
                        onClick={handleDownloadPdf}
                        disabled={selected.size === 0}
                        className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
                    >
                        Descargar PDF
                    </button>
                </div>
            </div>
        </div>
    )
}

export default CoordinatorsReport