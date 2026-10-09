import { useMemo, useState } from 'react'
import { fullName } from '../utils/pedagogyUtils.js'
import { normalizeText } from '../utils/campaignTotals.js'

// Selectores para asignar en bloque (Pedagogía de Líderes y Llamadas): varios
// líderes de cualquier coordinador, o varios coordinadores completos.

const matches = (query, ...texts) => texts.some((t) => normalizeText(t ?? '').includes(query))

// Varios líderes, de cualquier coordinador: se buscan por nombre, cédula o
// coordinador y se van sumando. unavailable: { cédula: motivo } — salen en la
// búsqueda pero no se pueden elegir (ej. "ya lo tiene").
export function MultiLeaderPicker({ leaders, value, onChange, unavailable = {} }) {
  const [search, setSearch] = useState('')
  const query = normalizeText(search.trim())
  const chosen = useMemo(() => new Set(value), [value])
  const byCedula = useMemo(() => new Map(leaders.map((l) => [l.personCedula, l])), [leaders])

  const results = useMemo(() => {
    if (query === '') return []
    return leaders
      .filter((l) => !chosen.has(l.personCedula))
      .filter((l) => matches(query, fullName(l.person), l.personCedula, fullName(l.coordinator?.person)))
      .slice(0, 30)
  }, [leaders, query, chosen])
  const addable = results.filter((l) => !unavailable[l.personCedula])

  const add = (cedulas) => onChange([...value, ...cedulas.filter((c) => !chosen.has(c))])
  const remove = (cedula) => onChange(value.filter((c) => c !== cedula))

  return (
    <div>
      <input
        type="text"
        placeholder="Buscar líder por nombre, cédula o coordinador..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      {query !== '' && (
        <div className="mt-1 border border-gray-200 rounded">
          {addable.length > 1 && (
            <button
              onClick={() => add(addable.map((l) => l.personCedula))}
              className="w-full text-left px-3 py-1.5 text-xs text-purple-700 bg-purple-50 hover:bg-purple-100 border-b border-gray-200"
            >
              + Agregar los {addable.length} que salen
            </button>
          )}
          <div className="max-h-56 overflow-y-auto divide-y divide-gray-100">
            {results.length === 0 ? (
              <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
            ) : (
              results.map((l) =>
                unavailable[l.personCedula] ? (
                  <p key={l.personCedula} className="px-3 py-1.5 text-sm text-gray-400">
                    {fullName(l.person)} — CC {l.personCedula} <span className="text-xs">({unavailable[l.personCedula]})</span>
                  </p>
                ) : (
                  <button
                    key={l.personCedula}
                    onClick={() => add([l.personCedula])}
                    className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-50"
                  >
                    <span className="text-purple-600 mr-1">+</span>
                    {fullName(l.person)} — CC {l.personCedula}
                    <span className="block text-xs text-gray-400">Coordinador: {fullName(l.coordinator?.person)}</span>
                  </button>
                ),
              )
            )}
          </div>
        </div>
      )}
      {value.length > 0 && (
        <div className="mt-2">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs text-gray-500">{value.length} líder(es) elegido(s)</p>
            <button onClick={() => onChange([])} className="text-xs text-gray-400 hover:underline">
              Quitar todos
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
            {value.map((cedula) => {
              const l = byCedula.get(cedula)
              return (
                <span key={cedula} className="flex items-center gap-1 text-xs bg-purple-50 text-purple-700 px-2 py-1 rounded-full">
                  {l ? fullName(l.person) : cedula}
                  <button onClick={() => remove(cedula)} className="text-purple-400 hover:text-purple-700 px-1" aria-label="Quitar">
                    ×
                  </button>
                </span>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// Varios coordinadores completos a la vez: lista con casillas y buscador.
// coordinators: [{ cedula, name, detail? }]. unavailable: { cédula: motivo }.
export function MultiCoordinatorPicker({ coordinators, value, onChange, unavailable = {} }) {
  const [search, setSearch] = useState('')
  const query = normalizeText(search.trim())
  const chosen = useMemo(() => new Set(value), [value])
  const shown = useMemo(
    () => (query === '' ? coordinators : coordinators.filter((c) => matches(query, c.name, c.cedula))),
    [coordinators, query],
  )
  const selectable = shown.filter((c) => !unavailable[c.cedula])
  const allShownChosen = selectable.length > 0 && selectable.every((c) => chosen.has(c.cedula))

  const toggle = (cedula) => onChange(chosen.has(cedula) ? value.filter((c) => c !== cedula) : [...value, cedula])
  const toggleShown = () => {
    const shownSet = new Set(selectable.map((c) => c.cedula))
    onChange(
      allShownChosen ? value.filter((c) => !shownSet.has(c)) : [...value, ...selectable.map((c) => c.cedula).filter((c) => !chosen.has(c))],
    )
  }

  return (
    <div>
      <input
        type="text"
        placeholder="Buscar coordinador..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
      />
      <div className="flex items-center justify-between mt-2 mb-1">
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={allShownChosen} onChange={toggleShown} disabled={selectable.length === 0} className="h-4 w-4" />
          Marcar {query === '' ? 'todos' : 'los que salen'} ({selectable.length})
        </label>
        <span className="text-xs text-gray-500">{value.length} elegido(s)</span>
      </div>
      <div className="max-h-64 overflow-y-auto border border-gray-200 rounded divide-y divide-gray-100">
        {shown.length === 0 ? (
          <p className="text-sm text-gray-400 px-3 py-2">Nadie coincide</p>
        ) : (
          shown.map((c) => (
            <label
              key={c.cedula}
              className={`flex items-center gap-2 px-3 py-1.5 text-sm ${unavailable[c.cedula] ? 'text-gray-400' : 'hover:bg-gray-50 cursor-pointer'}`}
            >
              <input
                type="checkbox"
                checked={chosen.has(c.cedula)}
                disabled={!!unavailable[c.cedula]}
                onChange={() => toggle(c.cedula)}
                className="h-4 w-4 shrink-0"
              />
              <span className="min-w-0">
                {c.name}
                {(unavailable[c.cedula] || c.detail) && (
                  <span className="block text-xs text-gray-400">{unavailable[c.cedula] ?? c.detail}</span>
                )}
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  )
}
