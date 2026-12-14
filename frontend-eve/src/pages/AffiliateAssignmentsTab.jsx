import { useState, useEffect, useMemo } from 'react'
import { isSuspended } from '../utils/accountStatus.js'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { groupState, toggleGroup, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { bulkAssignedText } from '../utils/affiliateSuggestions.js'
import PersonLink from './PersonLink.jsx'
import { AssignedGroup, Notice, PickerGroup, SearchBox, Segmented, SelectionBar, Stat, control } from './assignmentsUi.jsx'
import { byName, matches } from '../utils/assignmentsList.js'
import useOpenGroups from '../hooks/useOpenGroups.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { splitQuestion } from '../utils/confirmText.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Pedagogía de Afiliados › Asignaciones. Arriba, cómo va la ronda; luego
// asignar (un pedagogo + los líderes que se marquen, de uno o varios
// Coordinadores, cada uno con todos sus afiliados); y abajo los asignados,
// por Pedagogo o por Coordinador, para revisar, descargar o quitar — uno a
// uno, o marcando (la casilla de un Pedagogo marca todos sus líderes).
function AffiliateAssignmentsTab({ rounds, pedagogos, leaders }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [roundId, setRoundId] = useState(rounds[rounds.length - 1]?.id ?? null)
  const [assignments, setAssignments] = useState([])
  const [loading, setLoading] = useState(false)
  const [reload, setReload] = useState(0)

  // Asignar
  const [pedagogo, setPedagogo] = useState('')
  const [pickQuery, setPickQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [openCoordinator, setOpenCoordinator] = useState(null)
  const [saving, setSaving] = useState(false)
  const [assignNotice, setAssignNotice] = useState(null)

  // Asignados
  const [groupBy, setGroupBy] = useState('pedagogo') // 'pedagogo' | 'coordinator'
  const [listQuery, setListQuery] = useState('')
  const [rosterFilter, setRosterFilter] = useState('todos')
  const [marked, setMarked] = useState(() => new Set()) // ids de asignación
  const [removing, setRemoving] = useState(false)
  const [listNotice, setListNotice] = useState(null) // { text, error?, undo? }
  const [undoing, setUndoing] = useState(false)
  const openGroups = useOpenGroups()

  useEffect(() => {
    if (!roundId) return
    let alive = true
    Promise.resolve().then(() => alive && setLoading(true))
    api
      .get('/affiliate-pedagogy/assignments', { params: { roundId } })
      .then((res) => alive && setAssignments(res.data))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [roundId, reload])

  const roundName = rounds.find((r) => r.id === roundId)?.name ?? ''
  const assignedSet = useMemo(() => new Set(assignments.map((a) => a.leaderCedula)), [assignments])
  const pedagogoName = fullName(pedagogos.find((p) => p.personCedula === pedagogo)?.person)

  // Líderes sin asignar en esta ronda, por Coordinador
  const unassignedGroups = useMemo(() => {
    const q = pickQuery.trim().toLowerCase()
    const map = new Map()
    for (const l of leaders) {
      if (assignedSet.has(l.personCedula)) continue
      const coordinatorName = fullName(l.coordinator?.person) || 'Sin coordinador'
      const leaderName = fullName(l.person)
      if (q && !matches(q, leaderName, l.personCedula, coordinatorName)) continue
      const key = l.coordinatorCedula ?? 'sin-coordinador'
      const group = map.get(key) ?? { key, name: coordinatorName, leaders: [] }
      group.leaders.push({ leaderCedula: l.personCedula, leaderName })
      map.set(key, group)
    }
    for (const g of map.values()) g.leaders.sort((a, b) => byName(a.leaderName, b.leaderName))
    return [...map.values()].sort((a, b) => byName(a.name, b.name))
  }, [leaders, assignedSet, pickQuery])
  const unassignedTotal = leaders.filter((l) => !assignedSet.has(l.personCedula)).length
  const picked = [...selected].filter((c) => !assignedSet.has(c))

  function changeRound(id) {
    setRoundId(id)
    setSelected(new Set())
    setMarked(new Set())
    setAssignNotice(null)
    setListNotice(null)
  }

  async function handleAssign() {
    if (!roundId || !pedagogo || picked.length === 0) return
    setSaving(true)
    setAssignNotice(null)
    try {
      const { data } = await api.post('/affiliate-pedagogy/assignments/bulk', { roundId, pedagogoCedula: pedagogo, leaderCedulas: picked })
      setAssignNotice({ text: `${bulkAssignedText(data)} (a ${titleCaseName(pedagogoName)})` })
      setSelected(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      setAssignNotice({ text: err.response?.data?.message || 'No se pudo asignar', error: true })
    } finally {
      setSaving(false)
    }
  }

  // Quitar: una fila (con confirmación) o todas las marcadas. Al quitar en
  // bloque queda "Deshacer", que las vuelve a asignar a su mismo Pedagogo.
  async function removeAssignments(rows, question) {
    if (rows.length === 0 || !(await confirm({ ...splitQuestion(question), confirmLabel: 'Quitar', danger: true }))) return
    setRemoving(true)
    setListNotice(null)
    try {
      const { data } = await api.post('/affiliate-pedagogy/assignments/bulk-remove', { ids: rows.map((a) => a.id) })
      const undo = rows.map((a) => ({ pedagogoCedula: a.pedagogoCedula, leaderCedula: a.leaderCedula }))
      setListNotice({ text: `Se quitaron ${leadersText(data.removed)} de ${roundName}.`, undo })
      setMarked(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo quitar', error: true })
    } finally {
      setRemoving(false)
    }
  }

  async function handleUndo() {
    const byPedagogo = new Map()
    for (const u of listNotice.undo) byPedagogo.set(u.pedagogoCedula, [...(byPedagogo.get(u.pedagogoCedula) ?? []), u.leaderCedula])
    setUndoing(true)
    try {
      let assigned = 0
      for (const [pedagogoCedula, leaderCedulas] of byPedagogo) {
        const { data } = await api.post('/affiliate-pedagogy/assignments/bulk', { roundId, pedagogoCedula, leaderCedulas })
        assigned += data.assigned
      }
      setListNotice({ text: `Listo: se volvieron a asignar ${leadersText(assigned)}.` })
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo deshacer', error: true })
    } finally {
      setUndoing(false)
      setReload((n) => n + 1)
    }
  }

  // Asignados, agrupados y filtrados
  const assignedGroups = useMemo(() => {
    const q = listQuery.trim().toLowerCase()
    const keyOf = groupBy === 'pedagogo' ? (a) => a.pedagogoCedula : (a) => a.leader?.coordinatorCedula ?? 'sin-coordinador'
    const labelOf =
      groupBy === 'pedagogo' ? (a) => fullName(a.pedagogo) : (a) => fullName(a.leader?.coordinator?.person) || 'Sin coordinador'
    const map = new Map()
    for (const a of assignments) {
      if (q && !matches(q, fullName(a.leader?.person), a.leaderCedula, fullName(a.pedagogo), fullName(a.leader?.coordinator?.person)))
        continue
      const key = keyOf(a)
      const group = map.get(key) ?? { key, label: labelOf(a), items: [] }
      group.items.push(a)
      map.set(key, group)
    }
    const groups = [...map.values()].sort((x, y) => byName(x.label, y.label))
    const suspended = new Set(pedagogos.filter(isSuspended).map((p) => p.personCedula))
    for (const g of groups) {
      g.suspended = groupBy === 'pedagogo' && suspended.has(g.key)
      g.items.sort((x, y) => byName(fullName(x.leader?.person), fullName(y.leader?.person)))
      g.countText = leadersText(g.items.length)
      g.rows = g.items.map((a) => {
        const name = fullName(a.leader?.person)
        return {
          key: a.id,
          title: <PersonLink cedula={a.leaderCedula}>{name}</PersonLink>,
          subtitle:
            groupBy === 'pedagogo' ? `Coordinador: ${fullName(a.leader?.coordinator?.person) || '—'}` : `Pedagogo: ${fullName(a.pedagogo)}`,
          badge: a.closedBy && (
            // Ya está en una ronda más nueva: aquí quedó cerrada y el pedagogo no lo ve
            <span
              className="inline-block mt-1 rounded-badge bg-amber-50 text-amber-800 px-2 py-0.5 text-[12px] font-medium"
              title="El pedagogo ya no ve a este líder en esta ronda"
            >
              Cerrada · ya está en {a.closedBy.roundName}
            </span>
          ),
          removeLabel: name,
          item: a,
        }
      })
    }
    return groups
  }, [assignments, groupBy, listQuery, pedagogos])
  const pedagogoCount = new Set(assignments.map((a) => a.pedagogoCedula)).size
  const searchingList = listQuery.trim() !== ''
  const markedRows = assignments.filter((a) => marked.has(a.id))
  const markedPedagogos = new Set(markedRows.map((a) => a.pedagogoCedula))

  // Descarga: siempre por Pedagogo (lo que le toca a cada uno), con el contacto del Coordinador
  const rosterGroups = useMemo(() => {
    const map = new Map()
    for (const a of assignments) {
      const key = a.pedagogoCedula
      if (!map.has(key)) map.set(key, { pedagogoCedula: key, pedagogoName: fullName(a.pedagogo), rows: [] })
      map.get(key).rows.push({
        Líder: fullName(a.leader?.person),
        Cédula: a.leaderCedula,
        Teléfono: a.leader?.person?.phone || '—',
        Email: a.leader?.person?.email || '—',
        Dirección: a.leader?.person?.address || '—',
        Coordinador: fullName(a.leader?.coordinator?.person),
        'Tel. Coordinador': a.leader?.coordinator?.person?.phone || '—',
      })
    }
    return [...map.values()].sort((x, y) => byName(x.pedagogoName, y.pedagogoName))
  }, [assignments])

  async function handleDownloadRoster(format) {
    const toInclude = rosterFilter === 'todos' ? rosterGroups : rosterGroups.filter((g) => g.pedagogoCedula === rosterFilter)
    const groups = toInclude.map((g) => ({
      sheetName: g.pedagogoName,
      sectionTitle: `Pedagogo: ${g.pedagogoName} — Ronda: ${roundName}`,
      rows: g.rows,
    }))
    const suffix = rosterFilter === 'todos' ? 'por-pedagogo-afiliados' : `afiliados-${toInclude[0]?.pedagogoName || 'pedagogo'}`
    const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'excel') exportGroupedToExcel(groups, `lideres-${suffix}-${todayStamp()}.xlsx`)
    else {
      const title =
        rosterFilter === 'todos' ? `Líderes por Pedagogo — ${roundName}` : `Líderes de ${toInclude[0]?.pedagogoName} — ${roundName}`
      exportGroupedToPdf(title, groups, `lideres-${suffix}-${todayStamp()}.pdf`)
    }
  }

  if (rounds.length === 0) {
    return (
      <div className="bg-surface rounded-card shadow-card-sm p-5 text-[15px] text-ink-2">
        Primero crea una ronda en la pestaña «Rondas».
      </div>
    )
  }

  const searchingPick = pickQuery.trim() !== ''

  return (
    <div className="space-y-4">
      {confirmDialog}
      {/* La ronda y cómo va */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
          <div className="flex-1">
            <h3 className="text-[17px] font-semibold text-ink">Asignaciones</h3>
            <p className="text-[13px] text-ink-2">Cada líder va con todos sus afiliados, a un solo pedagogo por ronda.</p>
          </div>
          <select
            value={roundId ?? ''}
            onChange={(e) => changeRound(Number(e.target.value))}
            aria-label="Ronda"
            className={`${control} sm:w-56`}
          >
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={assignments.length} label="líderes asignados" />
          <Stat value={pedagogoCount} label={pedagogoCount === 1 ? 'pedagogo' : 'pedagogos'} />
          <Stat value={unassignedTotal} label="sin asignar" />
        </div>
      </section>

      {/* Asignar */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignar líderes</h3>
        <p className="text-[13px] text-ink-2 mb-3">
          Elige el pedagogo y marca los líderes — de uno o de varios coordinadores. La casilla del coordinador marca a todos sus líderes sin
          asignar.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
          <select value={pedagogo} onChange={(e) => setPedagogo(e.target.value)} aria-label="Pedagogo" className={control}>
            <option value="">Elegir pedagogo…</option>
            {pedagogos.map((p) => (
              <option key={p.personCedula} value={p.personCedula}>
                {titleCaseName(fullName(p.person))}
                {isSuspended(p) ? ' (suspendido)' : ''}
              </option>
            ))}
          </select>
          <SearchBox value={pickQuery} onChange={setPickQuery} placeholder="Buscar líder o coordinador" />
        </div>

        {unassignedTotal === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Todos los líderes ya están asignados en {roundName}.</p>
        ) : unassignedGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Nadie sin asignar coincide con la búsqueda.</p>
        ) : (
          <ul className="rounded-card-sm border border-hairline divide-y divide-hairline overflow-hidden max-h-[28rem] overflow-y-auto">
            {unassignedGroups.map((g) => {
              const markedHere = g.leaders.filter((l) => selected.has(l.leaderCedula)).length
              return (
                <PickerGroup
                  key={g.key}
                  name={g.name}
                  countText={`${markedHere > 0 ? `${markedHere} de ` : ''}${leadersText(g.leaders.length)}`}
                  state={groupState(g, selected)}
                  onToggleAll={() => setSelected((s) => toggleGroup(g, s))}
                  open={searchingPick || openCoordinator === g.key}
                  onToggleOpen={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                  rows={g.leaders.map((l) => ({ key: l.leaderCedula, label: l.leaderName, sub: `CC ${l.leaderCedula}` }))}
                  selected={selected}
                  onToggleRow={(cedula) => setSelected((s) => toggleLeader(cedula, s))}
                />
              )
            })}
          </ul>
        )}

        <Notice notice={assignNotice} />

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-4">
          <p className="text-[15px] text-ink sm:flex-1">
            {picked.length === 0
              ? 'Marca los líderes que quieres asignar.'
              : `${leadersText(picked.length)} marcados${pedagogoName ? ` para ${titleCaseName(pedagogoName)}` : ''}`}
          </p>
          {picked.length > 0 && (
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="h-11 px-4 text-[15px] text-accent hover:text-accent-hover"
            >
              Desmarcar
            </button>
          )}
          <button
            type="button"
            onClick={handleAssign}
            disabled={saving || !pedagogo || picked.length === 0}
            className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
          >
            {saving
              ? 'Asignando…'
              : !pedagogo
                ? 'Elige un pedagogo'
                : picked.length === 0
                  ? 'Asignar'
                  : `Asignar ${leadersText(picked.length)}`}
          </button>
        </div>
      </section>

      {/* Asignados */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 mb-1">
          <h3 className="text-[17px] font-semibold text-ink flex-1">Asignados en {roundName}</h3>
          <Segmented
            label="Agrupar"
            value={groupBy}
            onChange={setGroupBy}
            options={[
              ['pedagogo', 'Por pedagogo'],
              ['coordinator', 'Por coordinador'],
            ]}
          />
        </div>
        <p className="text-[13px] text-ink-2 mb-3">Para quitar varios, márcalos. La casilla de un grupo marca todo lo que tiene.</p>

        {assignments.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 mb-3">
            <SearchBox value={listQuery} onChange={setListQuery} placeholder="Buscar en los asignados" />
            <div className="flex items-center gap-2 min-w-0">
              <select
                value={rosterFilter}
                onChange={(e) => setRosterFilter(e.target.value)}
                aria-label="Descargar líderes de"
                className={`${control} flex-1 min-w-0 sm:flex-none sm:w-60`}
              >
                <option value="todos">Todos los pedagogos</option>
                {rosterGroups.map((g) => (
                  <option key={g.pedagogoCedula} value={g.pedagogoCedula}>
                    {titleCaseName(g.pedagogoName)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleDownloadRoster('excel')}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field"
              >
                Excel
              </button>
              <button
                type="button"
                onClick={() => handleDownloadRoster('pdf')}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field"
              >
                PDF
              </button>
            </div>
          </div>
        )}

        <Notice notice={listNotice} onUndo={handleUndo} undoing={undoing} />

        {loading ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Cargando…</p>
        ) : assignments.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Todavía no hay nadie asignado en esta ronda.</p>
        ) : assignedGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Nadie coincide con la búsqueda.</p>
        ) : (
          <div className="space-y-3 mt-3">
            {assignedGroups.map((g) => {
              const byDefault = assignedGroups.length <= 4 || searchingList
              return (
                <AssignedGroup
                  key={`${groupBy}-${g.key}`}
                  group={g}
                  open={openGroups.isOpen(`${groupBy}-${g.key}`, byDefault)}
                  onToggleOpen={() => openGroups.toggle(`${groupBy}-${g.key}`, byDefault)}
                  selected={marked}
                  setSelected={setMarked}
                  onRemove={(row) =>
                    removeAssignments([row.item], `¿Quitar a ${row.removeLabel} de ${fullName(row.item.pedagogo)} en ${roundName}?`)
                  }
                />
              )
            })}
          </div>
        )}

        {markedRows.length > 0 && (
          <SelectionBar
            text={`${leadersText(markedRows.length)} marcados`}
            buttonText="Quitar marcados"
            removing={removing}
            onClear={() => setMarked(new Set())}
            onRemove={() =>
              removeAssignments(
                markedRows,
                `¿Quitar ${leadersText(markedRows.length)} de ${
                  markedPedagogos.size === 1 ? fullName(markedRows[0].pedagogo) : `${markedPedagogos.size} pedagogos`
                } en ${roundName}? Las fotos ya tomadas no se borran.`,
              )
            }
          />
        )}
      </section>
    </div>
  )
}

export default AffiliateAssignmentsTab
