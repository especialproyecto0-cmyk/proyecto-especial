import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { selectionTotals, roundPhotoTotal, filterGroups } from '../utils/roundPhotos.js'
import { groupState, toggleGroup, toggleLeader, photosText, leadersText } from '../utils/leaderSelection.js'
import { TriCheckbox } from './ListControls.jsx'

// Quitar fotos de una ronda (solo Admin): toda la ronda, o las de unos
// Coordinadores o Líderes. Pide el código de seguridad y el servidor guarda
// un respaldo antes. No toca las asignaciones: el Pedagogo sigue con sus
// líderes y esos afiliados vuelven a quedar sin foto en la ronda.
function RoundPhotosRemover({ round, onClose }) {
  const [groups, setGroups] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState('pick') // 'pick' | 'all'
  const [selected, setSelected] = useState(() => new Set())
  const [open, setOpen] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [removing, setRemoving] = useState(false)
  const [result, setResult] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    api
      .get(`/affiliate-pedagogy/rounds/${round.id}/photos`)
      .then((res) => alive && setGroups(res.data))
      .catch(() => alive && setLoadError('No se pudieron cargar las fotos de esta ronda.'))
    return () => {
      alive = false
    }
  }, [round.id, reload])

  if (loadError)
    return (
      <Frame onClose={onClose}>
        <p className="text-sm text-red-600">{loadError}</p>
      </Frame>
    )
  if (!groups)
    return (
      <Frame onClose={onClose}>
        <p className="text-sm text-gray-500">Cargando fotos...</p>
      </Frame>
    )

  const total = roundPhotoTotal(groups)
  const picked = selectionTotals(groups, selected)
  const toRemove = mode === 'all' ? total : picked.photos
  const shown = filterGroups(groups, search)
  const searching = search.trim() !== ''

  async function handleRemove() {
    const who = mode === 'all' ? 'de toda la ronda' : `de ${leadersText(picked.leaders)}`
    if (
      !confirm(
        `¿Quitar ${photosText(toRemove)} ${who} en «${round.name}»? Esos afiliados quedan sin foto en esta ronda; ` +
          'las asignaciones no se tocan. Se guarda un respaldo antes.',
      )
    )
      return
    const specialCode = prompt('Ingresa el código de seguridad para continuar:')
    if (specialCode === null) return
    setRemoving(true)
    setResult('')
    try {
      const body = mode === 'all' ? { all: true } : { leaderCedulas: [...selected] }
      const { data } = await api.delete(`/affiliate-pedagogy/rounds/${round.id}/photos`, { data: { ...body, specialCode } })
      setResult(`✓ Se quitaron ${photosText(data.removed)}.`)
      setSelected(new Set())
      setGroups(null)
      setReload((n) => n + 1)
    } catch (err) {
      alert(err.response?.data?.message || 'No se pudieron quitar las fotos')
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Frame onClose={onClose}>
      {result && <p className="text-sm text-green-700 mb-2">{result}</p>}
      {total === 0 ? (
        <p className="text-sm text-gray-500">Esta ronda no tiene fotos.</p>
      ) : (
        <>
          <div
            className="flex text-xs rounded-full border border-gray-300 overflow-hidden w-fit mb-3"
            role="group"
            aria-label="Qué fotos quitar"
          >
            {[
              ['pick', 'Elegir coordinadores o líderes'],
              ['all', `Toda la ronda (${photosText(total)})`],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={`px-3 py-1.5 ${mode === id ? 'bg-red-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'all' ? (
            <p className="text-sm text-gray-700 mb-3">
              Se quitan las {photosText(total)} de la ronda, de {leadersText(groups.reduce((n, g) => n + g.leaders.length, 0))}.
            </p>
          ) : (
            <>
              {groups.length > 1 && (
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar coordinador o líder..."
                  aria-label="Buscar coordinador o líder"
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-2 bg-white focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              )}
              <div className="space-y-1.5 max-h-80 overflow-y-auto mb-3">
                {shown.length === 0 && <p className="text-sm text-gray-400">Nadie coincide</p>}
                {shown.map((g) => {
                  const key = g.coordinatorCedula ?? ''
                  const full = groups.find((x) => (x.coordinatorCedula ?? '') === key) ?? g
                  const state = groupState(full, selected)
                  const expanded = searching || open.has(key)
                  return (
                    <div key={key} className="border border-gray-200 rounded-lg bg-white">
                      <div className="flex items-center gap-2 px-3 py-2">
                        <TriCheckbox
                          state={state}
                          onChange={() => setSelected((s) => toggleGroup(full, s))}
                          label={`Todas las fotos de ${g.coordinatorName}`}
                          className="accent-red-600"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev)
                              if (next.has(key)) next.delete(key)
                              else next.add(key)
                              return next
                            })
                          }
                          aria-expanded={expanded}
                          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-gray-800 truncate">{g.coordinatorName}</span>
                            <span className="block text-xs text-gray-500">
                              {photosText(full.photos)} · {leadersText(full.leaders.length)}
                            </span>
                          </span>
                          <span className="text-gray-400 text-xs shrink-0">{expanded ? '▾' : '▸'}</span>
                        </button>
                      </div>
                      {expanded && (
                        <div className="border-t border-gray-100 py-1">
                          {g.leaders.map((l) => (
                            <label
                              key={l.leaderCedula}
                              className="flex items-center gap-2 pl-9 pr-3 py-1.5 hover:bg-gray-50 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={selected.has(l.leaderCedula)}
                                onChange={() => setSelected((s) => toggleLeader(l.leaderCedula, s))}
                                className="accent-red-600 w-4 h-4"
                              />
                              <span className="flex-1 min-w-0 text-sm text-gray-700 truncate">{l.leaderName}</span>
                              <span className="text-xs text-gray-500 shrink-0">{photosText(l.photos)}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="text-sm text-gray-700 sm:flex-1">
              {toRemove === 0 ? 'Marca a quién quitarle las fotos.' : `Se quitarían ${photosText(toRemove)}.`}
            </p>
            <button
              type="button"
              onClick={handleRemove}
              disabled={toRemove === 0 || removing}
              className="bg-red-600 text-white text-sm px-4 py-2 rounded hover:bg-red-700 disabled:opacity-50"
            >
              {removing ? 'Quitando...' : toRemove === 0 ? 'Quitar fotos' : `Quitar ${photosText(toRemove)}`}
            </button>
          </div>
        </>
      )}
    </Frame>
  )
}

function Frame({ onClose, children }) {
  return (
    <div className="mt-2 rounded-lg border border-red-200 bg-red-50/60 p-3">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <p className="text-sm font-semibold text-red-800">Quitar fotos de esta ronda</p>
          <p className="text-xs text-red-700">Pide el código de seguridad y se guarda un respaldo antes.</p>
        </div>
        <button type="button" onClick={onClose} className="text-xs text-gray-600 hover:underline shrink-0">
          Cerrar
        </button>
      </div>
      {children}
    </div>
  )
}

export default RoundPhotosRemover
