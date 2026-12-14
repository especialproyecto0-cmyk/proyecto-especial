import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import useOpenGroups from '../hooks/useOpenGroups.js'
import { byName } from '../utils/assignmentsList.js'
import { splitQuestion } from '../utils/confirmText.js'
import { keysState, toggleKeys, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { assignmentPlan, recordsText } from '../utils/leaderAssignments.js'
import {
  assignKind,
  assignmentRecords,
  completeByCoordinator,
  coordinatorsText,
  holdersByLeader,
  holdings,
  looseText,
  movedText,
  removedText,
} from '../utils/digitizerAssignments.js'
import { AssignedGroup, Notice, PickerGroup, SearchBox, Segmented, SelectionBar, Stat, control } from './assignmentsUi.jsx'
import { searchMatcher } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

const fmt = (n) => Number(n ?? 0).toLocaleString('es-CO')
const NONE = []
const kindLabel = (d) => (assignKind(d.scope) === 'leaders' ? ' (digita líderes)' : '')

// Cargas › Digitadores › Asignaciones, igual a la de Pedagogía: arriba cómo
// va, luego asignar (por coordinador: la casilla del coordinador marca a todos
// sus líderes y, si quedan todos, se le da completo) y abajo los asignados,
// por digitador o por coordinador, para quitar o pasar a otro — uno a uno o
// marcando —, con «Deshacer». Dos digitadores pueden tener lo mismo.
// Al que solo digita líderes se le asignan coordinadores completos.
// digitizers: los de GET /digitizers (con sus assignments); initialDigitizer:
// el que viene elegido desde su tarjeta («Ver y asignar»).
function DigitizerAssignmentsTab({ digitizers, initialDigitizer = '', onChanged }) {
  const [confirm, confirmDialog] = useConfirm()
  const [options, setOptions] = useState(null) // { coordinators, leaders }
  const [loadError, setLoadError] = useState('')

  // Asignar
  const [digitizer, setDigitizer] = useState(initialDigitizer)
  const [pickQuery, setPickQuery] = useState('')
  const [onlyFree, setOnlyFree] = useState(true)
  const [selected, setSelected] = useState(() => new Set()) // cédulas de líderes
  const [selectedWhole, setSelectedWhole] = useState(() => new Set()) // coordinadores completos (sin líderes aún, o para quien digita líderes)
  const [openCoordinator, setOpenCoordinator] = useState(null)
  const [saving, setSaving] = useState(false)
  const [assignNotice, setAssignNotice] = useState(null)

  // Asignados
  const [groupBy, setGroupBy] = useState('digitizer') // 'digitizer' | 'coordinator'
  const [listQuery, setListQuery] = useState('')
  const [marked, setMarked] = useState(() => new Set()) // keys de assignmentRecords
  const [removing, setRemoving] = useState(false)
  const [moving, setMoving] = useState(false) // abierto «Pasar a…»
  const [moveTo, setMoveTo] = useState('')
  const [listNotice, setListNotice] = useState(null) // { text, error?, undo? } — undo: lo que devolvió el servidor
  const [undoing, setUndoing] = useState(false)
  const [rosterFilter, setRosterFilter] = useState('todos')
  const [downloading, setDownloading] = useState(false)
  const openGroups = useOpenGroups()

  useEffect(() => {
    api
      .get('/digitizers/assignable')
      .then((res) => setOptions(res.data))
      .catch(() => setLoadError('No se pudieron cargar los coordinadores y líderes. Revisa tu conexión e inténtalo de nuevo.'))
  }, [])

  // A quién se le asigna (el que solo digita coordinadores no necesita)
  const assignables = useMemo(() => digitizers.filter((d) => assignKind(d.scope)), [digitizers])
  const current = assignables.find((d) => d.personCedula === digitizer) ?? null
  const kind = current ? assignKind(current.scope) : 'affiliates'
  const wholeOnly = kind === 'leaders'

  const coordinators = options?.coordinators ?? NONE
  const leaders = options?.leaders ?? NONE
  // Con personCedula, para el plan de Pedagogía (assignmentPlan)
  const leaderIndex = useMemo(() => new Map(leaders.map((l) => [l.cedula, { ...l, personCedula: l.cedula }])), [leaders])
  const leadersByCoordinator = useMemo(() => {
    const map = new Map()
    for (const l of leaderIndex.values()) {
      const list = map.get(l.coordinatorCedula)
      if (list) list.push(l)
      else map.set(l.coordinatorCedula, [l])
    }
    return map
  }, [leaderIndex])

  // Quién ve a cada líder y quién tiene cada coordinador completo (de su mismo tipo)
  const holders = useMemo(() => holdersByLeader(digitizers, leaders, kind), [digitizers, leaders, kind])
  const completeNames = useMemo(() => completeByCoordinator(digitizers, kind), [digitizers, kind])
  const mine = useMemo(() => holdings(current), [current])
  const sees = (l) => mine.coordinators.has(l.coordinatorCedula) || mine.loose.has(l.personCedula)
  const currentName = current?.name ?? ''

  const searchingPick = pickQuery.trim() !== ''
  const pickGroups = useMemo(() => {
    if (!options) return []
    const match = searchMatcher(pickQuery)
    const leaderMatches = (l) => !match || match(l.name, l.personCedula)
    const groups = []
    for (const c of coordinators) {
      const all = leadersByCoordinator.get(c.cedula) ?? []
      const complete = completeNames.get(c.cedula) ?? []
      const coordinatorMatches = !match || match(c.name, c.cedula)
      const whole = wholeOnly || all.length === 0
      if (whole) {
        if (!coordinatorMatches && !all.some(leaderMatches)) continue
        if (onlyFree && complete.length > 0) continue
        groups.push({ key: c.cedula, name: c.name || c.cedula, all, shown: [], complete, whole })
        continue
      }
      let shown = onlyFree ? all.filter((l) => !holders.has(l.personCedula)) : all
      if (!coordinatorMatches) shown = shown.filter(leaderMatches)
      if (shown.length === 0) continue
      groups.push({ key: c.cedula, name: c.name || c.cedula, all, shown: [...shown].sort((a, b) => byName(a.name, b.name)), complete, whole })
    }
    return groups
  }, [options, coordinators, leadersByCoordinator, completeNames, holders, pickQuery, onlyFree, wholeOnly])

  const plan = useMemo(
    () =>
      wholeOnly
        ? { coordinators: [...selectedWhole].filter((c) => !mine.coordinators.has(c)), leaders: [] }
        : assignmentPlan({ selected, selectedEmpty: selectedWhole, leaderIndex, leadersByCoordinator, mine }),
    [wholeOnly, selected, selectedWhole, leaderIndex, leadersByCoordinator, mine],
  )
  const pickedLeaders = wholeOnly
    ? 0
    : [...selected].filter((cedula) => {
        const l = leaderIndex.get(cedula)
        return l && !sees(l)
      }).length
  const nothingPicked = plan.coordinators.length + plan.leaders.length === 0
  const nameOfCoordinator = (cedula) => coordinators.find((c) => c.cedula === cedula)?.name || cedula
  const completeLabels = plan.coordinators.map(nameOfCoordinator)

  function clearPick() {
    setSelected(new Set())
    setSelectedWhole(new Set())
  }

  function chooseDigitizer(cedula) {
    const next = assignables.find((d) => d.personCedula === cedula)
    // Cambia de tipo (afiliados ↔ líderes): lo marcado no sirve para el otro
    if (assignKind(next?.scope ?? { affiliates: true }) !== kind) clearPick()
    setDigitizer(cedula)
    setAssignNotice(null)
  }

  async function handleAssign() {
    if (!current || nothingPicked) return
    setSaving(true)
    setAssignNotice(null)
    try {
      const { data } = await api.post(`/digitizers/${current.personCedula}/assignments`, {
        coordinatorCedulas: plan.coordinators,
        leaderCedulas: plan.leaders,
      })
      const parts = [plan.coordinators.length > 0 && coordinatorsText(plan.coordinators.length), plan.leaders.length > 0 && looseText(plan.leaders.length)]
      const done = data.assigned > 0 ? parts.filter(Boolean).join(' y ') : 'nada nuevo'
      const skipped = data.skipped?.length ? ` No se asignó: ${data.skipped.map((s) => `${titleCaseName(s.name)} (${s.reason})`).join(', ')}.` : ''
      setAssignNotice({ text: `Listo para ${titleCaseName(current.name)}: ${done}.${skipped}` })
      clearPick()
      await onChanged()
    } catch (err) {
      setAssignNotice({ text: err.response?.data?.message || 'No se pudo asignar. Revisa tu conexión e inténtalo de nuevo.', error: true })
    } finally {
      setSaving(false)
    }
  }

  // ---- Asignados ----
  const records = useMemo(() => assignmentRecords(assignables), [assignables])
  const byDigitizer = groupBy === 'digitizer'
  const searchingList = listQuery.trim() !== ''

  const assignedGroups = useMemo(() => {
    const matchText = searchMatcher(listQuery)
    const match = (r) => !matchText || [r.digitizerName, r.coordinatorName, r.leaderName].some((t) => matchText(t))
    const sortName = (r) => (r.kind === 'c' ? (byDigitizer ? r.coordinatorName : r.digitizerName) : r.leaderName)
    const sortItems = (items) => [...items].sort((a, b) => a.kind.localeCompare(b.kind) || byName(sortName(a), sortName(b)))
    const groups = []
    if (byDigitizer) {
      for (const d of assignables) {
        const items = sortItems(records.filter((r) => r.digitizerCedula === d.personCedula && match(r)))
        if (searchingList && items.length === 0) continue
        groups.push({ key: d.personCedula, label: d.name, items, digitizer: d })
      }
    } else {
      const map = new Map()
      for (const r of records) {
        if (!match(r)) continue
        const group = map.get(r.coordinatorCedula) ?? { key: r.coordinatorCedula || 'sin-coordinador', label: r.coordinatorName, items: [] }
        group.items.push(r)
        map.set(r.coordinatorCedula, group)
      }
      for (const g of [...map.values()].sort((a, b) => byName(a.label, b.label))) groups.push({ ...g, items: sortItems(g.items) })
    }
    for (const g of groups) {
      const completes = g.items.filter((r) => r.kind === 'c').length
      const loose = g.items.length - completes
      if (byDigitizer) {
        const d = g.digitizer
        const typed = g.items.reduce((t, r) => t + r.typed, 0)
        g.suspended = d.suspended
        if (g.items.length === 0) g.countText = 'Sin líderes todavía: si entra, no ve nada para digitar'
        else if (assignKind(d.scope) === 'leaders') g.countText = `${coordinatorsText(completes)} · digita sus líderes · lleva ${fmt(typed)}`
        else
          g.countText = [leadersText(d.leaders ?? 0), completes > 0 && coordinatorsText(completes), loose > 0 && `${fmt(loose)} sueltos`, `lleva ${fmt(typed)} digitados`]
            .filter(Boolean)
            .join(' · ')
      } else {
        g.countText = [
          completes > 0 && `${completes} ${completes === 1 ? 'digitador lo tiene completo' : 'digitadores lo tienen completo'}`,
          loose > 0 && looseText(loose),
        ]
          .filter(Boolean)
          .join(' · ')
      }
      g.rows = g.items.map((r) =>
        r.kind === 'c'
          ? {
              key: r.key,
              item: r,
              title: byDigitizer ? `Coordinador completo: ${titleCaseName(r.coordinatorName)}` : `${titleCaseName(r.digitizerName)} · coordinador completo`,
              subtitle: `${leadersText(r.leaderCount)}, y los que le entren después${byDigitizer ? ` · lleva ${fmt(r.typed)}` : ''}`,
              removeLabel: byDigitizer ? `al coordinador ${titleCaseName(r.coordinatorName)}` : `a ${titleCaseName(r.digitizerName)} de este coordinador`,
            }
          : {
              key: r.key,
              item: r,
              title: r.leaderName,
              subtitle: byDigitizer ? `Coordinador: ${titleCaseName(r.coordinatorName)} · lleva ${fmt(r.typed)}` : `Digitador: ${titleCaseName(r.digitizerName)}`,
              removeLabel: `a ${titleCaseName(r.leaderName)}`,
            },
      )
    }
    return groups
  }, [records, assignables, byDigitizer, listQuery, searchingList])

  const markedRecords = records.filter((r) => marked.has(r.key))
  const markedFrom = [...new Set(markedRecords.map((r) => r.digitizerCedula))]
  const moveTargets = assignables.filter((d) => !(markedFrom.length === 1 && markedFrom[0] === d.personCedula))
  const target = moveTargets.find((d) => d.personCedula === moveTo) ?? moveTargets[0] ?? null

  function changeGroupBy(next) {
    setGroupBy(next)
    setMarked(new Set())
    setMoving(false)
  }

  // Quitar: una fila (con confirmación) o todas las marcadas. Queda «Deshacer».
  async function removeRecords(list, question) {
    if (list.length === 0 || !(await confirm({ ...splitQuestion(question), confirmLabel: 'Quitar', danger: true }))) return
    setRemoving(true)
    setListNotice(null)
    try {
      const { data } = await api.post('/digitizers/assignments/remove', { ids: list.map((r) => r.id) })
      setListNotice({ text: removedText(list), undo: data.undo })
      setMarked(new Set())
      setMoving(false)
      await onChanged()
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo quitar. Revisa tu conexión e inténtalo de nuevo.', error: true })
    } finally {
      setRemoving(false)
    }
  }

  async function handleMove() {
    if (!target || markedRecords.length === 0) return
    setRemoving(true)
    setListNotice(null)
    try {
      const { data } = await api.post('/digitizers/assignments/move', { ids: markedRecords.map((r) => r.id), to: target.personCedula })
      setListNotice({ text: movedText(markedRecords, target, data.skipped), undo: data.undo })
      setMarked(new Set())
      setMoving(false)
      await onChanged()
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo pasar. Revisa tu conexión e inténtalo de nuevo.', error: true })
    } finally {
      setRemoving(false)
    }
  }

  async function handleUndo() {
    setUndoing(true)
    try {
      await api.post('/digitizers/assignments/undo', listNotice.undo)
      setListNotice({ text: 'Listo: quedó como estaba.' })
    } catch (err) {
      setListNotice({ text: err.response?.data?.message || 'No se pudo deshacer', error: true })
    } finally {
      setUndoing(false)
      await onChanged()
    }
  }

  // Descarga: una hoja/página por digitador con los líderes que le tocan
  const rosterDigitizers = assignables.filter((d) => d.assignments.length > 0)
  async function handleDownload(format) {
    setDownloading(true)
    try {
      const { data: roster } = await api.get('/digitizers/assignments/roster')
      const list = rosterFilter === 'todos' ? rosterDigitizers : rosterDigitizers.filter((d) => d.personCedula === rosterFilter)
      const groups = list.map((d) => ({
        sheetName: d.name,
        sectionTitle: `Digitador: ${d.name} (${d.username})`,
        rows: roster
          .filter((r) => r.digitizerCedula === d.personCedula)
          .map((r) => ({
            Líder: r.leaderName,
            Cédula: r.leaderCedula,
            Teléfono: r.leaderPhone || '—',
            Barrio: r.leaderNeighborhood || '—',
            Coordinador: r.coordinatorName,
            'Tel. Coordinador': r.coordinatorPhone || '—',
            Afiliados: r.affiliates,
            'Ya digitó': r.typed,
          })),
      }))
      const one = rosterFilter === 'todos' ? null : list[0]
      const suffix = one ? one.username : 'por-digitador'
      const { exportGroupedToExcel, exportGroupedToPdf, todayStamp } = await import('../utils/reportUtils.js')
      if (format === 'excel') exportGroupedToExcel(groups, `lideres-${suffix}-${todayStamp()}.xlsx`)
      else exportGroupedToPdf(one ? `Líderes de ${one.name}` : 'Líderes por digitador', groups, `lideres-${suffix}-${todayStamp()}.pdf`)
    } catch {
      setListNotice({ text: 'No se pudo generar el archivo', error: true })
    } finally {
      setDownloading(false)
    }
  }

  // Cómo va (los que digitan afiliados)
  const affiliateHolders = useMemo(
    () => (kind === 'affiliates' ? holders : holdersByLeader(digitizers, leaders, 'affiliates')),
    [kind, holders, digitizers, leaders],
  )
  const covered = leaders.filter((l) => affiliateHolders.has(l.cedula)).length
  const withLeaders = assignables.filter((d) => d.assignments.length > 0).length

  if (assignables.length === 0) {
    return (
      <div className="bg-surface rounded-card shadow-card-sm p-5 text-[15px] text-ink-2">
        Todavía no tienes digitadores que necesiten asignaciones — créalos en «Equipo».
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      {/* Cómo va */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignaciones</h3>
        <p className="text-[13px] text-ink-2 mb-4">Cada digitador solo ve y digita los líderes que le asignes aquí.</p>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={covered} label="líderes con digitador" />
          <Stat value={withLeaders} label={withLeaders === 1 ? 'digitador con líderes' : 'digitadores con líderes'} />
          <Stat value={leaders.length - covered} label="sin digitador" />
        </div>
      </section>

      {/* Asignar */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <h3 className="text-[17px] font-semibold text-ink">Asignar líderes</h3>
        <p className="text-[13px] text-ink-2 mb-3">
          Elige el digitador y marca los líderes, de uno o de varios coordinadores. La casilla del coordinador marca a todos sus líderes; si
          quedan todos marcados, se le asigna el coordinador completo y verá también los líderes que le entren después.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <select value={digitizer} onChange={(e) => chooseDigitizer(e.target.value)} aria-label="Digitador" className={control}>
            <option value="">Elegir digitador…</option>
            {assignables.map((d) => (
              <option key={d.personCedula} value={d.personCedula}>
                {titleCaseName(d.name)}
                {kindLabel(d)}
                {d.suspended ? ' (suspendido)' : ''}
              </option>
            ))}
          </select>
          <SearchBox value={pickQuery} onChange={setPickQuery} placeholder="Buscar líder, coordinador o cédula" />
        </div>
        <label className="flex items-center gap-2 min-h-11 mb-1 text-[13px] text-ink cursor-pointer w-fit">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} className="w-4 h-4 accent-purple-600" />
          Solo los que no tienen digitador
        </label>
        {wholeOnly && (
          <p className="text-[13px] text-purple-700 bg-purple-50 rounded-card-sm px-3 py-2 mb-2">
            {currentName} digita líderes: se le asignan coordinadores completos. Marca la casilla del coordinador.
          </p>
        )}

        {loadError ? (
          <p className="text-[15px] text-bad py-6 text-center">{loadError}</p>
        ) : options === null ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Cargando coordinadores y líderes…</p>
        ) : pickGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">
            {searchingPick ? 'Nadie coincide con la búsqueda.' : 'Todos los líderes ya tienen digitador.'}
          </p>
        ) : (
          <ul className="rounded-card-sm border border-hairline divide-y divide-hairline overflow-hidden max-h-[28rem] overflow-y-auto">
            {pickGroups.map((g) => {
              const hasIt = mine.coordinators.has(g.key)
              const chip = hasIt
                ? `${currentName} ya lo tiene completo`
                : g.complete.length > 0
                  ? `Completo para ${g.complete.join(', ')}`
                  : null
              if (g.whole) {
                return (
                  <PickerGroup
                    key={g.key}
                    name={g.name}
                    chip={chip}
                    countText={g.all.length === 0 ? 'sin líderes aún' : leadersText(g.all.length)}
                    state={!hasIt && selectedWhole.has(g.key) ? 'all' : 'none'}
                    disabled={hasIt}
                    onToggleAll={() => !hasIt && setSelectedWhole((s) => toggleKeys([g.key], s))}
                    checkLabel={`Coordinador completo: ${g.name}`}
                    open={openCoordinator === g.key}
                    onToggleOpen={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                    rows={[]}
                    emptyText={
                      wholeOnly
                        ? 'Se asigna completo: digita los líderes de este coordinador.'
                        : 'Todavía no tiene líderes: se asigna completo y verá los que le entren.'
                    }
                    selected={selected}
                    onToggleRow={() => {}}
                  />
                )
              }
              const selectable = g.shown.filter((l) => !sees(l)).map((l) => l.personCedula)
              const markedHere = g.shown.filter((l) => selected.has(l.personCedula) && !sees(l)).length
              return (
                <PickerGroup
                  key={g.key}
                  name={g.name}
                  chip={chip}
                  countText={`${markedHere > 0 ? `${markedHere} de ` : ''}${leadersText(g.shown.length)}${g.shown.length < g.all.length ? ` (de ${g.all.length})` : ''}`}
                  state={keysState(selectable, selected)}
                  disabled={selectable.length === 0}
                  onToggleAll={() => setSelected((s) => toggleKeys(selectable, s))}
                  open={searchingPick || openCoordinator === g.key}
                  onToggleOpen={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                  rows={g.shown.map((l) => {
                    const others = (holders.get(l.personCedula) ?? []).filter((n) => n !== currentName)
                    return {
                      key: l.personCedula,
                      label: l.name || l.personCedula,
                      sub: `CC ${l.personCedula}`,
                      disabled: sees(l),
                      chip: sees(l) ? `${currentName} ya lo ve` : others.length > 0 ? `Lo ve ${others.join(', ')}` : null,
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
                  {currentName ? ` para ${currentName}` : ''}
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
            disabled={saving || !current || nothingPicked}
            className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
          >
            {saving ? 'Asignando…' : !current ? 'Elige un digitador' : 'Asignar'}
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
            onChange={changeGroupBy}
            options={[
              ['digitizer', 'Por digitador'],
              ['coordinator', 'Por coordinador'],
            ]}
          />
        </div>
        <p className="text-[13px] text-ink-2 mb-3">Para quitar o pasar varios, márcalos. La casilla de un grupo marca todo lo que tiene.</p>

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
                <option value="todos">Todos los digitadores</option>
                {rosterDigitizers.map((d) => (
                  <option key={d.personCedula} value={d.personCedula}>
                    {titleCaseName(d.name)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleDownload('excel')}
                disabled={downloading}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field disabled:opacity-40"
              >
                Excel
              </button>
              <button
                type="button"
                onClick={() => handleDownload('pdf')}
                disabled={downloading}
                className="h-11 px-4 shrink-0 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field disabled:opacity-40"
              >
                PDF
              </button>
            </div>
          </div>
        )}

        <Notice notice={listNotice} onUndo={handleUndo} undoing={undoing} />

        {assignedGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">{searchingList ? 'Nada coincide con la búsqueda.' : 'Todavía no hay nada asignado.'}</p>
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
                  setSelected={(fn) => {
                    setMarked(fn)
                    setMoving(false)
                  }}
                  onRemove={({ item }) =>
                    removeRecords(
                      [item],
                      item.kind === 'c'
                        ? `¿Quitarle a ${titleCaseName(item.digitizerName)} el coordinador completo ${titleCaseName(item.coordinatorName)}? Lo ya digitado no se borra.`
                        : `¿Quitarle a ${titleCaseName(item.digitizerName)} el líder ${titleCaseName(item.leaderName)}? Lo ya digitado no se borra.`,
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
            onClear={() => {
              setMarked(new Set())
              setMoving(false)
            }}
            onRemove={() =>
              removeRecords(
                markedRecords,
                `¿Quitar ${recordsText(markedRecords)}? Lo ya digitado no se borra.`,
              )
            }
            extra={
              moveTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMoving((m) => !m)}
                  aria-expanded={moving}
                  className="h-11 px-4 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field"
                >
                  <span className="sm:hidden">Pasar a otro…</span>
                  <span className="hidden sm:inline">Pasar a otro digitador…</span>
                </button>
              )
            }
          >
            {moving && target && (
              <div className="rounded-card-sm bg-field p-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                <label htmlFor="pasar-a-digitador" className="text-[15px] text-ink sm:flex-1">
                  Pasar {recordsText(markedRecords)} a
                </label>
                <select
                  id="pasar-a-digitador"
                  value={target.personCedula}
                  onChange={(e) => setMoveTo(e.target.value)}
                  className={`${control} bg-surface sm:w-64`}
                >
                  {moveTargets.map((d) => (
                    <option key={d.personCedula} value={d.personCedula}>
                      {titleCaseName(d.name)}
                      {kindLabel(d)}
                      {d.suspended ? ' (suspendido)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleMove}
                  disabled={removing}
                  className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
                >
                  {removing ? 'Pasando…' : 'Pasar'}
                </button>
                <button type="button" onClick={() => setMoving(false)} className="h-11 px-4 text-[15px] text-accent hover:text-accent-hover">
                  Cancelar
                </button>
                <p className="text-[13px] text-ink-2 sm:basis-full">Lo ya digitado queda a nombre de quien lo digitó.</p>
              </div>
            )}
          </SelectionBar>
        )}
      </section>
    </div>
  )
}

export default DigitizerAssignmentsTab
