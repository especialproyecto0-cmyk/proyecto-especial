import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { keysState, toggleKeys, toggleLeader } from '../utils/leaderSelection.js'
import {
  affiliatesText,
  assignedGroups,
  assignmentPlan,
  assignmentStats,
  assignResultNotice,
  coordKey,
  filterGroups,
  groupKeys,
  idleCallersText,
  leadersCountText,
  pickerGroups,
  planText,
  removedText,
  removeQuestion,
  undoPlan,
} from '../utils/callAssignments.js'
import PersonLink from './PersonLink.jsx'
import { AssignedGroup, Notice, PickerGroup, SearchBox, Segmented, SelectionBar, Stat, control } from './assignmentsUi.jsx'
import useOpenGroups from '../hooks/useOpenGroups.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { splitQuestion } from '../utils/confirmText.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Llamadas › Asignaciones, igual que en Pedagogía: arriba las cifras; luego
// asignar (un llamador + lo que se marque: la casilla de un coordinador lo da
// COMPLETO —también los líderes que le agreguen después—; abierto, se marcan
// solo algunos de sus líderes, que van sueltos); y abajo los asignados, por
// llamador o por coordinador, para revisar, descargar o quitar. Cada
// coordinador o líder va con UN solo llamador, y un llamador sin nada no ve a
// nadie. canEdit: el Admin asigna y quita; el Supervisor solo mira.

function KindChip({ kind }) {
  return kind === 'coordinator' ? (
    <span className="inline-block align-middle mr-1.5 rounded px-1.5 text-[11px] font-bold leading-5 bg-violet-100 text-violet-800">
      COMPLETO
    </span>
  ) : (
    <span className="inline-block align-middle mr-1.5 rounded px-1.5 text-[11px] font-bold leading-5 bg-sky-100 text-sky-800">LÍDER</span>
  )
}

// Texto corto en el celular, completo desde sm
function Short({ long, short }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{long}</span>
    </>
  )
}

// "Norte" → "Grupo Norte"; si el nombre ya dice "Grupo", tal cual
const groupText = (name) => (!name ? '' : /^grupo\b/i.test(name) ? name : `Grupo ${name}`)

function CallAssignmentsTab({ canEdit }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [assignments, setAssignments] = useState(null)
  const [llamadores, setLlamadores] = useState([])
  const [leaders, setLeaders] = useState(null)
  const [coordinators, setCoordinators] = useState(null)
  const [counts, setCounts] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  // Asignar
  const [callerCedula, setCallerCedula] = useState('')
  const [pickQuery, setPickQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [openCoordinator, setOpenCoordinator] = useState(null)
  const [saving, setSaving] = useState(false)
  const [assignNotice, setAssignNotice] = useState(null)

  // Asignados
  const [groupBy, setGroupBy] = useState('caller') // 'caller' | 'coordinator'
  const [listQuery, setListQuery] = useState('')
  const [rosterFilter, setRosterFilter] = useState('todos')
  const [marked, setMarked] = useState(() => new Set()) // ids de asignación
  const [removing, setRemoving] = useState(false)
  const [listNotice, setListNotice] = useState(null) // { text, error?, undo? }
  const [undoing, setUndoing] = useState(false)
  const openGroups = useOpenGroups()

  // Lo que no cambia al asignar: llamadores, líderes (para la cifra de "sin
  // llamador") y, para el Admin, coordinadores y afiliados por líder
  useEffect(() => {
    let alive = true
    const optional = (path) =>
      api.get(path).then(
        (res) => res.data,
        () => null,
      )
    Promise.all([
      api.get('/calls/llamadores'),
      optional('/leaders'),
      canEdit ? optional('/coordinators') : null,
      canEdit ? optional('/affiliates/counts-by-leader') : null,
    ])
      .then(([l, ls, cs, ns]) => {
        if (!alive) return
        setLlamadores(l.data)
        setLeaders(ls)
        setCoordinators(cs ?? [])
        setCounts(ns ?? [])
      })
      .catch(() => alive && setError('No se pudieron cargar los llamadores.'))
    return () => {
      alive = false
    }
  }, [canEdit])

  useEffect(() => {
    let alive = true
    api
      .get('/calls/assignments')
      .then((res) => alive && setAssignments(res.data))
      .catch(() => alive && setError('No se pudieron cargar las asignaciones.'))
    return () => {
      alive = false
    }
  }, [reload])

  const list = useMemo(() => assignments ?? [], [assignments])
  const callerName = useMemo(() => new Map(llamadores.map((l) => [l.personCedula, l.name])), [llamadores])
  const nameOf = (cedula) => callerName.get(cedula) ?? list.find((a) => a.callerCedula === cedula)?.callerName ?? 'otro llamador'

  const leaderList = useMemo(
    () => (leaders ?? []).map((l) => ({ cedula: l.personCedula, name: fullName(l.person), coordinatorCedula: l.coordinatorCedula })),
    [leaders],
  )
  const groups = useMemo(() => {
    if (!canEdit) return []
    const coordinatorList = (coordinators ?? []).map((c) => ({
      cedula: c.personCedula,
      name: fullName(c.person),
      detail: groupText(c.group?.name),
    }))
    const countMap = new Map((counts ?? []).map((c) => [c.leaderCedula, c.total]))
    return pickerGroups({ coordinators: coordinatorList, leaders: leaderList, counts: countMap, assignments: list })
  }, [canEdit, coordinators, counts, leaderList, list])
  const shownGroups = useMemo(() => filterGroups(groups, pickQuery), [groups, pickQuery])
  const plan = useMemo(() => assignmentPlan(groups, selected), [groups, selected])
  const pickedText = planText(plan)

  const stats = assignmentStats({ assignments: list, llamadores, leaders: leaders ? leaderList : null })
  const withSomething = new Set(list.map((a) => a.callerCedula))
  const idle = llamadores.filter((l) => !withSomething.has(l.personCedula)).map((l) => l.name)

  async function handleAssign() {
    if (!callerCedula || !pickedText) return
    setSaving(true)
    setAssignNotice(null)
    try {
      const { data } = await api.post('/calls/assignments', {
        callerCedula,
        coordinatorCedulas: plan.coordinatorCedulas,
        leaderCedulas: plan.leaderCedulas,
      })
      setAssignNotice(assignResultNotice(data, pickedText, nameOf(callerCedula)))
      setSelected(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      setAssignNotice({ text: err.response?.data?.message || 'No se pudo asignar', error: true })
    } finally {
      setSaving(false)
    }
  }

  // Quitar: una fila o todas las marcadas. Queda "Deshacer", que las vuelve a
  // asignar a su mismo llamador.
  async function removeAssignments(rows) {
    if (rows.length === 0 || !(await confirm({ ...splitQuestion(removeQuestion(rows, nameOf)), confirmLabel: 'Quitar', danger: true }))) return
    setRemoving(true)
    setListNotice(null)
    try {
      await api.post('/calls/assignments/bulk-remove', { ids: rows.map((a) => a.id) })
      setListNotice({ text: removedText(rows, nameOf), undo: rows })
      setMarked(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo quitar', error: true })
    } finally {
      setRemoving(false)
    }
  }

  async function handleUndo() {
    const rows = listNotice.undo
    setUndoing(true)
    try {
      let assigned = 0
      for (const body of undoPlan(rows)) {
        const { data } = await api.post('/calls/assignments', body)
        assigned += data.assigned
      }
      setListNotice(
        assigned === rows.length
          ? { text: 'Listo: quedó como estaba.' }
          : { text: `Se volvieron a asignar ${assigned} de ${rows.length}: lo demás ya lo tiene otro llamador.`, error: true },
      )
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo deshacer', error: true })
    } finally {
      setUndoing(false)
      setReload((n) => n + 1)
    }
  }

  // Asignados, agrupados y filtrados
  const listGroups = useMemo(() => {
    const out = assignedGroups({ assignments: list, llamadores, groupBy, query: listQuery })
    const callerOf = (a) => callerName.get(a.callerCedula) ?? a.callerName
    const size = (a) => [a.leaders != null && leadersCountText(a.leaders), affiliatesText(a.affiliates)].filter(Boolean).join(' · ')
    for (const g of out) {
      g.rows = g.items.map((a) => {
        const whole = a.kind === 'coordinator'
        const byCaller = groupBy === 'caller'
        const title = whole ? (
          byCaller ? (
            <PersonLink cedula={a.coordinatorCedula}>{titleCaseName(a.coordinatorName)}</PersonLink>
          ) : (
            callerOf(a)
          )
        ) : (
          <PersonLink cedula={a.leaderCedula}>{titleCaseName(a.leaderName)}</PersonLink>
        )
        const subtitle = whole
          ? byCaller
            ? size(a)
            : `Todos sus líderes · ${size(a)}`
          : `${byCaller ? `Coordinador: ${titleCaseName(a.coordinatorName)}` : `Llamador: ${callerOf(a)}`} · ${affiliatesText(a.affiliates)}`
        return {
          key: a.id,
          title,
          subtitle: (
            <>
              <KindChip kind={a.kind} />
              {subtitle}
            </>
          ),
          removeLabel: whole ? `${titleCaseName(a.coordinatorName)} completo, de ${callerOf(a)}` : `${titleCaseName(a.leaderName)}, de ${callerOf(a)}`,
          item: a,
        }
      })
    }
    return out
  }, [list, llamadores, groupBy, listQuery, callerName])
  const searchingList = listQuery.trim() !== ''
  const markedRows = list.filter((a) => marked.has(a.id))

  // Descarga: siempre por llamador (lo que le toca a cada uno)
  const rosterGroups = useMemo(
    () => assignedGroups({ assignments: list, llamadores, groupBy: 'caller' }).filter((g) => !g.empty),
    [list, llamadores],
  )

  async function handleDownload(format) {
    const toInclude = rosterFilter === 'todos' ? rosterGroups : rosterGroups.filter((g) => g.key === rosterFilter)
    const sheets = toInclude.map((g) => ({
      sheetName: g.label,
      sectionTitle: `Llamador: ${g.label}`,
      rows: g.items.map((a) => ({
        Tipo: a.kind === 'coordinator' ? 'Coordinador completo' : 'Líder suelto',
        Coordinador: a.coordinatorName,
        Líder: a.leaderName ?? 'Todos',
        Afiliados: a.affiliates,
      })),
    }))
    const suffix = rosterFilter === 'todos' ? 'por-llamador' : toInclude[0]?.label || 'llamador'
    const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
    if (format === 'excel') exportGroupedToExcel(sheets, `llamadas-${suffix}-${todayStamp()}.xlsx`)
    else {
      const title = rosterFilter === 'todos' ? 'Asignaciones de Llamadas' : `Llamadas de ${toInclude[0]?.label}`
      exportGroupedToPdf(title, sheets, `llamadas-${suffix}-${todayStamp()}.pdf`)
    }
  }

  if (error) return <p className="text-[15px] text-bad">{error}</p>
  if (assignments === null) return <p className="text-[15px] text-ink-2 text-center py-8">Cargando…</p>

  const searchingPick = pickQuery.trim() !== ''

  return (
    <div className="space-y-4">
      {confirmDialog}
      {/* Cómo va */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignaciones</h3>
        <p className="text-[13px] text-ink-2 mb-4">
          Cada coordinador o líder va con un solo llamador. El llamador solo ve a los afiliados de lo que le asignes.
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={stats.affiliates} label={<Short long="afiliados asignados" short="afiliados" />} />
          <Stat
            value={stats.callersWith}
            label={<Short long={`de ${stats.callers} llamadores con algo`} short={`de ${stats.callers} llamadores`} />}
          />
          {stats.leadersWithout !== null && (
            <Stat value={stats.leadersWithout} label={<Short long="líderes sin llamador" short="sin llamador" />} />
          )}
        </div>
        {idle.length > 0 && (
          <p className="mt-3 rounded-card-sm border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
            ⚠ {idleCallersText(idle)}
          </p>
        )}
      </section>

      {/* Asignar */}
      {canEdit && (
        <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
          <h3 className="text-[17px] font-semibold text-ink">Asignar</h3>
          <p className="text-[13px] text-ink-2 mb-3">
            Elige el llamador y marca. La casilla del coordinador lo asigna completo (también los líderes que le agreguen después); ábrelo
            para marcar solo algunos de sus líderes.
          </p>
          {llamadores.length === 0 ? (
            <p className="text-[15px] text-ink-2 py-6 text-center">Todavía no hay llamadores: créalos en Credenciales.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                <select
                  value={callerCedula}
                  onChange={(e) => {
                    setCallerCedula(e.target.value)
                    setAssignNotice(null)
                  }}
                  aria-label="Llamador"
                  className={control}
                >
                  <option value="">Elegir llamador…</option>
                  {llamadores.map((l) => (
                    <option key={l.personCedula} value={l.personCedula}>
                      {titleCaseName(l.name)}
                    </option>
                  ))}
                </select>
                <SearchBox value={pickQuery} onChange={setPickQuery} placeholder="Buscar líder o coordinador" />
              </div>

              {coordinators === null ? (
                <p className="text-[15px] text-ink-2 py-6 text-center">Cargando coordinadores…</p>
              ) : groups.length === 0 ? (
                <p className="text-[15px] text-ink-2 py-6 text-center">Todavía no hay coordinadores.</p>
              ) : shownGroups.length === 0 ? (
                <p className="text-[15px] text-ink-2 py-6 text-center">Nadie coincide con la búsqueda.</p>
              ) : (
                <ul className="rounded-card-sm border border-hairline divide-y divide-hairline overflow-hidden max-h-[28rem] overflow-y-auto">
                  {shownGroups.map((g) => {
                    const keys = groupKeys(g)
                    const total = g.allLeaders.length
                    const markedHere = g.free.filter((l) => selected.has(l.key)).length
                    const whole = g.completable && (total === 0 ? selected.has(coordKey(g.key)) : markedHere === total)
                    const takenCount = g.allLeaders.filter((l) => l.takenBy).length
                    const status = g.wholeTakenBy
                      ? `Completo con ${nameOf(g.wholeTakenBy)}`
                      : g.splitWith.length > 0
                        ? `${leadersCountText(takenCount)} con ${g.splitWith.map(nameOf).join(' y ')}`
                        : ''
                    return (
                      <PickerGroup
                        key={g.key}
                        name={g.name}
                        chip={[status, g.detail].filter(Boolean).join(' · ')}
                        countText={
                          whole ? (
                            <>
                              <KindChip kind="coordinator" /> {total === 0 ? 'sin líderes aún' : leadersCountText(total)}
                              {total > 0 && <span className="hidden sm:inline"> · {affiliatesText(g.affiliates)}</span>}
                            </>
                          ) : markedHere > 0 ? (
                            `${markedHere} de ${leadersCountText(total)}`
                          ) : (
                            <>
                              {leadersCountText(total)}
                              {total > 0 && <span className="hidden sm:inline"> · {affiliatesText(g.affiliates)}</span>}
                            </>
                          )
                        }
                        disabled={keys.length === 0}
                        checkLabel={`Marcar a ${g.name}`}
                        state={keysState(keys, selected)}
                        onToggleAll={() => setSelected((s) => toggleKeys(keys, s))}
                        open={searchingPick || openCoordinator === g.key}
                        onToggleOpen={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                        rows={g.shown.map((l) => ({
                          key: l.key,
                          label: l.name,
                          chip: l.takenBy ? `con ${nameOf(l.takenBy)}` : affiliatesText(l.affiliates),
                          disabled: Boolean(l.takenBy),
                        }))}
                        selected={selected}
                        onToggleRow={(cedula) => setSelected((s) => toggleLeader(cedula, s))}
                        emptyText="Todavía no tiene líderes. Si lo asignas completo, el llamador verá los que le agreguen."
                      />
                    )
                  })}
                </ul>
              )}

              <Notice notice={assignNotice} />

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-4">
                <p className="text-[15px] text-ink sm:flex-1">
                  {!pickedText ? (
                    'Marca coordinadores o líderes para asignar.'
                  ) : callerCedula ? (
                    <>
                      Para <b className="font-semibold">{nameOf(callerCedula)}</b>: {pickedText}
                    </>
                  ) : (
                    `Marcado: ${pickedText}`
                  )}
                </p>
                {selected.size > 0 && (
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
                  disabled={saving || !callerCedula || !pickedText}
                  className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
                >
                  {saving ? 'Asignando…' : !callerCedula ? 'Elige un llamador' : 'Asignar'}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {/* Asignados */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 mb-1">
          <h3 className="text-[17px] font-semibold text-ink flex-1">Asignados</h3>
          <Segmented
            label="Agrupar"
            value={groupBy}
            onChange={setGroupBy}
            options={[
              ['caller', 'Por llamador'],
              ['coordinator', 'Por coordinador'],
            ]}
          />
        </div>
        {canEdit && (
          <p className="text-[13px] text-ink-2 mb-3">
            Para quitar varios, márcalos. La casilla de un {groupBy === 'caller' ? 'llamador' : 'coordinador'} marca todo lo que tiene.
          </p>
        )}

        {list.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 mb-3 mt-3">
            <SearchBox value={listQuery} onChange={setListQuery} placeholder="Buscar en los asignados" />
            <div className="flex items-center gap-2 min-w-0">
              <select
                value={rosterFilter}
                onChange={(e) => setRosterFilter(e.target.value)}
                aria-label="Descargar asignaciones de"
                className={`${control} flex-1 min-w-0 sm:flex-none sm:w-60`}
              >
                <option value="todos">Todos los llamadores</option>
                {rosterGroups.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleDownload('excel')}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field"
              >
                Excel
              </button>
              <button
                type="button"
                onClick={() => handleDownload('pdf')}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field"
              >
                PDF
              </button>
            </div>
          </div>
        )}

        <Notice notice={listNotice} onUndo={handleUndo} undoing={undoing} />

        {list.length === 0 && (groupBy === 'coordinator' || llamadores.length === 0) ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">
            {llamadores.length === 0 ? 'Todavía no hay llamadores: créalos en Credenciales.' : 'Todavía no hay nada asignado.'}
          </p>
        ) : listGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Nada coincide con la búsqueda.</p>
        ) : (
          <div className="space-y-3 mt-3">
            {listGroups.map((g) => {
              const byDefault = listGroups.length <= 4 || searchingList
              return (
                <AssignedGroup
                  key={`${groupBy}-${g.key}`}
                  group={g}
                  open={openGroups.isOpen(`${groupBy}-${g.key}`, byDefault)}
                  onToggleOpen={() => openGroups.toggle(`${groupBy}-${g.key}`, byDefault)}
                  selected={marked}
                  setSelected={setMarked}
                  readOnly={!canEdit}
                  onRemove={(row) => removeAssignments([row.item])}
                />
              )
            })}
          </div>
        )}

        {canEdit && markedRows.length > 0 && (
          <SelectionBar
            text={`${markedRows.length} ${markedRows.length === 1 ? 'asignación marcada' : 'asignaciones marcadas'} · ${affiliatesText(
              markedRows.reduce((s, a) => s + (a.affiliates ?? 0), 0),
            )}`}
            buttonText="Quitar marcadas"
            removing={removing}
            onClear={() => setMarked(new Set())}
            onRemove={() => removeAssignments(markedRows)}
          />
        )}
      </section>
    </div>
  )
}

export default CallAssignmentsTab
