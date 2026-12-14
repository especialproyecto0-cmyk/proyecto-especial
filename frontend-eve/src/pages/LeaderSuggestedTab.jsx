import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { groupByNeighborhood, unassignedCount, seenByText, assignedText } from '../utils/leaderSuggestions.js'
import { groupState, toggleGroup, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { TriCheckbox } from './ListControls.jsx'
import PersonLink, { FichaLink } from './PersonLink.jsx'
import { showError } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Pedagogía de Líderes › Sugerido: busca un barrio y muestra los líderes que
// viven ahí (agrupados por barrio exacto), con quién los ve ya. Se marcan los
// que conviene juntar y se le asignan de una vez a un Pedagogo, como líderes
// sueltos (los mismos de Asignaciones › Líderes sueltos).
function LeaderSuggestedTab({ pedagogos, canAssign, onAssigned }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null) // { leaders, more }
  const [searching, setSearching] = useState(false)
  const [onlyUnassigned, setOnlyUnassigned] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [pedagogo, setPedagogo] = useState('')
  const [assigning, setAssigning] = useState(false)
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === '') {
      Promise.resolve().then(() => setResult(null))
      return
    }
    Promise.resolve().then(() => setSearching(true))
    let alive = true
    const timeoutId = setTimeout(() => {
      api
        .get('/pedagogy/leaders-by-neighborhood', { params: { q: trimmed } })
        .then((res) => alive && setResult(res.data))
        .catch(() => alive && setResult({ leaders: [], more: false, error: true }))
        .finally(() => alive && setSearching(false))
    }, 300)
    return () => {
      alive = false
      clearTimeout(timeoutId)
    }
  }, [query, reload])

  const leaders = result?.leaders ?? []
  const groups = groupByNeighborhood(leaders, { onlyUnassigned })
  const visible = new Set(groups.flatMap((g) => g.leaders.map((l) => l.leaderCedula)))
  const picked = [...selected].filter((c) => visible.has(c))
  const pedagogoName = fullName(pedagogos.find((p) => p.personCedula === pedagogo)?.person)

  async function handleAssign() {
    if (!pedagogo || picked.length === 0) return
    setAssigning(true)
    setNotice('')
    try {
      const { data } = await api.post('/pedagogy/leader-assignments', { pedagogoCedula: pedagogo, leaderCedulas: picked })
      setNotice(`${assignedText(data)} (a ${titleCaseName(pedagogoName)})`)
      setSelected(new Set())
      setReload((n) => n + 1)
      onAssigned?.()
    } catch (err) {
      showError('No se pudo asignar', err)
    } finally {
      setAssigning(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Sugerido por barrio</p>
      <p className="text-xs text-gray-500 mb-3">
        Busca un barrio (ej. «Las Delicias») y te muestro los líderes que viven ahí y qué Pedagogo los ve ya — para juntarle a un mismo
        Pedagogo los que quedan cerca.{canAssign && ' Marca los que quieras y asígnalos aquí mismo.'}
      </p>

      <input
        type="text"
        placeholder="Buscar barrio..."
        aria-label="Buscar barrio"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setNotice('')
        }}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {query.trim() === '' ? (
        <p className="text-sm text-gray-400">Escribe un barrio para ver la sugerencia.</p>
      ) : searching && !result ? (
        <p className="text-sm text-gray-500">Buscando...</p>
      ) : result?.error ? (
        <p className="text-sm text-red-600">No se pudo buscar. Intenta de nuevo.</p>
      ) : leaders.length === 0 ? (
        <p className="text-sm text-gray-400">Ningún líder tiene un barrio que coincida.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="text-xs text-gray-500">
              {leadersText(leaders.length)} en{' '}
              {groupByNeighborhood(leaders).length === 1 ? '1 barrio' : `${groupByNeighborhood(leaders).length} barrios`} ·{' '}
              {unassignedCount(leaders)} sin pedagogo
              {searching && ' · actualizando...'}
            </p>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnassigned}
                onChange={(e) => setOnlyUnassigned(e.target.checked)}
                className="accent-purple-600"
              />
              Solo los que no tienen pedagogo
            </label>
          </div>
          {result.more && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1 mb-2">
              Hay más líderes con ese barrio de los que se muestran. Escribe el nombre más completo.
            </p>
          )}

          {groups.length === 0 ? (
            <p className="text-sm text-gray-400">Todos los de este barrio ya tienen pedagogo.</p>
          ) : (
            <div className="space-y-2">
              {groups.map((g) => (
                <div key={g.key} className="border border-gray-200 rounded-lg overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 bg-gray-50">
                    {canAssign && (
                      <TriCheckbox
                        state={groupState(g, selected)}
                        onChange={() => setSelected((s) => toggleGroup(g, s))}
                        label={`Todos los de ${g.name}`}
                      />
                    )}
                    <p className="text-sm font-medium text-gray-800 flex-1 min-w-0 truncate">{g.name}</p>
                    <span className="text-xs text-gray-500 shrink-0">{leadersText(g.leaders.length)}</span>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {g.leaders.map((l) => {
                      // En el celular la etiqueta de quién lo ve baja a su propio renglón
                      const body = (
                        <span className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm text-gray-800 sm:truncate">
                              {/* Tocar el nombre marca la casilla; la ficha va en su enlace aparte */}
                              {canAssign ? titleCaseName(l.leaderName) : <PersonLink cedula={l.leaderCedula}>{titleCaseName(l.leaderName)}</PersonLink>}{' '}
                              <span className="text-xs text-gray-400">CC {l.leaderCedula}</span>
                              {canAssign && <FichaLink cedula={l.leaderCedula} className="ml-1" />}
                            </span>
                            <span className="block text-xs text-gray-500 sm:truncate">
                              Coordinador: {titleCaseName(l.coordinatorName)} · {l.affiliates} afiliados{l.address ? ` · ${l.address}` : ''}
                            </span>
                          </span>
                          <span
                            className={`self-start sm:self-auto text-xs px-2 py-0.5 rounded-full border shrink-0 max-w-full sm:max-w-[45%] truncate ${
                              l.pedagogos.length === 0
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-green-50 text-green-800 border-green-200'
                            }`}
                            title={seenByText(l.pedagogos)}
                          >
                            {seenByText(l.pedagogos)}
                          </span>
                        </span>
                      )
                      return canAssign ? (
                        <label
                          key={l.leaderCedula}
                          className="flex items-start sm:items-center gap-2 px-3 py-2 hover:bg-gray-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(l.leaderCedula)}
                            onChange={() => setSelected((s) => toggleLeader(l.leaderCedula, s))}
                            className="accent-purple-600 w-4 h-4 shrink-0 mt-0.5 sm:mt-0"
                          />
                          {body}
                        </label>
                      ) : (
                        <div key={l.leaderCedula} className="flex items-center gap-2 px-3 py-2">
                          {body}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {notice && <p className="text-sm text-green-700 mt-3">{notice}</p>}

      {canAssign && leaders.length > 0 && (
        <div className="sticky bottom-0 mt-3 -mx-4 -mb-4 px-4 py-3 bg-white border-t border-gray-200 flex flex-col sm:flex-row sm:items-center gap-2 rounded-b-lg">
          <p className="text-sm text-gray-700 sm:flex-1">
            {picked.length === 0 ? 'Marca los líderes que quieres asignar.' : `${leadersText(picked.length)} marcados`}
          </p>
          <select
            value={pedagogo}
            onChange={(e) => setPedagogo(e.target.value)}
            aria-label="Pedagogo al que se asignan"
            className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          >
            <option value="">Elegir pedagogo...</option>
            {pedagogos.map((p) => (
              <option key={p.personCedula} value={p.personCedula}>
                {titleCaseName(fullName(p.person))}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAssign}
            disabled={!pedagogo || picked.length === 0 || assigning}
            className="self-start sm:self-auto bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {assigning ? 'Asignando...' : picked.length === 0 ? 'Asignar' : `Asignar ${leadersText(picked.length)}`}
          </button>
        </div>
      )}
    </div>
  )
}

export default LeaderSuggestedTab
