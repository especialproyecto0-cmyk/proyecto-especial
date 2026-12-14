import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import { SearchBox } from './assignmentsUi.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { DRAFT_STATES } from '../utils/coordinatorDigit.js'
import { whenText } from '../utils/digitizers.js'
import { typedByText } from '../utils/coordinatorTeam.js'
import { useWords } from '../utils/words.js'

// «Buscar en todo lo que enviaste» (el coordinador, arriba en Digitar): por
// cédula o por nombre, en todos sus líderes. Dice a qué líder lo puso y en
// qué va; al tocarlo, abre ese líder con la persona a la vista. Necesita
// señal (ver backend coordinator-digit.service.ts › searchMine). team: el
// coordinador con ayudantes busca en toda su lista y cada uno dice quién lo digitó.

const WAIT_MS = 350

function CoordinatorSearch({ onOpen, team = false }) {
  const w = useWords()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState(null) // null: sin buscar
  const [error, setError] = useState('')
  const q = query.trim()

  useEffect(() => {
    if (q.replace(/[^0-9a-zA-ZÁÉÍÓÚÑáéíóúñ]/g, '').length < 3) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- con menos de 3 letras no se busca
      setFound(null)
      setError('')
      return undefined
    }
    let alive = true
    const timer = setTimeout(() => {
      api
        .get('/coordinator-digit/search', { params: { q } })
        .then((res) => {
          if (!alive) return
          setFound(res.data)
          setError('')
        })
        .catch((err) => {
          if (!alive) return
          setFound(null)
          setError(isUnreachable(err) ? 'Sin señal: para buscar necesitas internet.' : err.response?.data?.message || 'No se pudo buscar')
        })
    }, WAIT_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [q])

  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4" aria-label={team ? 'Buscar en toda tu lista' : 'Buscar en lo que enviaste'}>
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder={team ? 'Buscar en toda tu lista…' : 'Buscar en todo lo que enviaste: cédula o nombre'}
      />
      {error && <p className="text-[13px] text-ink-2 mt-2">{error}</p>}
      {found && found.length === 0 && (
        <p className="text-[13px] text-ink-2 mt-2">
          {team ? 'Nadie de tu lista tiene ese nombre o cédula.' : 'No le has enviado a nadie con ese nombre o cédula.'}
        </p>
      )}
      {found && found.length > 0 && (
        <ul className="mt-1 divide-y divide-hairline">
          {found.map((d) => {
            const state = DRAFT_STATES[d.state] ?? DRAFT_STATES.reviewed
            return (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => onOpen(d.leaderCedula, d.cedula)}
                  className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-field -mx-2 px-2 rounded-card-sm"
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14px] font-medium text-ink break-words">{titleCaseName(d.name)}</span>
                    <span className="block text-[12px] text-ink-2">
                      CC {d.cedula} · {w.leader.one} {titleCaseName(d.leaderName)} · {whenText(d.registeredAt)}
                    </span>
                    {d.reason && <span className="block text-[12px] text-ink-2">{d.reason}</span>}
                    {team && (
                      <span className={`block text-[12px] ${d.typedBy ? 'text-accent font-medium' : 'text-ink-2'}`}>{typedByText(d.typedBy)}</span>
                    )}
                  </span>
                  <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 ${state.className}`}>{state.label}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default CoordinatorSearch
