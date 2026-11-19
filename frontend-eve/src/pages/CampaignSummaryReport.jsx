import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { getReportAffiliates } from '../utils/reportData.js'
import useUrlTab from '../hooks/useUrlTab.js'
import { SORT_PARAMS } from '../hooks/useReportSort.js'
import { isAtlantico, isBarranquilla, normalizeText } from '../utils/campaignTotals.js'
import CampaignTotalsBreakdown from './CampaignTotalsBreakdown.jsx'

// Ver: la campaña completa (las cifras de siempre) o un renglón por coordinador o por líder
const VIEW_SLUGS = { campaign: 'campana', coordinators: 'coordinadores', leaders: 'lideres' }
const VIEW_LABELS = { campaign: 'Campaña completa', coordinators: 'Por coordinador', leaders: 'Por líder' }

function slug(text) {
  return normalizeText(text).replace(/[^A-Z0-9]+/g, '_').toLowerCase() || 'todos'
}

// La misma "planilla de totales" que ya usa Elector (resumen_general /
// RESUMEN_GRUPO): un puñado de cifras puntuales de toda la operación —
// cuántos ingresaron, cuántos válidos en censo, dentro/fuera de Atlántico, en
// Barranquilla, y por localidad — en vez de una tabla fila por fila como los
// demás informes. Se filtra por Grupo para verla de un solo equipo, o se deja
// "Todos los grupos" para el total de la campaña completa.
function CampaignSummaryReport() {
  const [view, setView] = useUrlTab('tipo', VIEW_SLUGS, 'campaign', SORT_PARAMS)
  const [groups, setGroups] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [leaders, setLeaders] = useState([])
  const [affiliates, setAffiliates] = useState([])
  const [conflicts, setConflicts] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedGroup, setSelectedGroup] = useState('')

  useEffect(() => {
    Promise.all([
      api.get('/groups'),
      api.get('/coordinators'),
      // Solo cuenta: le bastan 7 columnas (punto 58)
      getReportAffiliates(api, { set: 'resumen' }),
      api.get('/affiliates/claims'),
      api.get('/leaders'),
    ]).then(
      ([groupsRes, coordsRes, affiliatesRes, claimsRes, leadersRes]) => {
        setGroups(groupsRes.data)
        setCoordinators(coordsRes.data)
        setLeaders(leadersRes.data)
        setAffiliates(affiliatesRes.data)
        setConflicts(claimsRes.data)
        setLoading(false)
      },
    )
  }, [])

  const groupByCoordinatorCedula = useMemo(
    () => new Map(coordinators.map((c) => [c.personCedula, c.groupCode])),
    [coordinators],
  )

  const scoped = useMemo(
    () => (selectedGroup ? affiliates.filter((a) => a.leader?.coordinator?.groupCode === selectedGroup) : affiliates),
    [affiliates, selectedGroup],
  )

  // Un cruce "pertenece" al Grupo si CUALQUIERA de los dos lados (quien se
  // quedó con la cédula, o quien la intentó y perdió) es de ese Grupo — mismo
  // criterio que ya usa ClaimsSystemReport para su vista "por coordinador".
  const scopedConflicts = useMemo(() => {
    if (!selectedGroup) return conflicts
    return conflicts.filter(
      (c) =>
        groupByCoordinatorCedula.get(c.winner.coordinatorCedula) === selectedGroup ||
        groupByCoordinatorCedula.get(c.loser.coordinatorCedula) === selectedGroup,
    )
  }, [conflicts, selectedGroup, groupByCoordinatorCedula])

  // Lo mismo, recortado por grupo, para la vista por coordinador o por líder
  const breakdownData = useMemo(
    () => ({
      coordinators: selectedGroup ? coordinators.filter((c) => c.groupCode === selectedGroup) : coordinators,
      leaders: selectedGroup
        ? leaders.filter((l) => (l.coordinator?.groupCode ?? groupByCoordinatorCedula.get(l.coordinatorCedula)) === selectedGroup)
        : leaders,
      affiliates: scoped,
      conflicts: scopedConflicts,
    }),
    [coordinators, leaders, scoped, scopedConflicts, selectedGroup, groupByCoordinatorCedula],
  )

  const rows = useMemo(() => {
    const total = scoped.length
    const found = scoped.filter((a) => a.crossStatus === 'found')
    const notFound = scoped.filter((a) => a.crossStatus === 'not_found').length
    const notCrossed = scoped.filter((a) => a.crossStatus === 'not_crossed').length
    const inAtlantico = found.filter((a) => isAtlantico(a.votingDepartment))
    const outsideAtlantico = found.length - inAtlantico.length
    const inBarranquilla = inAtlantico.filter((a) => isBarranquilla(a.votingMunicipality)).length

    // Por localidad, SOLO dentro de Atlántico (fuera de Atlántico no tiene
    // localidades de Barranquilla) — incluye "SIN LOCALIDAD" para los que
    // están en el censo pero cuyo puesto no se pudo resolver contra divipol.
    const localityMap = new Map()
    inAtlantico.forEach((a) => {
      const key = a.votingLocality || 'SIN LOCALIDAD'
      localityMap.set(key, (localityMap.get(key) || 0) + 1)
    })
    const localityRows = Array.from(localityMap.entries())
      .map(([locality, count]) => ({ Concepto: `Localidad: ${locality}`, Total: count }))
      .sort((a, b) => b.Total - a.Total)

    const base = [
      { Concepto: selectedGroup ? 'Total ingresados en este grupo' : 'Total ingresados al sistema', Total: total },
      { Concepto: 'Encontrados en el censo', Total: found.length },
      { Concepto: 'No encontrados en el censo', Total: notFound },
      { Concepto: 'Sin cruzar todavía', Total: notCrossed },
      { Concepto: 'Cruces (cédula disputada entre líderes)', Total: scopedConflicts.length },
      { Concepto: 'En el departamento Atlántico', Total: inAtlantico.length },
      { Concepto: 'Fuera del departamento Atlántico', Total: outsideAtlantico },
      { Concepto: 'En la ciudad de Barranquilla', Total: inBarranquilla },
      ...localityRows,
    ]

    return base.map((row, index) => ({ Item: index + 1, ...row }))
  }, [scoped, selectedGroup, scopedConflicts])

  const groupName = selectedGroup ? (groups.find((g) => g.code === selectedGroup)?.name ?? selectedGroup) : 'Todos los grupos'

  async function handleDownloadExcel() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    exportToExcel(rows, 'Resumen', `totales_campana_${slug(groupName)}_${todayStamp()}.xlsx`)
  }

  async function handleDownloadPdf() {
    const { exportToPdf, todayStamp } = await import('../utils/reportUtils.js')
    exportToPdf(`Totales de la Campaña — ${groupName}`, rows, `totales_campana_${slug(groupName)}_${todayStamp()}.pdf`)
  }

  if (loading) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Totales de la Campaña</p>
      <p className="text-xs text-gray-500 mb-3">
        Cifras puntuales de toda la operación: cuántos, válidos en censo, cruces entre líderes, dentro/fuera de Atlántico, en Barranquilla, y por localidad. Por coordinador o por líder, las mismas cifras con un renglón por cada uno, para compararlos.
      </p>

      <div className="flex rounded-lg border border-gray-300 overflow-hidden w-full sm:w-auto sm:inline-flex mb-3" role="group" aria-label="Ver">
        {Object.entries(VIEW_LABELS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={`flex-1 sm:flex-none text-sm px-4 py-2 ${view === id ? 'bg-purple-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mb-3 max-w-xs">
        <label className="block text-xs text-gray-500 mb-1">Grupo</label>
        <select
          value={selectedGroup}
          onChange={(e) => setSelectedGroup(e.target.value)}
          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
        >
          <option value="">Todos los grupos</option>
          {groups.map((g) => (
            <option key={g.code} value={g.code}>
              {g.name}
            </option>
          ))}
        </select>
      </div>

      {view !== 'campaign' ? (
        <CampaignTotalsBreakdown kind={view} data={breakdownData} groupName={groupName} />
      ) : (
        <>
          <div className="flex gap-2 mb-4">
            <button
              onClick={handleDownloadExcel}
              disabled={rows.length === 0}
              className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Ver Excel
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={rows.length === 0}
              className="bg-gray-700 text-white text-sm px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              Ver PDF
            </button>
          </div>

          <table className="w-full text-sm border border-gray-200 rounded overflow-hidden">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left px-3 py-2 font-medium text-gray-600 w-12">#</th>
                <th className="text-left px-3 py-2 font-medium text-gray-600">Concepto</th>
                <th className="text-right px-3 py-2 font-medium text-gray-600 w-24">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Item} className="border-t border-gray-100">
                  <td className="px-3 py-2 text-gray-500">{r.Item}</td>
                  <td className="px-3 py-2 text-gray-800">{r.Concepto}</td>
                  <td className="px-3 py-2 text-right font-medium text-gray-800">{r.Total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

export default CampaignSummaryReport
