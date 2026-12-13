import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { fullName, formatDate, AFFILIATE_FLAG_REASON_LABEL } from '../utils/pedagogyUtils.js'
import PedagogoLocationsMap from './PedagogoLocationsMap.jsx'
import { ProgressTab, HistoryTab } from './AffiliatePedagogyAdminPanel.jsx'
import PersonLink from './PersonLink.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// Vista de consulta para el Visor — mismos datos que AffiliatePedagogyAdminPanel,
// reutilizando sus dos pestañas que ya eran 100% de solo lectura (Progreso e
// Historial, exportadas desde ese archivo) y armando el resto (pedagogos con
// lo asignado, marcados para eliminar) en una sola página para hojear, sin
// pestañas de acciones — ni Rondas (crear/borrar) ni Asignaciones (asignar)
// ni el botón de "Confirmar eliminación" aparecen aquí; el backend tampoco
// los dejaría pasar así se intentaran.
function ViewerAffiliatePedagogyPanel() {
  const [rounds, setRounds] = useState([])
  const [pedagogos, setPedagogos] = useState([])
  const [loadingBase, setLoadingBase] = useState(true)

  const [roundId, setRoundId] = useState(null)
  const [assignments, setAssignments] = useState([])
  const [loadingAssignments, setLoadingAssignments] = useState(false)

  const [flaggedRoundId, setFlaggedRoundId] = useState('')
  const [flagged, setFlagged] = useState([])
  const [loadingFlagged, setLoadingFlagged] = useState(true)

  useEffect(() => {
    Promise.all([api.get('/affiliate-pedagogy/rounds'), api.get('/affiliate-pedagogy/pedagogos')]).then(([roundsRes, pedagogosRes]) => {
      setRounds(roundsRes.data)
      setPedagogos(pedagogosRes.data)
      if (roundsRes.data.length > 0) setRoundId(roundsRes.data[roundsRes.data.length - 1].id)
      setLoadingBase(false)
    })
  }, [])

  useEffect(() => {
    if (!roundId) return
    Promise.resolve().then(() => setLoadingAssignments(true))
    api
      .get('/affiliate-pedagogy/assignments', { params: { roundId } })
      .then((res) => setAssignments(res.data))
      .finally(() => setLoadingAssignments(false))
  }, [roundId])

  useEffect(() => {
    Promise.resolve().then(() => setLoadingFlagged(true))
    const params = {}
    if (flaggedRoundId) params.roundId = flaggedRoundId
    api
      .get('/affiliate-pedagogy/flagged', { params })
      .then((res) => setFlagged(res.data))
      .finally(() => setLoadingFlagged(false))
  }, [flaggedRoundId])

  if (loadingBase) return <div className="p-4 text-center text-gray-500">Cargando...</div>

  const assignmentsByPedagogo = pedagogos.map((p) => ({
    pedagogo: p,
    assignments: assignments.filter((a) => a.pedagogoCedula === p.personCedula),
  }))

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Vista de consulta — aquí solo se mira, no se puede asignar, marcar ni borrar nada.</p>

      <PedagogoLocationsMap endpoint="/affiliate-pedagogy/pedagogos-locations" title="Dónde están los Pedagogos de Afiliados ahora" />

      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <p className="font-medium text-gray-800">Pedagogos y qué líderes tienen asignados</p>
          {rounds.length > 1 && (
            <select
              value={roundId ?? ''}
              onChange={(e) => setRoundId(Number(e.target.value))}
              className="text-sm border border-gray-300 rounded px-2 py-1.5"
            >
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {rounds.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía no hay ninguna ronda creada.</p>
        ) : loadingAssignments ? (
          <p className="text-sm text-gray-500">Cargando...</p>
        ) : pedagogos.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía no hay ningún Pedagogo creado.</p>
        ) : (
          <div className="space-y-3">
            {assignmentsByPedagogo.map(({ pedagogo, assignments: pedagogoAssignments }) => (
              <div key={pedagogo.personCedula} className="border border-gray-200 rounded p-3">
                <p className="text-sm font-medium text-gray-800 mb-1">{titleCaseName(fullName(pedagogo.person))}</p>
                {pedagogoAssignments.length === 0 ? (
                  <p className="text-xs text-gray-400">Sin líderes asignados en esta ronda</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {pedagogoAssignments.map((a) => (
                      <span key={a.id} className="text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded-full">
                        <PersonLink cedula={a.leaderCedula}>{titleCaseName(fullName(a.leader?.person))}</PersonLink>{' '}
                        <span className="text-purple-400">({titleCaseName(fullName(a.leader?.coordinator?.person))})</span>
                        {a.closedBy && <span className="text-amber-700"> · cerrada, ya está en {a.closedBy.roundName}</span>}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ProgressTab />

      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <p className="font-medium text-gray-800">
            Marcados para eliminar {flagged.length > 0 && <span className="text-red-600">({flagged.length})</span>}
          </p>
          {rounds.length > 1 && (
            <select
              value={flaggedRoundId}
              onChange={(e) => setFlaggedRoundId(e.target.value)}
              className="text-xs border border-gray-300 rounded px-2 py-1"
            >
              <option value="">Todas las rondas</option>
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {loadingFlagged ? (
          <p className="text-sm text-gray-500 mt-2">Cargando...</p>
        ) : flagged.length === 0 ? (
          <p className="text-sm text-gray-400 mt-2">Nadie marcado por ahora.</p>
        ) : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 text-xs border-b border-gray-200">
                  <th className="pb-1 pr-2 font-medium">Afiliado</th>
                  <th className="pb-1 pr-2 font-medium">Líder</th>
                  <th className="pb-1 pr-2 font-medium">Coordinador</th>
                  <th className="pb-1 pr-2 font-medium">Motivo</th>
                  <th className="pb-1 pr-2 font-medium">Marcado por</th>
                  <th className="pb-1 font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {flagged.map((r) => (
                  <tr key={r.personCedula} className="border-b border-gray-100">
                    <td className="py-1.5 pr-2 text-gray-800">
                      <PersonLink cedula={r.personCedula}>
                        {titleCaseName(`${r?.firstName ?? ''} ${r?.lastName ?? ''}`)}
                      </PersonLink>{' '}
                      <span className="text-xs text-gray-400">CC {r.personCedula}</span>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      <PersonLink cedula={r.leaderCedula}>{titleCaseName(r.leaderName)}</PersonLink>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      <PersonLink cedula={r.coordinatorCedula}>{titleCaseName(r.coordinatorName)}</PersonLink>
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">
                      {AFFILIATE_FLAG_REASON_LABEL[r.reason] ?? r.reason}
                      {r.comment && <span className="text-xs text-gray-400"> — {r.comment}</span>}
                    </td>
                    <td className="py-1.5 pr-2 text-gray-600">{titleCaseName(r.flaggedByName)}</td>
                    <td className="py-1.5 text-gray-400 text-xs">{formatDate(r.flaggedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <HistoryTab />
    </div>
  )
}

export default ViewerAffiliatePedagogyPanel
