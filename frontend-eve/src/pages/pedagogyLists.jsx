import { useState } from 'react'
import { fullName, PEDAGOGY_STATUS_CHIPS } from '../utils/pedagogyUtils.js'
import { chipOptions, applyChip } from '../utils/showMore.js'
import useShowMore from '../hooks/useShowMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { StatusBadge } from './pedagogyShared.jsx'
import PersonLink from './PersonLink.jsx'
import { matchesWords } from '../utils/search.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Listas largas de Pedagogía (Admin, Supervisor y Visor), con buscador,
// filtros rápidos y "Ver más". Con 120 Pedagogos y cientos de líderes
// marcados, antes eran listas completas de 15 a 60 pantallas de alto en el
// celular.

// Cada texto por aparte (una persona, su usuario…), palabra por palabra y sin tildes (utils/search.js)
const matchesText = (text, query) => matchesWords(query, text)

function SearchBox({ value, onChange, placeholder }) {
  return (
    <input
      type="text"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-purple-400"
    />
  )
}

const ASSIGNMENT_CHIPS = [
  {
    id: 'with',
    label: 'Con asignaciones',
    match: (row) => row.assignments.length + row.leaderAssignments.length > 0,
  },
  {
    id: 'without',
    label: 'Sin asignaciones',
    match: (row) => row.assignments.length + row.leaderAssignments.length === 0,
  },
]

// Cada Pedagogo con los Coordinadores completos y los líderes sueltos que
// tiene asignados. onUnassign / onUnassignLeader (solo Admin/Supervisor)
// ponen la × para quitar una asignación.
export function PedagogoAssignmentsList({
  pedagogos,
  assignments,
  leaderAssignments = [],
  onUnassign,
  onUnassignLeader,
  showUsername = false,
}) {
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')

  const rows = pedagogos.map((p) => ({
    pedagogo: p,
    assignments: assignments.filter((a) => a.pedagogoCedula === p.personCedula),
    leaderAssignments: leaderAssignments.filter((a) => a.pedagogoCedula === p.personCedula),
  }))
  const searched =
    search.trim() === ''
      ? rows
      : rows.filter(
          (row) =>
            matchesText(fullName(row.pedagogo.person), search) ||
            matchesText(row.pedagogo.username ?? '', search) ||
            row.assignments.some((a) => matchesText(fullName(a.coordinator?.person), search)) ||
            row.leaderAssignments.some((a) => matchesText(fullName(a.leader?.person), search)),
        )
  const chips = chipOptions(searched, ASSIGNMENT_CHIPS, chip)
  const filtered = applyChip(searched, ASSIGNMENT_CHIPS, chip)
  const { visible, remaining, showMore } = useShowMore(filtered, `${search}|${chip}`)

  return (
    <div>
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar pedagogo, coordinador o líder..." />
      <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-3" />
      <div className="space-y-3">
        {visible.map(({ pedagogo, assignments: pedagogoAssignments, leaderAssignments: pedagogoLeaders }) => (
          <div key={pedagogo.personCedula} className="border border-gray-200 rounded p-3">
            <p className="text-sm font-medium text-gray-800 mb-1">
              {titleCaseName(fullName(pedagogo.person))}
              {showUsername && <span className="text-gray-400 font-normal"> ({pedagogo.username})</span>}
            </p>
            {pedagogoAssignments.length === 0 && pedagogoLeaders.length === 0 ? (
              <p className="text-xs text-gray-400">Sin asignaciones</p>
            ) : pedagogoAssignments.length === 0 ? null : (
              <div className="flex flex-wrap gap-1.5">
                {pedagogoAssignments.map((a) => (
                  <span key={a.id} className="flex items-center gap-1 text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded-full">
                    <PersonLink cedula={a.coordinatorCedula}>{titleCaseName(fullName(a.coordinator?.person))}</PersonLink>
                    {onUnassign && (
                      <button onClick={() => onUnassign(a.id)} className="text-purple-400 hover:text-purple-700 px-1" aria-label="Quitar">
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
            {pedagogoLeaders.length > 0 && (
              <div className="mt-2">
                <p className="text-xs text-gray-500 mb-1">Líderes sueltos ({pedagogoLeaders.length})</p>
                <div className="flex flex-wrap gap-1.5">
                  {pedagogoLeaders.map((a) => (
                    <span key={a.id} className="flex items-center gap-1 text-xs bg-sky-50 text-sky-800 px-2 py-1 rounded-full">
                      <PersonLink cedula={a.leaderCedula}>{titleCaseName(fullName(a.leader?.person))}</PersonLink>
                      <span className="text-sky-500">({titleCaseName(fullName(a.leader?.coordinator?.person))})</span>
                      {onUnassignLeader && (
                        <button onClick={() => onUnassignLeader(a.id)} className="text-sky-400 hover:text-sky-700 px-1" aria-label="Quitar">
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
      </div>
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </div>
  )
}

const TONES = {
  plain: 'border-gray-100 hover:bg-gray-50',
  red: 'border-red-100 bg-red-50 hover:bg-red-100',
  yellow: 'border-yellow-100 bg-yellow-50 hover:bg-yellow-100',
}

// Lista de líderes que se abren con un toque (su historial de visitas).
// showCoordinator: agrega "— Coordinador: X" (en las colas, que mezclan
// coordinadores). withStatus: estado de Pedagogía + filtros por estado.
export function LeaderList({ leaders, onOpen, emptyMessage, tone = 'plain', showCoordinator = false, withStatus = false }) {
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState('all')

  const searched =
    search.trim() === ''
      ? leaders
      : leaders.filter(
          (l) =>
            matchesWords(search, fullName(l.person), l.personCedula) ||
            (showCoordinator && matchesText(fullName(l.coordinator?.person), search)),
        )
  const chipDefs = withStatus ? PEDAGOGY_STATUS_CHIPS : []
  const chips = chipOptions(searched, chipDefs, chip)
  const filtered = applyChip(searched, chipDefs, chip)
  const { visible, remaining, showMore } = useShowMore(filtered, `${search}|${chip}`)

  if (leaders.length === 0) return <p className="text-sm text-gray-400">{emptyMessage}</p>

  return (
    <div>
      {leaders.length > 10 && (
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder={showCoordinator ? 'Buscar líder o coordinador...' : 'Buscar líder...'}
        />
      )}
      <FilterChips options={chips} active={chip} onSelect={setChip} className="mb-2" />
      <div className="space-y-1">
        {visible.map((l) => (
          <button
            key={l.personCedula}
            onClick={() => onOpen(l)}
            className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded border ${TONES[tone]}`}
          >
            <div className="min-w-0">
              <p className="text-sm text-gray-800">{titleCaseName(fullName(l.person))}</p>
              <p className={`text-xs ${tone === 'plain' ? 'text-gray-400' : 'text-gray-500'}`}>
                CC {l.personCedula}
                {showCoordinator && ` — Coordinador: ${fullName(l.coordinator?.person)}`}
              </p>
            </div>
            {withStatus && <StatusBadge status={l.pedagogyStatus} />}
          </button>
        ))}
        {filtered.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
      </div>
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </div>
  )
}

// Elegir un Coordinador de la lista completa (con buscador y "Ver más").
export function CoordinatorPickList({ coordinators, onPick }) {
  const [search, setSearch] = useState('')
  const filtered =
    search.trim() === ''
      ? coordinators
      : coordinators.filter((c) => matchesWords(search, fullName(c.person), c.personCedula))
  const { visible, remaining, showMore } = useShowMore(filtered, search)

  return (
    <div>
      <SearchBox value={search} onChange={setSearch} placeholder="Buscar coordinador..." />
      <div className="space-y-1">
        {visible.map((c) => (
          <button
            key={c.personCedula}
            onClick={() => onPick(c)}
            className="w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded border border-gray-100 hover:bg-gray-50"
          >
            <p className="text-sm text-gray-800">{titleCaseName(fullName(c.person))}</p>
            <p className="text-xs text-gray-400 shrink-0">CC {c.personCedula}</p>
          </button>
        ))}
        {filtered.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
      </div>
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </div>
  )
}
