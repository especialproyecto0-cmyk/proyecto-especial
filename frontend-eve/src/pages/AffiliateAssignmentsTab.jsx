import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { groupState, toggleGroup, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { bulkAssignedText } from '../utils/affiliateSuggestions.js'
import { TriCheckbox } from './ListControls.jsx'
import PersonLink from './PersonLink.jsx'

const control =
  'h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40'

const matches = (q, ...texts) => texts.some((t) => (t ?? '').toLowerCase().includes(q))

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="9" cy="9" r="6" />
        <path d="m14 14 4 4" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`${control} w-full pl-10 placeholder:text-ink-2/80`}
      />
    </div>
  )
}

function Stat({ value, label }) {
  return (
    <div className="rounded-card-sm bg-field px-4 py-3">
      <p className="font-display text-[22px] font-semibold tracking-title text-ink leading-tight">{value.toLocaleString('es-CO')}</p>
      <p className="text-[13px] text-ink-2">{label}</p>
    </div>
  )
}

// Pedagogía de Afiliados › Asignaciones. Arriba, cómo va la ronda; luego
// asignar (un pedagogo + los líderes que se marquen, de uno o varios
// Coordinadores, cada uno con todos sus afiliados); y abajo los asignados,
// por Pedagogo o por Coordinador, para revisar, quitar o descargar.
function AffiliateAssignmentsTab({ rounds, pedagogos, leaders }) {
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
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  // Asignados
  const [groupBy, setGroupBy] = useState('pedagogo') // 'pedagogo' | 'coordinator'
  const [listQuery, setListQuery] = useState('')
  const [rosterFilter, setRosterFilter] = useState('todos')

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
    for (const g of map.values()) g.leaders.sort((a, b) => a.leaderName.localeCompare(b.leaderName, 'es'))
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [leaders, assignedSet, pickQuery])
  const unassignedTotal = leaders.filter((l) => !assignedSet.has(l.personCedula)).length
  const picked = [...selected].filter((c) => !assignedSet.has(c))

  async function handleAssign() {
    if (!roundId || !pedagogo || picked.length === 0) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { data } = await api.post('/affiliate-pedagogy/assignments/bulk', { roundId, pedagogoCedula: pedagogo, leaderCedulas: picked })
      setNotice(`${bulkAssignedText(data)} (a ${pedagogoName})`)
      setSelected(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo asignar')
    } finally {
      setSaving(false)
    }
  }

  async function handleUnassign(a) {
    if (!window.confirm(`¿Quitar a ${fullName(a.leader?.person)} de ${fullName(a.pedagogo)} en ${roundName}?`)) return
    try {
      await api.delete(`/affiliate-pedagogy/assignments/${a.id}`)
      setReload((n) => n + 1)
    } catch (err) {
      alert(err.response?.data?.message || 'No se pudo quitar')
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
      const group = map.get(key) ?? { key, label: labelOf(a), rows: [] }
      group.rows.push(a)
      map.set(key, group)
    }
    for (const g of map.values()) g.rows.sort((x, y) => fullName(x.leader?.person).localeCompare(fullName(y.leader?.person), 'es'))
    return [...map.values()].sort((x, y) => x.label.localeCompare(y.label, 'es'))
  }, [assignments, groupBy, listQuery])
  const pedagogoCount = new Set(assignments.map((a) => a.pedagogoCedula)).size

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
    return [...map.values()].sort((x, y) => x.pedagogoName.localeCompare(y.pedagogoName, 'es'))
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
      {/* La ronda y cómo va */}
      <section className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
          <div className="flex-1">
            <h3 className="text-[17px] font-semibold text-ink">Asignaciones</h3>
            <p className="text-[13px] text-ink-2">Cada líder va con todos sus afiliados, a un solo pedagogo por ronda.</p>
          </div>
          <select
            value={roundId ?? ''}
            onChange={(e) => {
              setRoundId(Number(e.target.value))
              setSelected(new Set())
              setNotice('')
              setError('')
            }}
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
                {fullName(p.person)}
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
              const open = searchingPick || openCoordinator === g.key
              const marked = g.leaders.filter((l) => selected.has(l.leaderCedula)).length
              return (
                <li key={g.key}>
                  <div className="flex items-center gap-3 px-4 min-h-12 bg-surface">
                    <TriCheckbox
                      state={groupState(g, selected)}
                      onChange={() => setSelected((s) => toggleGroup(g, s))}
                      label={`Todos los líderes sin asignar de ${g.name}`}
                    />
                    <button
                      type="button"
                      onClick={() => setOpenCoordinator((k) => (k === g.key ? null : g.key))}
                      aria-expanded={open}
                      className="flex-1 min-w-0 flex items-center gap-2 py-3 text-left"
                    >
                      <span className="flex-1 min-w-0 text-[15px] font-medium text-ink truncate">{g.name}</span>
                      <span className="text-[13px] text-ink-2 shrink-0">
                        {marked > 0 ? `${marked} de ` : ''}
                        {leadersText(g.leaders.length)}
                      </span>
                      <span aria-hidden="true" className={`text-ink-2/70 transition-transform ${open ? 'rotate-90' : ''}`}>
                        ›
                      </span>
                    </button>
                  </div>
                  {open && (
                    <ul className="bg-field/50">
                      {g.leaders.map((l) => (
                        <li key={l.leaderCedula}>
                          <label className="flex items-center gap-3 pl-11 pr-4 min-h-11 cursor-pointer hover:bg-field">
                            <input
                              type="checkbox"
                              checked={selected.has(l.leaderCedula)}
                              onChange={() => setSelected((s) => toggleLeader(l.leaderCedula, s))}
                              className="w-4 h-4 shrink-0 accent-purple-600"
                            />
                            <span className="flex-1 min-w-0 text-[15px] text-ink truncate">{l.leaderName}</span>
                            <span className="text-[13px] text-ink-2 shrink-0">CC {l.leaderCedula}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {error && <p className="text-[15px] text-bad mt-3">{error}</p>}
        {notice && <p className="text-[15px] text-ok mt-3">{notice}</p>}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-4">
          <p className="text-[15px] text-ink sm:flex-1">
            {picked.length === 0
              ? 'Marca los líderes que quieres asignar.'
              : `${leadersText(picked.length)} marcados${pedagogoName ? ` para ${pedagogoName}` : ''}`}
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
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 mb-3">
          <h3 className="text-[17px] font-semibold text-ink flex-1">Asignados en {roundName}</h3>
          <div role="tablist" aria-label="Agrupar" className="inline-flex self-start rounded-full bg-field p-1">
            {[
              ['pedagogo', 'Por pedagogo'],
              ['coordinator', 'Por coordinador'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={groupBy === id}
                onClick={() => setGroupBy(id)}
                className={`h-9 px-4 rounded-full text-[13px] font-medium transition ${groupBy === id ? 'bg-surface text-ink shadow-card-sm' : 'text-ink-2 hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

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
                    {g.pedagogoName}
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

        {loading ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Cargando…</p>
        ) : assignments.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Todavía no hay nadie asignado en esta ronda.</p>
        ) : assignedGroups.length === 0 ? (
          <p className="text-[15px] text-ink-2 py-6 text-center">Nadie coincide con la búsqueda.</p>
        ) : (
          <div className="space-y-3">
            {assignedGroups.map((g) => (
              <details
                key={g.key}
                open={assignedGroups.length <= 4 || listQuery.trim() !== ''}
                className="group rounded-card-sm border border-hairline overflow-hidden"
              >
                <summary className="flex items-center gap-3 px-4 min-h-12 bg-field cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 shrink-0 rounded-full bg-purple-100 text-purple-700 text-[13px] font-semibold flex items-center justify-center"
                  >
                    {g.label
                      .split(' ')
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join('')}
                  </span>
                  <span className="flex-1 min-w-0 text-[15px] font-semibold text-ink truncate">{g.label}</span>
                  <span className="text-[13px] text-ink-2 shrink-0">{leadersText(g.rows.length)}</span>
                  <span aria-hidden="true" className="text-ink-2/70 transition-transform group-open:rotate-90">
                    ›
                  </span>
                </summary>
                <ul className="divide-y divide-hairline">
                  {g.rows.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="flex-1 min-w-0">
                        <span className="block text-[15px] text-ink truncate">
                          <PersonLink cedula={a.leaderCedula}>{fullName(a.leader?.person)}</PersonLink>
                        </span>
                        <span className="block text-[13px] text-ink-2 truncate">
                          {groupBy === 'pedagogo'
                            ? `Coordinador: ${fullName(a.leader?.coordinator?.person) || '—'}`
                            : `Pedagogo: ${fullName(a.pedagogo)}`}
                        </span>
                        {a.closedBy && (
                          // Ya está en una ronda más nueva: aquí quedó cerrada y el pedagogo no lo ve
                          <span
                            className="inline-block mt-1 rounded-badge bg-amber-50 text-amber-800 px-2 py-0.5 text-[12px] font-medium"
                            title="El pedagogo ya no ve a este líder en esta ronda"
                          >
                            Cerrada · ya está en {a.closedBy.roundName}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUnassign(a)}
                        className="h-11 px-3 shrink-0 text-[15px] text-bad hover:underline"
                        aria-label={`Quitar a ${fullName(a.leader?.person)}`}
                      >
                        Quitar
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export default AffiliateAssignmentsTab
