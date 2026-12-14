import { useState, useEffect, useMemo } from 'react'
import { isSuspended } from '../utils/accountStatus.js'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { keysState, toggleKeys, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { byName, matches } from '../utils/assignmentsList.js'
import { assignmentPlan, recordsText } from '../utils/leaderAssignments.js'
import useOpenGroups from '../hooks/useOpenGroups.js'
import PersonLink from './PersonLink.jsx'
import { AssignedGroup, Notice, PickerGroup, SearchBox, Segmented, SelectionBar, Stat, control } from './assignmentsUi.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { splitQuestion } from '../utils/confirmText.js'
import { titleCaseName } from '../utils/homeSummary.js'

const coordinatorsText = (n) => `${n.toLocaleString('es-CO')} ${n === 1 ? 'coordinador completo' : 'coordinadores completos'}`

// Pedagogía de Líderes › Asignaciones, igual a la de Afiliados: arriba cómo
// va, luego asignar y abajo los asignados (por Pedagogo o por Coordinador)
// para revisar, descargar o quitar — uno a uno, o marcando.
// Aquí no hay rondas y un líder puede tenerlo más de un Pedagogo. Si se
// marcan TODOS los líderes de un Coordinador, se le da completo: el Pedagogo
// verá también los líderes que le entren después.
function LeaderAssignmentsTab({ pedagogos, coordinators, assignments, leaderAssignments, onChanged }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [leaders, setLeaders] = useState(null)

  // Asignar
  const [pedagogo, setPedagogo] = useState('')
  const [pickQuery, setPickQuery] = useState('')
  const [onlyFree, setOnlyFree] = useState(true)
  const [selected, setSelected] = useState(() => new Set()) // cédulas de líderes
  const [selectedEmpty, setSelectedEmpty] = useState(() => new Set()) // coordinadores que aún no tienen líderes
  const [openCoordinator, setOpenCoordinator] = useState(null)
  const [saving, setSaving] = useState(false)
  const [assignNotice, setAssignNotice] = useState(null)

  // Asignados
  const [groupBy, setGroupBy] = useState('pedagogo') // 'pedagogo' | 'coordinator'
  const [listQuery, setListQuery] = useState('')
  const [rosterFilter, setRosterFilter] = useState('todos')
  const [downloading, setDownloading] = useState(false)
  const [marked, setMarked] = useState(() => new Set()) // 'c:<id>' (coordinador completo) | 'l:<id>' (líder suelto)
  const [removing, setRemoving] = useState(false)
  const [listNotice, setListNotice] = useState(null)
  const [undoing, setUndoing] = useState(false)
  const openGroups = useOpenGroups()

  useEffect(() => {
    api
      .get('/leaders')
      .then((res) => setLeaders(res.data))
      .catch(() => setLeaders([]))
  }, [])

  const leaderIndex = useMemo(() => new Map((leaders ?? []).map((l) => [l.personCedula, l])), [leaders])
  const leadersByCoordinator = useMemo(() => {
    const map = new Map()
    for (const l of leaders ?? []) map.set(l.coordinatorCedula, [...(map.get(l.coordinatorCedula) ?? []), l])
    return map
  }, [leaders])

  // Quién ve a cada líder (por su Coordinador completo o suelto)
  const pedagogosOf = useMemo(() => {
    const map = new Map()
    const add = (leaderCedula, a) => {
      const names = map.get(leaderCedula) ?? new Map()
      names.set(a.pedagogoCedula, fullName(a.pedagogo))
      map.set(leaderCedula, names)
    }
    for (const a of assignments) for (const l of leadersByCoordinator.get(a.coordinatorCedula) ?? []) add(l.personCedula, a)
    for (const a of leaderAssignments) add(a.leaderCedula, a)
    return map
  }, [assignments, leaderAssignments, leadersByCoordinator])

  // Lo que ya tiene el Pedagogo elegido
  const mine = useMemo(
    () => ({
      coordinators: new Set(assignments.filter((a) => a.pedagogoCedula === pedagogo).map((a) => a.coordinatorCedula)),
      loose: new Set(leaderAssignments.filter((a) => a.pedagogoCedula === pedagogo).map((a) => a.leaderCedula)),
    }),
    [assignments, leaderAssignments, pedagogo],
  )
  const sees = (l) => mine.coordinators.has(l.coordinatorCedula) || mine.loose.has(l.personCedula)

  const completeNames = useMemo(() => {
    const map = new Map()
    for (const a of assignments) map.set(a.coordinatorCedula, [...(map.get(a.coordinatorCedula) ?? []), fullName(a.pedagogo)])
    return map
  }, [assignments])

  const pickGroups = useMemo(() => {
    if (!leaders) return []
    const q = pickQuery.trim().toLowerCase()
    const groups = []
    for (const c of coordinators) {
      const name = fullName(c.person)
      const all = leadersByCoordinator.get(c.personCedula) ?? []
      const complete = completeNames.get(c.personCedula) ?? []
      const coordinatorMatches = !q || matches(q, name, c.personCedula)
      let shown = onlyFree ? all.filter((l) => !pedagogosOf.has(l.personCedula)) : all
      if (!coordinatorMatches) shown = shown.filter((l) => matches(q, fullName(l.person), l.personCedula))
      if (all.length === 0 ? !coordinatorMatches || (onlyFree && complete.length > 0) : shown.length === 0) continue
      shown = [...shown].sort((a, b) => byName(fullName(a.person), fullName(b.person)))
      groups.push({ key: c.personCedula, name, all, shown, complete })
    }
    return groups.sort((a, b) => byName(a.name, b.name))
  }, [leaders, coordinators, leadersByCoordinator, completeNames, pedagogosOf, pickQuery, onlyFree])

  const plan = useMemo(
    () => assignmentPlan({ selected, selectedEmpty, leaderIndex, leadersByCoordinator, mine }),
    [selected, selectedEmpty, leaderIndex, leadersByCoordinator, mine],
  )
  const pickedLeaders = [...selected].filter((cedula) => {
    const l = leaderIndex.get(cedula)
    return l && !sees(l)
  }).length
  const pedagogoName = fullName(pedagogos.find((p) => p.personCedula === pedagogo)?.person)
  const nothingPicked = plan.coordinators.length + plan.leaders.length === 0
  const completeLabels = plan.coordinators.map((cedula) => fullName(coordinators.find((c) => c.personCedula === cedula)?.person))

  function clearPick() {
    setSelected(new Set())
    setSelectedEmpty(new Set())
  }

  async function handleAssign() {
    if (!pedagogo || nothingPicked) return
    setSaving(true)
    setAssignNotice(null)
    try {
      const { data } = await api.post('/pedagogy/assignments/bulk', {
        pedagogoCedula: pedagogo,
        coordinatorCedulas: plan.coordinators,
        leaderCedulas: plan.leaders,
      })
      const parts = [
        data.coordinators > 0 && coordinatorsText(data.coordinators),
        data.leaders > 0 && `${leadersText(data.leaders)} sueltos`,
      ]
      const done = parts.filter(Boolean).join(' y ') || 'nada nuevo'
      setAssignNotice({ text: `Listo para ${titleCaseName(pedagogoName)}: ${done}.${data.skipped > 0 ? ` ${data.skipped} ya los tenía.` : ''}` })
      clearPick()
      await onChanged()
    } catch (err) {
      setAssignNotice({ text: err.response?.data?.message || 'No se pudo asignar', error: true })
    } finally {
      setSaving(false)
    }
  }

  // Todo lo asignado como filas: Coordinadores completos y líderes sueltos
  const records = useMemo(
    () => [
      ...assignments.map((a) => ({
        key: `c:${a.id}`,
        kind: 'c',
        id: a.id,
        pedagogoCedula: a.pedagogoCedula,
        pedagogoName: fullName(a.pedagogo),
        coordinatorCedula: a.coordinatorCedula,
        coordinatorName: fullName(a.coordinator?.person),
        leaderCount: (leadersByCoordinator.get(a.coordinatorCedula) ?? []).length,
      })),
      ...leaderAssignments.map((a) => ({
        key: `l:${a.id}`,
        kind: 'l',
        id: a.id,
        pedagogoCedula: a.pedagogoCedula,
        pedagogoName: fullName(a.pedagogo),
        leaderCedula: a.leaderCedula,
        leaderName: fullName(a.leader?.person),
        coordinatorCedula: a.leader?.coordinatorCedula ?? 'sin-coordinador',
        coordinatorName: fullName(a.leader?.coordinator?.person),
      })),
    ],
    [assignments, leaderAssignments, leadersByCoordinator],
  )

  const assignedGroups = useMemo(() => {
    const q = listQuery.trim().toLowerCase()
    const byPedagogo = groupBy === 'pedagogo'
    const map = new Map()
    for (const r of records) {
      if (q && !matches(q, r.pedagogoName, r.coordinatorName, r.leaderName, r.leaderCedula)) continue
      const key = byPedagogo ? r.pedagogoCedula : r.coordinatorCedula
      const group = map.get(key) ?? { key, label: (byPedagogo ? r.pedagogoName : r.coordinatorName) || '—', items: [] }
      group.items.push(r)
      map.set(key, group)
    }
    const groups = [...map.values()].sort((a, b) => byName(a.label, b.label))
    const suspended = new Set(pedagogos.filter(isSuspended).map((p) => p.personCedula))
    for (const g of groups) {
      g.suspended = byPedagogo && suspended.has(g.key)
      const sortName = (r) => (r.kind === 'c' ? (byPedagogo ? r.coordinatorName : r.pedagogoName) : r.leaderName)
      g.items.sort((a, b) => a.kind.localeCompare(b.kind) || byName(sortName(a), sortName(b)))
      const completes = g.items.filter((r) => r.kind === 'c').length
      const loose = g.items.length - completes
      if (byPedagogo) {
        // Cuántos líderes ve en total (sin contar dos veces uno suelto de un coordinador completo)
        const seen = new Set()
        for (const r of g.items) {
          if (r.kind === 'c') for (const l of leadersByCoordinator.get(r.coordinatorCedula) ?? []) seen.add(l.personCedula)
          else seen.add(r.leaderCedula)
        }
        g.countText = `${leadersText(seen.size)}${completes > 0 ? ` · ${coordinatorsText(completes)}` : ''}`
      } else {
        g.countText = [
          completes > 0 && `${completes} ${completes === 1 ? 'pedagogo lo ve' : 'pedagogos lo ven'} completo`,
          loose > 0 && `${leadersText(loose)} sueltos`,
        ]
          .filter(Boolean)
          .join(' · ')
      }
      g.rows = g.items.map((r) =>
        r.kind === 'c'
          ? {
              key: r.key,
              item: r,
              title: byPedagogo ? (
                <>
                  Coordinador completo: <PersonLink cedula={r.coordinatorCedula}>{titleCaseName(r.coordinatorName)}</PersonLink>
                </>
              ) : (
                <>
                  <PersonLink cedula={r.pedagogoCedula}>{titleCaseName(r.pedagogoName)}</PersonLink> · coordinador completo
                </>
              ),
              subtitle: `${leadersText(r.leaderCount)}, y los que le entren después`,
              removeLabel: byPedagogo ? `al coordinador ${titleCaseName(r.coordinatorName)}` : `a ${titleCaseName(r.pedagogoName)} de este coordinador`,
            }
          : {
              key: r.key,
              item: r,
              title: <PersonLink cedula={r.leaderCedula}>{titleCaseName(r.leaderName)}</PersonLink>,
              subtitle: byPedagogo ? `Coordinador: ${titleCaseName(r.coordinatorName)}` : `Pedagogo: ${titleCaseName(r.pedagogoName)}`,
              removeLabel: `a ${titleCaseName(r.leaderName)}`,
            },
      )
    }
    return groups
  }, [records, groupBy, listQuery, leadersByCoordinator, pedagogos])

  const markedRecords = records.filter((r) => marked.has(r.key))
  const markedPedagogos = [...new Set(markedRecords.map((r) => r.pedagogoName))]

  // Quitar: una fila (con confirmación) o todas las marcadas. Queda
  // "Deshacer", que vuelve a asignar lo mismo a cada Pedagogo.
  async function removeRecords(list, question) {
    if (list.length === 0 || !(await confirm({ ...splitQuestion(question), confirmLabel: 'Quitar', danger: true }))) return
    setRemoving(true)
    setListNotice(null)
    try {
      await api.post('/pedagogy/assignments/bulk-remove', {
        coordinatorAssignmentIds: list.filter((r) => r.kind === 'c').map((r) => r.id),
        leaderAssignmentIds: list.filter((r) => r.kind === 'l').map((r) => r.id),
      })
      setListNotice({ text: `Se quitaron ${recordsText(list)}. Las visitas ya hechas siguen ahí.`, undo: list })
      setMarked(new Set())
      await onChanged()
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo quitar', error: true })
    } finally {
      setRemoving(false)
    }
  }

  async function handleUndo() {
    const byPedagogo = new Map()
    for (const r of listNotice.undo) {
      const entry = byPedagogo.get(r.pedagogoCedula) ?? { coordinatorCedulas: [], leaderCedulas: [] }
      if (r.kind === 'c') entry.coordinatorCedulas.push(r.coordinatorCedula)
      else entry.leaderCedulas.push(r.leaderCedula)
      byPedagogo.set(r.pedagogoCedula, entry)
    }
    setUndoing(true)
    try {
      for (const [pedagogoCedula, entry] of byPedagogo) await api.post('/pedagogy/assignments/bulk', { pedagogoCedula, ...entry })
      setListNotice({ text: `Listo: se volvió a asignar ${recordsText(listNotice.undo)}.` })
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo deshacer', error: true })
    } finally {
      setUndoing(false)
      await onChanged()
    }
  }

  // Descarga: una hoja/página por Pedagogo con los líderes que ve y el
  // contacto de su Coordinador.
  const rosterPedagogos = useMemo(() => {
    const withAny = new Set(records.map((r) => r.pedagogoCedula))
    return pedagogos.filter((p) => withAny.has(p.personCedula)).sort((a, b) => byName(fullName(a.person), fullName(b.person)))
  }, [records, pedagogos])

  async function handleDownloadRoster(format) {
    setDownloading(true)
    try {
      const { data: roster } = await api.get('/pedagogy/assignments/roster')
      const toInclude = rosterFilter === 'todos' ? rosterPedagogos : rosterPedagogos.filter((p) => p.personCedula === rosterFilter)
      const groups = toInclude.map((p) => ({
        sheetName: fullName(p.person),
        sectionTitle: `Pedagogo: ${fullName(p.person)} (${p.username})`,
        rows: roster
          .filter((r) => r.pedagogoCedula === p.personCedula)
          .map((r) => ({
            Líder: r.leaderName,
            Cédula: r.leaderCedula,
            Teléfono: r.leaderPhone || '—',
            Email: r.leaderEmail || '—',
            Dirección: r.leaderAddress || '—',
            Coordinador: r.coordinatorName,
            'Tel. Coordinador': r.coordinatorPhone || '—',
          })),
      }))
      const suffix = rosterFilter === 'todos' ? 'por-pedagogo' : toInclude[0]?.username || 'pedagogo'
      const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
      if (format === 'excel') exportGroupedToExcel(groups, `lideres-${suffix}-${todayStamp()}.xlsx`)
      else {
        const title = rosterFilter === 'todos' ? 'Líderes por Pedagogo' : `Líderes de ${fullName(toInclude[0]?.person)}`
        exportGroupedToPdf(title, groups, `lideres-${suffix}-${todayStamp()}.pdf`)
      }
    } catch {
      setListNotice({ text: 'No se pudo generar el archivo', error: true })
    } finally {
      setDownloading(false)
    }
  }

  const covered = (leaders ?? []).filter((l) => pedagogosOf.has(l.personCedula)).length
  const pedagogoCount = new Set(records.map((r) => r.pedagogoCedula)).size
  const searchingPick = pickQuery.trim() !== ''
  const searchingList = listQuery.trim() !== ''

  if (pedagogos.length === 0) {
    return (
      <div className="bg-surface rounded-card shadow-card-sm p-5 text-[15px] text-ink-2">
        Todavía no has creado ningún Pedagogo — hazlo en Credenciales.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      {/* Cómo va */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignaciones</h3>
        <p className="text-[13px] text-ink-2 mb-4">Cada Pedagogo solo ve y evalúa a los líderes que le asignes aquí.</p>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={covered} label="líderes con pedagogo" />
          <Stat value={pedagogoCount} label={pedagogoCount === 1 ? 'pedagogo' : 'pedagogos'} />
          <Stat value={(leaders?.length ?? 0) - covered} label="sin pedagogo" />
        </div>
      </section>

      {/* Asignar */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignar líderes</h3>
        <p className="text-[13px] text-ink-2 mb-3">
          Elige el pedagogo y marca los líderes, de uno o de varios coordinadores. La casilla del coordinador marca a todos sus líderes; si
          quedan todos marcados, se le asigna el coordinador completo y verá también los líderes que le entren después.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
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
        <label className="flex items-center gap-2 min-h-11 mb-1 text-[13px] text-ink cursor-pointer w-fit">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} className="w-4 h-4 accent-purple-600" />
          Solo los que no tienen pedagogo
        </label>

        {leaders === null ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Cargando líderes…</p>
        ) : pickGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">
            {searchingPick ? 'Nadie coincide con la búsqueda.' : 'Todos los líderes ya tienen pedagogo.'}
          </p>
        ) : (
          <ul className="rounded-card-sm border border-hairline divide-y divide-hairline overflow-hidden max-h-[28rem] overflow-y-auto">
            {pickGroups.map((g) => {
              const empty = g.all.length === 0
              const selectable = g.shown.filter((l) => !sees(l)).map((l) => l.personCedula)
              const markedHere = g.shown.filter((l) => selected.has(l.personCedula) && !sees(l)).length
              const hasIt = mine.coordinators.has(g.key)
              return (
                <PickerGroup
                  key={g.key}
                  name={g.name}
                  chip={
                    hasIt ? `${titleCaseName(pedagogoName)} ya lo tiene completo` : g.complete.length > 0 ? `Completo para ${g.complete.join(', ')}` : null
                  }
                  countText={
                    empty
                      ? 'sin líderes aún'
                      : `${markedHere > 0 ? `${markedHere} de ` : ''}${leadersText(g.shown.length)}${g.shown.length < g.all.length ? ` (de ${g.all.length})` : ''}`
                  }
                  state={empty ? (selectedEmpty.has(g.key) ? 'all' : 'none') : keysState(selectable, selected)}
                  onToggleAll={() =>
                    empty ? !hasIt && setSelectedEmpty((s) => toggleKeys([g.key], s)) : setSelected((s) => toggleKeys(selectable, s))
                  }
                  open={!empty && (searchingPick || openCoordinator === g.key)}
                  onToggleOpen={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                  rows={g.shown.map((l) => {
                    const others = [...(pedagogosOf.get(l.personCedula)?.values() ?? [])]
                    return {
                      key: l.personCedula,
                      label: fullName(l.person),
                      sub: `CC ${l.personCedula}`,
                      disabled: sees(l),
                      chip: sees(l) ? `${titleCaseName(pedagogoName)} ya lo ve` : others.length > 0 ? `Lo ve ${others.join(', ')}` : null,
                    }
                  })}
                  selected={selected}
                  onToggleRow={(cedula) => setSelected((s) => toggleLeader(cedula, s))}
                />
              )
            })}
          </ul>
        )}

        <Notice notice={assignNotice} />

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-4">
          <div className="text-[15px] text-ink sm:flex-1">
            {nothingPicked ? (
              'Marca los líderes que quieres asignar.'
            ) : (
              <>
                <p>
                  {pickedLeaders > 0 ? `${leadersText(pickedLeaders)} marcados` : coordinatorsText(plan.coordinators.length)}
                  {pedagogoName ? ` para ${titleCaseName(pedagogoName)}` : ''}
                </p>
                {completeLabels.length > 0 && (
                  <p className="text-[13px] text-ink-2">
                    Completo: {completeLabels.join(', ')} (también los líderes que le entren después).
                  </p>
                )}
              </>
            )}
          </div>
          {!nothingPicked && (
            <button type="button" onClick={clearPick} className="h-11 px-4 text-[15px] text-accent hover:text-accent-hover">
              Desmarcar
            </button>
          )}
          <button
            type="button"
            onClick={handleAssign}
            disabled={saving || !pedagogo || nothingPicked}
            className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
          >
            {saving ? 'Asignando…' : !pedagogo ? 'Elige un pedagogo' : 'Asignar'}
          </button>
        </div>
      </section>

      {/* Asignados */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 mb-1">
          <h3 className="text-[17px] font-semibold text-ink flex-1">Asignados</h3>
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

        {records.length > 0 && (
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
                {rosterPedagogos.map((p) => (
                  <option key={p.personCedula} value={p.personCedula}>
                    {titleCaseName(fullName(p.person))}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleDownloadRoster('excel')}
                disabled={downloading}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field disabled:opacity-40"
              >
                Excel
              </button>
              <button
                type="button"
                onClick={() => handleDownloadRoster('pdf')}
                disabled={downloading}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field disabled:opacity-40"
              >
                PDF
              </button>
            </div>
          </div>
        )}

        <Notice notice={listNotice} onUndo={handleUndo} undoing={undoing} />

        {records.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Todavía no hay nada asignado.</p>
        ) : assignedGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Nada coincide con la búsqueda.</p>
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
                  onRemove={({ item }) =>
                    removeRecords(
                      [item],
                      item.kind === 'c'
                        ? `¿Quitarle a ${titleCaseName(item.pedagogoName)} el coordinador completo ${titleCaseName(item.coordinatorName)}?`
                        : `¿Quitarle a ${titleCaseName(item.pedagogoName)} el líder ${titleCaseName(item.leaderName)}?`,
                    )
                  }
                />
              )
            })}
          </div>
        )}

        {markedRecords.length > 0 && (
          <SelectionBar
            text={`${recordsText(markedRecords)} marcados`}
            buttonText="Quitar marcados"
            removing={removing}
            onClear={() => setMarked(new Set())}
            onRemove={() =>
              removeRecords(
                markedRecords,
                `¿Quitar ${recordsText(markedRecords)} de ${
                  markedPedagogos.length === 1 ? markedPedagogos[0] : `${markedPedagogos.length} pedagogos`
                }? Las visitas ya hechas no se borran.`,
              )
            }
          />
        )}
      </section>
    </div>
  )
}

export default LeaderAssignmentsTab
