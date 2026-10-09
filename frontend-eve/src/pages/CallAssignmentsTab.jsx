import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { MultiCoordinatorPicker, MultiLeaderPicker } from './AssignPickers.jsx'
import PersonLink from './PersonLink.jsx'

// Qué le toca llamar a cada Llamador: coordinadores completos (varios a la
// vez) o líderes sueltos, para repartir un coordinador grande. Cada
// coordinador o líder queda con UN solo llamador, y un llamador sin
// asignaciones no ve a nadie. canEdit: el Admin asigna y quita; el
// Supervisor solo mira.
const fmt = (n) => Number(n || 0).toLocaleString('es-CO')
const nameOf = (names, cedula) => names.get(cedula) ?? 'otro llamador'
const ownerText = (owner, me, names) => (owner === me ? 'ya lo tiene' : `con ${nameOf(names, owner)}`)

function CallAssignmentsTab({ canEdit }) {
  const [assignments, setAssignments] = useState([])
  const [llamadores, setLlamadores] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [callerCedula, setCallerCedula] = useState('')
  const [mode, setMode] = useState('coordinators') // 'coordinators' | 'leaders'
  const [coordinators, setCoordinators] = useState(null)
  const [leaders, setLeaders] = useState(null)
  const [chosenCoordinators, setChosenCoordinators] = useState([])
  const [chosenLeaders, setChosenLeaders] = useState([])
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState(null) // { assigned, skipped }

  function loadAssignments() {
    return api.get('/calls/assignments').then((res) => setAssignments(res.data))
  }

  useEffect(() => {
    Promise.all([api.get('/calls/assignments'), api.get('/calls/llamadores')])
      .then(([a, l]) => {
        setAssignments(a.data)
        setLlamadores(l.data)
      })
      .catch(() => setError('No se pudieron cargar las asignaciones.'))
      .finally(() => setLoading(false))
  }, [])

  // Coordinadores y líderes solo hacen falta para asignar
  useEffect(() => {
    if (!canEdit) return
    if (mode === 'coordinators' && coordinators === null) {
      api
        .get('/coordinators')
        .then((res) => setCoordinators(res.data))
        .catch(() => setCoordinators([]))
    }
    if (mode === 'leaders' && leaders === null) {
      api
        .get('/leaders')
        .then((res) => setLeaders(res.data))
        .catch(() => setLeaders([]))
    }
  }, [canEdit, mode, coordinators, leaders])

  const callerName = useMemo(() => new Map(llamadores.map((l) => [l.personCedula, l.name])), [llamadores])

  // Quién tiene qué hoy — para no dejar elegir lo que ya está con alguien
  const coordinatorOwner = useMemo(
    () => new Map(assignments.filter((a) => a.kind === 'coordinator').map((a) => [a.coordinatorCedula, a.callerCedula])),
    [assignments],
  )
  const leaderOwner = useMemo(
    () => new Map(assignments.filter((a) => a.kind === 'leader').map((a) => [a.leaderCedula, a.callerCedula])),
    [assignments],
  )

  const coordinatorOptions = useMemo(
    () =>
      (coordinators ?? [])
        .map((c) => ({ cedula: c.personCedula, name: fullName(c.person), detail: c.group?.name ? `Grupo ${c.group.name}` : '' }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [coordinators],
  )

  const unavailableCoordinators = useMemo(() => {
    const out = {}
    for (const [cedula, owner] of coordinatorOwner) out[cedula] = ownerText(owner, callerCedula, callerName)
    for (const a of assignments) {
      if (a.kind !== 'leader' || a.callerCedula === callerCedula || out[a.coordinatorCedula]) continue
      out[a.coordinatorCedula] = `tiene líderes con ${nameOf(callerName, a.callerCedula)}`
    }
    return out
  }, [coordinatorOwner, assignments, callerCedula, callerName])

  const unavailableLeaders = useMemo(() => {
    const out = {}
    for (const l of leaders ?? []) {
      const owner = leaderOwner.get(l.personCedula)
      const coordinatorWith = coordinatorOwner.get(l.coordinatorCedula)
      if (owner) out[l.personCedula] = ownerText(owner, callerCedula, callerName)
      else if (coordinatorWith === callerCedula) out[l.personCedula] = 'ya tiene a su coordinador'
      else if (coordinatorWith) out[l.personCedula] = `su coordinador está con ${nameOf(callerName, coordinatorWith)}`
    }
    return out
  }, [leaders, leaderOwner, coordinatorOwner, callerCedula, callerName])

  const chosenCount = mode === 'coordinators' ? chosenCoordinators.length : chosenLeaders.length

  async function handleAssign() {
    if (!callerCedula || chosenCount === 0) return
    setSaving(true)
    setResult(null)
    try {
      const body =
        mode === 'coordinators' ? { callerCedula, coordinatorCedulas: chosenCoordinators } : { callerCedula, leaderCedulas: chosenLeaders }
      const { data } = await api.post('/calls/assignments', body)
      setResult(data)
      setChosenCoordinators([])
      setChosenLeaders([])
      await loadAssignments()
    } catch (err) {
      setResult({ error: err.response?.data?.message || 'No se pudo asignar' })
    } finally {
      setSaving(false)
    }
  }

  async function handleUnassign(a) {
    const what = a.kind === 'coordinator' ? `el coordinador ${a.coordinatorName}` : `el líder ${a.leaderName}`
    if (!confirm(`¿Quitarle a ${a.callerName} ${what}? Dejará de ver esos afiliados.`)) return
    await api.delete(`/calls/assignments/${a.id}`)
    await loadAssignments()
  }

  // Agrupado por llamador (también los que no tienen nada: no ven a nadie)
  const groups = useMemo(() => {
    const byCaller = new Map(llamadores.map((l) => [l.personCedula, { ...l, rows: [] }]))
    for (const a of assignments) {
      if (!byCaller.has(a.callerCedula))
        byCaller.set(a.callerCedula, { personCedula: a.callerCedula, name: a.callerName, username: '', rows: [] })
      byCaller.get(a.callerCedula).rows.push(a)
    }
    return [...byCaller.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [assignments, llamadores])
  const withoutAssignments = groups.filter((g) => g.rows.length === 0)

  async function handleDownload(format) {
    const rosterGroups = groups
      .filter((g) => g.rows.length > 0)
      .map((g) => ({
        sheetName: g.name,
        sectionTitle: `Llamador: ${g.name}${g.username ? ` (${g.username})` : ''}`,
        rows: g.rows.map((a) => ({
          Tipo: a.kind === 'coordinator' ? 'Coordinador completo' : 'Líder suelto',
          Coordinador: a.coordinatorName,
          Líder: a.leaderName ?? 'Todos',
          Afiliados: a.affiliates,
        })),
      }))
    const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'excel') exportGroupedToExcel(rosterGroups, `asignaciones-llamadas-${todayStamp()}.xlsx`)
    else exportGroupedToPdf('Asignaciones de Llamadas', rosterGroups, `asignaciones-llamadas-${todayStamp()}.pdf`)
  }

  if (loading) return <p className="text-sm text-gray-500 text-center py-8">Cargando...</p>
  if (error) return <p className="text-sm text-red-600">{error}</p>

  return (
    <div className="space-y-4">
      {withoutAssignments.length > 0 && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
          {withoutAssignments.length === 1 ? '1 llamador no tiene' : `${withoutAssignments.length} llamadores no tienen`} nada asignado y no
          ven a ningún afiliado: {withoutAssignments.map((g) => g.name).join(', ')}.
        </p>
      )}

      {canEdit && (
        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <p className="font-medium text-gray-800">Asignar a un llamador</p>
          {llamadores.length === 0 ? (
            <p className="text-sm text-gray-400">Todavía no hay Llamadores — créalos en Credenciales.</p>
          ) : (
            <>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Llamador</label>
                <select
                  value={callerCedula}
                  onChange={(e) => {
                    setCallerCedula(e.target.value)
                    setResult(null)
                  }}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                >
                  <option value="">Elige un llamador...</option>
                  {llamadores.map((l) => (
                    <option key={l.personCedula} value={l.personCedula}>
                      {l.name} ({l.username})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex text-xs rounded-full border border-gray-300 overflow-hidden w-fit">
                {[
                  ['coordinators', 'Coordinadores completos'],
                  ['leaders', 'Líderes sueltos'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => {
                      setMode(id)
                      setResult(null)
                    }}
                    className={`px-3 py-1 ${mode === id ? 'bg-purple-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mode === 'coordinators' ? (
                coordinators === null ? (
                  <p className="text-sm text-gray-400">Cargando coordinadores...</p>
                ) : (
                  <MultiCoordinatorPicker
                    coordinators={coordinatorOptions}
                    value={chosenCoordinators}
                    onChange={setChosenCoordinators}
                    unavailable={unavailableCoordinators}
                  />
                )
              ) : leaders === null ? (
                <p className="text-sm text-gray-400">Cargando líderes...</p>
              ) : (
                <MultiLeaderPicker leaders={leaders} value={chosenLeaders} onChange={setChosenLeaders} unavailable={unavailableLeaders} />
              )}
              <button
                onClick={handleAssign}
                disabled={saving || !callerCedula || chosenCount === 0}
                className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {saving ? 'Asignando...' : `Asignar ${chosenCount || ''} ${mode === 'coordinators' ? 'coordinador(es)' : 'líder(es)'}`}
              </button>
              {result?.error && <p className="text-sm text-red-600">{result.error}</p>}
              {result && !result.error && (
                <div className="text-sm">
                  <p className="text-green-700">Se asignaron {result.assigned}.</p>
                  {result.skipped.length > 0 && (
                    <div className="text-amber-800 mt-1">
                      <p>No se asignaron {result.skipped.length}:</p>
                      <ul className="list-disc pl-5 text-xs">
                        {result.skipped.slice(0, 15).map((s) => (
                          <li key={s.cedula}>
                            {s.name} — {s.reason}
                          </li>
                        ))}
                        {result.skipped.length > 15 && <li>y {result.skipped.length - 15} más</li>}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <p className="font-medium text-gray-800">Asignaciones por llamador</p>
          {assignments.length > 0 && (
            <div className="flex gap-2">
              <button
                onClick={() => handleDownload('excel')}
                className="text-xs bg-green-600 text-white px-3 py-1.5 rounded hover:bg-green-700"
              >
                Excel
              </button>
              <button onClick={() => handleDownload('pdf')} className="text-xs bg-red-600 text-white px-3 py-1.5 rounded hover:bg-red-700">
                PDF
              </button>
            </div>
          )}
        </div>
        {groups.length === 0 ? (
          <p className="text-sm text-gray-400">Todavía no hay Llamadores.</p>
        ) : (
          <div className="space-y-3">
            {groups.map((g) => {
              const total = g.rows.reduce((s, a) => s + a.affiliates, 0)
              return (
                <div key={g.personCedula} className="border border-gray-200 rounded p-3">
                  <p className="text-sm font-medium text-gray-800">
                    {g.name}
                    {g.username && <span className="text-gray-400 font-normal"> ({g.username})</span>}
                    <span className="text-gray-500 font-normal"> — {fmt(total)} afiliado(s)</span>
                  </p>
                  {g.rows.length === 0 ? (
                    <p className="text-xs text-amber-700 mt-1">Sin asignaciones: no ve a ningún afiliado</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {g.rows.map((a) => (
                        <span
                          key={a.id}
                          className={`flex items-center gap-1 text-xs px-2 py-1 rounded-full ${
                            a.kind === 'coordinator' ? 'bg-purple-50 text-purple-700' : 'bg-sky-50 text-sky-800'
                          }`}
                        >
                          {a.kind === 'coordinator' ? (
                            <PersonLink cedula={a.coordinatorCedula}>{a.coordinatorName}</PersonLink>
                          ) : (
                            <>
                              <PersonLink cedula={a.leaderCedula}>{a.leaderName}</PersonLink>
                              <span className="opacity-70">(de {a.coordinatorName})</span>
                            </>
                          )}
                          <span className="opacity-70">· {fmt(a.affiliates)}</span>
                          {canEdit && (
                            <button onClick={() => handleUnassign(a)} className="opacity-60 hover:opacity-100 px-1" aria-label="Quitar">
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <p className="text-xs text-gray-400 mt-3">
          <span className="inline-block w-2 h-2 rounded-full bg-purple-300 mr-1" />
          Coordinador completo
          <span className="inline-block w-2 h-2 rounded-full bg-sky-300 ml-3 mr-1" />
          Líder suelto · el número es cuántos afiliados trae
        </p>
      </div>
    </div>
  )
}

export default CallAssignmentsTab
