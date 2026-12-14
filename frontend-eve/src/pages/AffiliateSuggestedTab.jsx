import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { groupSuggestions, isFree, suggestionStatus, shareText, bulkAssignedText } from '../utils/affiliateSuggestions.js'
import { groupState, toggleGroup, toggleLeader, leadersText } from '../utils/leaderSelection.js'
import { TriCheckbox } from './ListControls.jsx'
import { FichaLink } from './PersonLink.jsx'
import { showError } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'

const STATUS_STYLE = {
  free: 'bg-amber-50 text-amber-800',
  taken: 'bg-green-50 text-green-800',
  closed: 'bg-field text-ink-2',
}

// Pedagogía de Afiliados › Sugerido: busca un barrio y muestra los líderes
// cuyos afiliados viven ahí (agrupados por barrio exacto), cuántos de sus
// afiliados son de ese barrio y quién los trabaja ya en la ronda elegida.
// Se marcan los que conviene juntar y se le asignan de una vez a un Pedagogo
// en esa ronda (igual que el Sugerido de Pedagogía de Líderes).
function AffiliateSuggestedTab({ rounds, pedagogos }) {
  const [roundId, setRoundId] = useState(rounds[rounds.length - 1]?.id ?? null)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null) // { leaders, more }
  const [searching, setSearching] = useState(false)
  const [onlyFree, setOnlyFree] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [pedagogo, setPedagogo] = useState('')
  const [assigning, setAssigning] = useState(false)
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === '' || !roundId) {
      Promise.resolve().then(() => setResult(null))
      return
    }
    Promise.resolve().then(() => setSearching(true))
    let alive = true
    const timeoutId = setTimeout(() => {
      api
        .get('/affiliate-pedagogy/leaders-by-neighborhood', { params: { q: trimmed, roundId } })
        .then((res) => alive && setResult(res.data))
        .catch(() => alive && setResult({ leaders: [], more: false, error: true }))
        .finally(() => alive && setSearching(false))
    }, 300)
    return () => {
      alive = false
      clearTimeout(timeoutId)
    }
  }, [query, roundId, reload])

  if (rounds.length === 0) {
    return (
      <div className="bg-surface rounded-card shadow-card-sm p-5 text-[15px] text-ink-2">
        Primero crea una ronda en la pestaña «Rondas».
      </div>
    )
  }

  const leaders = result?.leaders ?? []
  const groups = groupSuggestions(leaders, { onlyFree })
  const free = leaders.filter(isFree)
  const freeCedulas = new Set(free.map((l) => l.leaderCedula))
  const picked = [...selected].filter((c) => freeCedulas.has(c))
  const pedagogoName = fullName(pedagogos.find((p) => p.personCedula === pedagogo)?.person)
  const roundName = rounds.find((r) => r.id === roundId)?.name ?? ''

  async function handleAssign() {
    if (!pedagogo || picked.length === 0) return
    setAssigning(true)
    setNotice('')
    try {
      const { data } = await api.post('/affiliate-pedagogy/assignments/bulk', { roundId, pedagogoCedula: pedagogo, leaderCedulas: picked })
      setNotice(`${bulkAssignedText(data)} (a ${titleCaseName(pedagogoName)}, ${roundName})`)
      setSelected(new Set())
      setReload((n) => n + 1)
    } catch (err) {
      showError('No se pudo asignar', err)
    } finally {
      setAssigning(false)
    }
  }

  return (
    <div className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
      <h3 className="text-[17px] font-semibold text-ink">Sugerido por barrio</h3>
      <p className="text-[13px] text-ink-2 mt-0.5 mb-4">
        Busca un barrio y te muestro los líderes cuyos afiliados viven ahí, y quién los trabaja ya en la ronda — para juntarle a un mismo
        Pedagogo los que quedan cerca. Marca los que quieras y asígnalos aquí mismo.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,12rem)_1fr] gap-2 mb-3">
        <select
          value={roundId ?? ''}
          onChange={(e) => {
            setRoundId(Number(e.target.value))
            setSelected(new Set())
            setNotice('')
          }}
          aria-label="Ronda"
          className="h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
        >
          {rounds.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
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
            placeholder="Buscar barrio (ej. Las Delicias)"
            aria-label="Buscar barrio"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setNotice('')
            }}
            className="w-full h-11 rounded-card-sm border border-hairline bg-field pl-10 pr-3 text-[15px] text-ink placeholder:text-ink-2/80 focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
        </div>
      </div>

      {query.trim() === '' ? (
        <p className="text-[15px] text-ink-2 py-6 text-center">Escribe un barrio para ver la sugerencia.</p>
      ) : searching && !result ? (
        <p className="text-[15px] text-ink-2 py-6 text-center">Buscando…</p>
      ) : result?.error ? (
        <p className="text-[15px] text-bad py-6 text-center">No se pudo buscar. Intenta de nuevo.</p>
      ) : leaders.length === 0 ? (
        <p className="text-[15px] text-ink-2 py-6 text-center">Ningún líder tiene afiliados en un barrio que coincida.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-[13px] text-ink-2">
              {leadersText(leaders.length)} en{' '}
              {groupSuggestions(leaders).length === 1 ? '1 barrio' : `${groupSuggestions(leaders).length} barrios`} · {free.length} sin
              pedagogo en {roundName}
              {searching && ' · actualizando…'}
            </p>
            <label className="flex items-center gap-2 min-h-11 text-[13px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={onlyFree}
                onChange={(e) => setOnlyFree(e.target.checked)}
                className="w-4 h-4 accent-purple-600"
              />
              Solo los que no tienen pedagogo
            </label>
          </div>
          {result.more && (
            <p className="text-[13px] text-amber-800 bg-amber-50 rounded-card-sm px-3 py-2 mb-3">
              Hay más líderes con ese barrio de los que se muestran. Escribe el nombre más completo.
            </p>
          )}

          {groups.length === 0 ? (
            <p className="text-[15px] text-ink-2 py-6 text-center">Todos los de este barrio ya tienen pedagogo en esta ronda.</p>
          ) : (
            <div className="space-y-3">
              {groups.map((g) => {
                const freeGroup = { leaders: g.leaders.filter(isFree) }
                return (
                  <section key={g.key} className="rounded-card-sm border border-hairline overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3 bg-field">
                      {freeGroup.leaders.length > 0 && (
                        <TriCheckbox
                          state={groupState(freeGroup, selected)}
                          onChange={() => setSelected((s) => toggleGroup(freeGroup, s))}
                          label={`Todos los libres de ${g.name}`}
                        />
                      )}
                      <p className="text-[15px] font-semibold text-ink flex-1 min-w-0 truncate">{g.name}</p>
                      <span className="text-[13px] text-ink-2 shrink-0">
                        {leadersText(g.leaders.length)} · {g.matching.toLocaleString('es-CO')} afiliados
                      </span>
                    </div>
                    <ul className="divide-y divide-hairline">
                      {g.leaders.map((l) => {
                        const status = suggestionStatus(l)
                        const selectable = isFree(l)
                        const pct = l.total > 0 ? Math.round((l.matching / l.total) * 100) : 0
                        return (
                          <li key={l.leaderCedula}>
                            <label
                              className={`flex items-start gap-3 px-4 py-3 ${selectable ? 'cursor-pointer hover:bg-field/60' : 'opacity-80'}`}
                            >
                              <input
                                type="checkbox"
                                checked={selectable && selected.has(l.leaderCedula)}
                                disabled={!selectable}
                                onChange={() => setSelected((s) => toggleLeader(l.leaderCedula, s))}
                                aria-label={`Marcar a ${l.leaderName}`}
                                className="w-4 h-4 mt-1 shrink-0 accent-purple-600"
                              />
                              <span className="flex-1 min-w-0">
                                <span className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                                  <span className="flex-1 min-w-0">
                                    <span className="block text-[15px] font-medium text-ink sm:truncate">
                                      {titleCaseName(l.leaderName)} <span className="text-[13px] font-normal text-ink-2">CC {l.leaderCedula}</span>
                                      <FichaLink cedula={l.leaderCedula} className="ml-1" />
                                    </span>
                                    <span className="block text-[13px] text-ink-2 sm:truncate">Coordinador: {titleCaseName(l.coordinatorName)}</span>
                                  </span>
                                  <span
                                    className={`self-start sm:self-auto shrink-0 rounded-badge px-2.5 py-1 text-[13px] font-medium ${STATUS_STYLE[status.kind]}`}
                                  >
                                    {status.text}
                                  </span>
                                </span>
                                <span className="flex items-center gap-2 mt-2">
                                  <span className="h-1.5 flex-1 max-w-48 rounded-full bg-field overflow-hidden" aria-hidden="true">
                                    <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                                  </span>
                                  <span className="text-[13px] text-ink-2">{shareText(l)}</span>
                                </span>
                              </span>
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
            </div>
          )}
        </>
      )}

      {notice && <p className="text-[15px] text-ok mt-4">{notice}</p>}

      {leaders.length > 0 && free.length > 0 && (
        <div className="sticky bottom-0 mt-4 -mx-4 sm:-mx-5 -mb-4 sm:-mb-5 px-4 sm:px-5 py-3 bg-surface/95 backdrop-blur border-t border-hairline flex flex-col sm:flex-row sm:items-center gap-2 rounded-b-card">
          <p className="text-[15px] text-ink sm:flex-1">
            {picked.length === 0 ? 'Marca los líderes que quieres asignar.' : `${leadersText(picked.length)} marcados`}
          </p>
          <select
            value={pedagogo}
            onChange={(e) => setPedagogo(e.target.value)}
            aria-label="Pedagogo al que se asignan"
            className="h-11 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
          >
            <option value="">Elegir pedagogo…</option>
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
            className="h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40"
          >
            {assigning ? 'Asignando…' : picked.length === 0 ? 'Asignar' : `Asignar ${leadersText(picked.length)}`}
          </button>
        </div>
      )}
    </div>
  )
}

export default AffiliateSuggestedTab
