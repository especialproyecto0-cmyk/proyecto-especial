import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { TriCheckbox } from './ListControls.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { neighborhoodKey, similarNeighborhood } from '../utils/neighborhoods.js'
import { whenText } from '../utils/digitizers.js'

// Super Admin › Barrios: la lista con la que se escoge el barrio al digitar
// (una para todas las campañas). Arriba lo que escribieron y no estaba («Por
// revisar»): se deja, se corrige, se une con otro o se borra — y en esos tres
// se arreglan también las personas que lo tienen, en todas las campañas, con
// un respaldo antes. Abajo la lista completa. Ver
// backend-eve/src/neighborhoods/neighborhoods.service.ts.

const n = (v) => Number(v ?? 0).toLocaleString('es-CO')
const people = (v) => `${n(v)} ${v === 1 ? 'persona' : 'personas'}`
const ROLE = { admin: 'admin', digitador: 'digitador', pedagogo: 'pedagogo', supervisor: 'supervisor' }
const STEP = 50
const btn = 'h-8 px-3 rounded-full text-xs font-medium border whitespace-nowrap disabled:opacity-50'
const field = 'w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400'

// De dónde salió uno nuevo: "Ana Ruiz (digitador) · Campaña X · hoy 10:42"
function originText(item) {
  const who = item.createdByName || item.createdBy
  const parts = [
    item.source === 'existing'
      ? 'Ya estaba en la base'
      : item.source === 'excel'
        ? `Carga por Excel${who ? ` (${who})` : ''}`
        : who
          ? `${who}${ROLE[item.createdByRole] ? ` (${ROLE[item.createdByRole]})` : ''}`
          : null,
    item.campaignName,
    item.source !== 'existing' ? whenText(item.createdAt) : null,
  ]
  return parts.filter(Boolean).join(' · ')
}

// "Las 37 personas que lo tienen (todas de X) quedan" / "La 1 persona que lo tiene (de X) queda"
function holdersText(item) {
  const one = item.people === 1
  return { the: one ? 'La' : 'Las', has: one ? 'lo tiene' : 'lo tienen', stay: one ? 'queda' : 'quedan' }
}

// "todas de la Campaña X" / "en 3 campañas"
function whereText(item) {
  if (item.campaigns.length === 1) return item.people === 1 ? `de ${item.campaigns[0].name}` : `todas de ${item.campaigns[0].name}`
  return `en ${item.campaigns.length} campañas`
}

function PlatformNeighborhoods({ onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [view, setView] = useState('pending') // 'pending' | 'list'
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(STEP)
  // { kind: 'add'|'rename'|'merge'|'remove', item?, into? } o en bloque:
  // { kind: 'bulk-remove'|'bulk-merge', items } / { kind: 'bulk-suggested', pairs }
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(null)

  const load = useCallback(async () => {
    try {
      const res = await api.get('/platform/neighborhoods')
      setData(res.data)
      setError('')
    } catch {
      setError('No se pudo cargar la lista de barrios.')
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  async function done(text) {
    setDialog(null)
    setNotice(text)
    await load()
    onChanged?.()
  }

  async function approve(item) {
    setBusy(item.id)
    try {
      await api.post(`/platform/neighborhoods/${item.id}/approve`)
      await done(`«${item.name}» quedó en la lista.`)
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo.')
    } finally {
      setBusy(null)
    }
  }

  if (error) return <p className="text-sm text-red-700 bg-red-50 rounded-lg px-4 py-3">{error}</p>
  if (!data) return <p className="text-sm text-gray-500">Cargando…</p>

  const pending = data.items.filter((i) => i.status === 'new').sort((a, b) => b.people - a.people || b.createdAt.localeCompare(a.createdAt))
  const listed = data.items.filter((i) => i.status === 'ok')
  const q = neighborhoodKey(query)
  const found = q
    ? listed.filter((i) => neighborhoodKey(i.name).includes(q) || i.aliases.some((a) => neighborhoodKey(a).includes(q)))
    : listed

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-gray-800">Barrios</h2>
            <p className="text-sm text-gray-500">
              {view === 'pending'
                ? 'Lo que escribieron y no estaba en la lista. Ya se puede escoger; tú decides si se queda.'
                : 'La lista con la que se escoge el barrio en todas las campañas. Solo tú la cambias.'}
            </p>
          </div>
          <div role="tablist" aria-label="Barrios" className="inline-flex self-start rounded-full bg-gray-100 p-1">
            {[
              ['pending', `Por revisar (${n(pending.length)})`],
              ['list', `La lista (${n(listed.length)})`],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => {
                  setView(id)
                  setNotice('')
                }}
                className={`h-8 px-4 rounded-full text-sm font-medium ${view === id ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <p role="status" className="mt-3 rounded bg-green-50 text-green-800 text-sm px-3 py-2">
            {notice}
          </p>
        )}

        {view === 'pending' ? (
          pending.length === 0 ? (
            <p className="mt-4 text-sm text-gray-500 text-center py-6">No hay barrios nuevos por revisar.</p>
          ) : (
            <PendingView
              pending={pending}
              listed={listed}
              busy={busy}
              onApprove={approve}
              onDialog={setDialog}
              onDone={done}
              onNotice={setNotice}
            />
          )
        ) : (
          <>
            <div className="mt-4 flex flex-col sm:flex-row gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setLimit(STEP)
                }}
                placeholder="Buscar barrio"
                aria-label="Buscar barrio"
                className={`${field} sm:flex-1`}
              />
              <button
                type="button"
                onClick={() => setDialog({ kind: 'add' })}
                className="h-10 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700"
              >
                ＋ Agregar barrio
              </button>
            </div>
            {found.length === 0 ? (
              <p className="mt-4 text-sm text-gray-500 text-center py-6">Ningún barrio coincide.</p>
            ) : (
              <ul className="mt-3 border border-gray-200 rounded-lg divide-y divide-gray-100">
                {found.slice(0, limit).map((item) => (
                  <li key={item.id} className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="flex-1 min-w-[10rem]">
                      <p className="text-sm font-semibold text-gray-900 break-words">{item.name}</p>
                      {item.aliases.length > 0 && <p className="text-xs text-gray-500">Se corrige solo: {item.aliases.join(', ')}</p>}
                    </div>
                    <span className="text-xs text-gray-500">{people(item.people)}</span>
                    <span className="flex gap-3 text-sm">
                      <button type="button" onClick={() => setDialog({ kind: 'rename', item })} className="text-purple-700 hover:underline">
                        Cambiar nombre
                      </button>
                      <button type="button" onClick={() => setDialog({ kind: 'merge', item })} className="text-purple-700 hover:underline">
                        Unir con…
                      </button>
                      <button type="button" onClick={() => setDialog({ kind: 'remove', item })} className="text-red-700 hover:underline">
                        Quitar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {found.length > limit && (
              <button
                type="button"
                onClick={() => setLimit((x) => x + STEP)}
                className="w-full mt-3 py-2.5 rounded-lg border border-dashed border-gray-300 text-sm font-medium text-purple-700 hover:bg-purple-50"
              >
                Ver más (faltan {n(found.length - limit)})
              </button>
            )}
          </>
        )}
      </div>

      {dialog?.kind === 'add' && <AddDialog onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'rename' && <RenameDialog item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'merge' && (
        <MergeDialog item={dialog.item} into={dialog.into} options={listed} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'remove' && <RemoveDialog item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'bulk-remove' && <BulkRemoveDialog items={dialog.items} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'bulk-merge' && (
        <BulkMergeDialog items={dialog.items} options={listed} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'bulk-suggested' && <SuggestedDialog pairs={dialog.pairs} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  )
}

// «Por revisar» para cuando son cientos: filtros (con cuántos hay de cada
// uno), orden, de a 50 con «Ver más», casillas («Marcar los que se ven» marca
// todos los del filtro, no solo los que se pintan) y una barra para hacer en
// bloque: dejar, unir con uno, unir cada uno con su sugerencia o borrar. Al
// cambiar el filtro o la búsqueda se desmarca todo (lo marcado siempre se ve).
const FILTERS = [
  ['all', 'Todos'],
  ['suggested', '¿Es…? (con sugerencia)'],
  ['empty', 'Sin personas'],
  ['excel', 'Del Excel'],
  ['form', 'Digitados'],
  ['existing', 'Ya estaban'],
]
const SORTS = [
  ['people', 'Más personas primero'],
  ['recent', 'Más nuevos primero'],
  ['name', 'De la A a la Z'],
]
const NO_MARKS = new Set()

function PendingView({ pending, listed, busy, onApprove, onDialog, onDone, onNotice }) {
  const phone = useIsPhone()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('people')
  const [limit, setLimit] = useState(STEP)
  const [marks, setMarks] = useState({ key: '', ids: NO_MARKS })
  const [sheet, setSheet] = useState(null) // 'filters' | 'actions' (celular)
  const [working, setWorking] = useState(false)

  // A cuál de la lista se parece cada uno (para «¿Es…?»)
  const suggestion = useMemo(() => {
    const names = listed.map((i) => i.name)
    const byName = new Map(listed.map((i) => [i.name, i]))
    const out = new Map()
    for (const item of pending) {
      const like = similarNeighborhood(item.name, names)
      if (like) out.set(item.id, byName.get(like))
    }
    return out
  }, [pending, listed])

  const test = {
    all: () => true,
    suggested: (i) => suggestion.has(i.id),
    empty: (i) => i.people === 0,
    excel: (i) => i.source === 'excel',
    form: (i) => i.source === 'form',
    existing: (i) => i.source === 'existing',
  }
  const q = neighborhoodKey(query)
  const searched = q ? pending.filter((i) => neighborhoodKey(i.name).includes(q)) : pending
  const counts = Object.fromEntries(FILTERS.map(([id]) => [id, searched.filter(test[id]).length]))
  const order = {
    people: (a, b) => b.people - a.people || b.createdAt.localeCompare(a.createdAt),
    recent: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }),
  }
  const shown = searched.filter(test[filter]).sort(order[sort])

  const key = `${filter}|${q}`
  const marked = marks.key === key ? marks.ids : NO_MARKS
  const setMarked = (fn) => setMarks((m) => ({ key, ids: fn(m.key === key ? m.ids : NO_MARKS) }))
  const toggle = (id) =>
    setMarked((ids) => {
      const next = new Set(ids)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const selected = shown.filter((i) => marked.has(i.id))
  const allState = selected.length === 0 ? 'none' : selected.length === shown.length ? 'all' : 'some'
  const selectedPeople = selected.reduce((sum, i) => sum + i.people, 0)
  const withSuggestion = selected.filter((i) => suggestion.has(i.id))
  const activeFilters = (filter !== 'all' ? 1 : 0) + (sort !== 'people' ? 1 : 0)

  function changeFilter(next) {
    setFilter(next)
    setLimit(STEP)
  }

  async function approveMarked() {
    setSheet(null)
    setWorking(true)
    try {
      const { data } = await api.post('/platform/neighborhoods/bulk-approve', { ids: selected.map((i) => i.id) })
      setMarks({ key: '', ids: NO_MARKS })
      await onDone(`Listo: ${n(data.done)} ${data.done === 1 ? 'barrio quedó' : 'barrios quedaron'} en la lista.`)
    } catch (err) {
      onNotice(err.response?.data?.message ?? 'No se pudo.')
    } finally {
      setWorking(false)
    }
  }

  // Lo marcado se queda si cancela; lo que se une o se borra sale solo de la lista
  const bulk = (dialog) => {
    setSheet(null)
    onDialog(dialog)
  }
  const actions = [
    { id: 'approve', label: '✓ Dejar', run: approveMarked, tone: 'bg-green-600 border-green-600 text-white' },
    { id: 'merge', label: 'Unir con…', run: () => bulk({ kind: 'bulk-merge', items: selected }), tone: 'border-gray-300 text-gray-700' },
    {
      id: 'suggested',
      label: `Unir cada uno con su sugerencia${withSuggestion.length && withSuggestion.length !== selected.length ? ` (${n(withSuggestion.length)})` : ''}`,
      run: () => bulk({ kind: 'bulk-suggested', pairs: withSuggestion.map((i) => ({ item: i, into: suggestion.get(i.id) })) }),
      tone: 'bg-purple-600 border-purple-600 text-white',
      disabled: withSuggestion.length === 0,
    },
    { id: 'remove', label: 'Borrar', run: () => bulk({ kind: 'bulk-remove', items: selected }), tone: 'border-red-200 text-red-700' },
  ]

  const filterChips = (
    <div role="group" aria-label="Filtros" className="flex flex-wrap gap-2">
      {FILTERS.filter(([id]) => id === 'all' || id === filter || counts[id] > 0).map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={filter === id}
          onClick={() => changeFilter(id)}
          className={`h-8 px-3 rounded-full border text-sm whitespace-nowrap ${
            filter === id ? 'bg-purple-600 border-purple-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
          }`}
        >
          {label} <span className={filter === id ? 'text-white/75' : 'text-gray-400'}>{n(counts[id])}</span>
        </button>
      ))}
    </div>
  )
  const sortSelect = (
    <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Orden" className={`${field} sm:w-56`}>
      {SORTS.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  )

  return (
    <>
      <div className="mt-4 flex gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(STEP)
          }}
          placeholder="Buscar barrio"
          aria-label="Buscar barrio por revisar"
          className={`${field} flex-1 min-w-0`}
        />
        {phone ? (
          <button
            type="button"
            onClick={() => setSheet('filters')}
            className={`h-10 px-4 shrink-0 rounded-full border text-sm font-medium ${activeFilters ? 'border-purple-600 text-purple-700 bg-purple-50' : 'border-gray-300 text-gray-700'}`}
          >
            Filtros{activeFilters ? ` · ${activeFilters}` : ''}
          </button>
        ) : (
          sortSelect
        )}
      </div>
      {!phone && <div className="mt-3">{filterChips}</div>}

      {shown.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500 text-center py-6">Ninguno coincide.</p>
      ) : (
        <ul className="mt-3 border border-gray-200 rounded-lg divide-y divide-gray-100">
          <li className="px-3 sm:px-4 py-2.5 flex items-center gap-3 bg-gray-50">
            <TriCheckbox
              state={allState}
              onChange={() => setMarked(() => (allState === 'all' ? NO_MARKS : new Set(shown.map((i) => i.id))))}
              label={`Marcar los ${n(shown.length)} que se ven`}
            />
            <span className="flex-1 text-sm font-medium text-gray-700">
              Marcar {shown.length === 1 ? 'el que se ve' : `los ${n(shown.length)} que se ven`}
            </span>
            {shown.length > limit && (
              <span className="text-xs text-gray-500">
                mostrando {n(limit)} de {n(shown.length)}
              </span>
            )}
          </li>
          {shown.slice(0, limit).map((item) => {
            const like = suggestion.get(item.id)
            return (
              <li key={item.id} className="px-3 sm:px-4 py-3 flex gap-3">
                <input
                  type="checkbox"
                  checked={marked.has(item.id)}
                  onChange={() => toggle(item.id)}
                  aria-label={`Marcar ${item.name}`}
                  className="mt-0.5 w-4 h-4 shrink-0 accent-purple-600"
                />
                <div className="flex-1 min-w-0 flex flex-col md:flex-row md:items-start gap-2 md:gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 break-words">
                      {item.name}{' '}
                      <span className="ml-1 rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-700">nuevo</span>
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {originText(item)}
                      {originText(item) ? ' · ' : ''}
                      <b className="text-gray-800 whitespace-nowrap">{people(item.people)}</b>
                    </p>
                    {like && (
                      <p className="mt-1.5 inline-block rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">
                        ¿Es <b>{like.name}</b>?{' '}
                        <button
                          type="button"
                          onClick={() => onDialog({ kind: 'merge', item, into: like })}
                          className="ml-1 font-semibold text-purple-700 hover:underline"
                        >
                          Unir con {like.name}
                        </button>
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApprove(item)}
                      disabled={busy === item.id}
                      className={`${btn} bg-green-600 border-green-600 text-white`}
                    >
                      ✓ Dejar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDialog({ kind: 'rename', item })}
                      className={`${btn} border-gray-300 text-gray-700`}
                    >
                      Corregir
                    </button>
                    <button
                      type="button"
                      onClick={() => onDialog({ kind: 'merge', item })}
                      className={`${btn} border-gray-300 text-gray-700`}
                    >
                      Unir con…
                    </button>
                    <button
                      type="button"
                      onClick={() => onDialog({ kind: 'remove', item })}
                      className={`${btn} border-red-200 text-red-700`}
                    >
                      Borrar
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {shown.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((x) => x + STEP)}
          className="w-full mt-3 py-2.5 rounded-lg border border-dashed border-gray-300 text-sm font-medium text-purple-700 hover:bg-purple-50"
        >
          Ver más (faltan {n(shown.length - limit)})
        </button>
      )}

      {selected.length > 0 && (
        <div className="sticky bottom-0 z-10 mt-3 -mx-4 -mb-4 px-4 py-3 bg-white/95 backdrop-blur border-t border-gray-200 rounded-b-lg flex flex-wrap items-center gap-2">
          <p className="flex-1 min-w-[10rem] text-sm text-gray-800">
            <b>
              {n(selected.length)} {selected.length === 1 ? 'marcado' : 'marcados'}
            </b>{' '}
            · {people(selectedPeople)}
          </p>
          <button type="button" onClick={() => setMarks({ key: '', ids: NO_MARKS })} className="h-9 px-2 text-sm text-purple-700">
            Desmarcar
          </button>
          {phone ? (
            <button
              type="button"
              onClick={() => setSheet('actions')}
              disabled={working}
              className="h-9 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold disabled:opacity-50"
            >
              Acciones ▾
            </button>
          ) : (
            actions.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={a.run}
                disabled={working || a.disabled}
                className={`h-9 px-3 rounded-full border text-sm font-medium whitespace-nowrap disabled:opacity-40 ${a.tone}`}
              >
                {a.label}
              </button>
            ))
          )}
        </div>
      )}

      {sheet === 'filters' && (
        <Sheet title="Filtros" onClose={() => setSheet(null)}>
          <p className="text-sm text-gray-500 mt-2 mb-1.5">Mostrar</p>
          {filterChips}
          <p className="text-sm text-gray-500 mt-4 mb-1.5">Orden</p>
          {sortSelect}
          <button
            type="button"
            onClick={() => setSheet(null)}
            className="mt-5 w-full h-11 rounded-full bg-purple-600 text-white text-sm font-semibold"
          >
            Ver {n(shown.length)} {shown.length === 1 ? 'barrio' : 'barrios'}
          </button>
        </Sheet>
      )}
      {sheet === 'actions' && (
        <Sheet
          title={`${n(selected.length)} ${selected.length === 1 ? 'marcado' : 'marcados'}`}
          subtitle={people(selectedPeople)}
          onClose={() => setSheet(null)}
        >
          <div className="mt-3 grid gap-2">
            {actions.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={a.run}
                disabled={working || a.disabled}
                className={`h-11 rounded-full border text-sm font-semibold disabled:opacity-40 ${a.tone}`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  )
}

// «ASDF · XXX · N/A … y 32 más»
const someNames = (items, max = 6) =>
  `${items
    .slice(0, max)
    .map((i) => i.name)
    .join(' · ')}${items.length > max ? ` … y ${n(items.length - max)} más` : ''}`

function BulkRemoveDialog({ items, onClose, onDone }) {
  const { saving, error, run } = useSubmit(onDone)
  const total = items.reduce((sum, i) => sum + i.people, 0)
  return (
    <Sheet title={`¿Borrar ${n(items.length)} ${items.length === 1 ? 'barrio' : 'barrios'}?`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => api.post('/platform/neighborhoods/bulk-remove', { ids: items.map((i) => i.id) }),
            (d) =>
              `Listo: ${n(d.done)} ${d.done === 1 ? 'barrio salió' : 'barrios salieron'} de la lista${d.people ? ` y ${people(d.people)} quedaron sin barrio` : ''}.`,
          )
        }}
      >
        <p className="mt-2 text-sm text-gray-600">
          Salen de la lista.{' '}
          {total > 0 ? (
            <>
              <b className="text-gray-900">{people(total)}</b> {total === 1 ? 'queda' : 'quedan'} sin barrio. {backupNote}
            </>
          ) : (
            'Ninguno tiene personas.'
          )}
        </p>
        <p className="mt-2 text-xs text-gray-500 break-words">{someNames(items)}</p>
        {total > 0 && <p className="mt-2 text-xs text-gray-500">Si eran barrios de la lista mal escritos, mejor usa «Unir».</p>}
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label={`Borrar ${n(items.length)}`} danger />
      </form>
    </Sheet>
  )
}

function BulkMergeDialog({ items, options, onClose, onDone }) {
  const [into, setInto] = useState(null)
  const [query, setQuery] = useState('')
  const { saving, error, run } = useSubmit(onDone)
  const q = neighborhoodKey(query)
  const ids = new Set(items.map((i) => i.id))
  const choices = options.filter((o) => !ids.has(o.id) && (!q || neighborhoodKey(o.name).includes(q))).slice(0, 8)
  const total = items.reduce((sum, i) => sum + i.people, 0)
  return (
    <Sheet
      title={`Unir ${n(items.length)} ${items.length === 1 ? 'barrio' : 'barrios'} con…`}
      subtitle={someNames(items, 4)}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (into)
            run(
              () => api.post('/platform/neighborhoods/bulk-merge', { pairs: items.map((i) => ({ id: i.id, into: into.id })) }),
              (d) =>
                `Listo: ${n(d.done)} ${d.done === 1 ? 'barrio quedó unido' : 'barrios quedaron unidos'} con «${into.name}»${d.people ? ` (${people(d.people)})` : ''}.`,
            )
        }}
      >
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar el barrio bueno"
          aria-label="Buscar el barrio bueno"
          className={`${field} mt-2`}
        />
        <ul role="listbox" aria-label="Barrios de la lista" className="mt-2 border border-gray-200 rounded-lg divide-y divide-gray-100">
          {choices.map((o) => (
            <li
              key={o.id}
              role="option"
              aria-selected={into?.id === o.id}
              onClick={() => setInto(o)}
              className={`px-3 py-2 text-sm cursor-pointer ${into?.id === o.id ? 'bg-purple-50 font-semibold text-purple-800' : 'text-gray-800 hover:bg-gray-50'}`}
            >
              {o.name}
            </li>
          ))}
          {choices.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">Ninguno coincide.</li>}
        </ul>
        {into && (
          <p className="mt-3 text-sm text-gray-600">
            {total > 0 ? (
              <>
                <b className="text-gray-900">{people(total)}</b> {total === 1 ? 'queda' : 'quedan'} con{' '}
                <b className="text-gray-900">{into.name}</b>, y{' '}
              </>
            ) : null}
            {items.length === 1 ? 'ese nombre sale' : 'esos nombres salen'} de la lista y se{' '}
            {items.length === 1 ? 'corrige solo' : 'corrigen solos'} de aquí en adelante.{total > 0 ? ` ${backupNote}` : ''}
          </p>
        )}
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label={`Unir ${n(items.length)}`} disabled={!into} />
      </form>
    </Sheet>
  )
}

// «Unir cada uno con su sugerencia»: se ven las parejas y se quitan las que no son
function SuggestedDialog({ pairs, onClose, onDone }) {
  const [off, setOff] = useState(() => new Set())
  const { saving, error, run } = useSubmit(onDone)
  const chosen = pairs.filter((p) => !off.has(p.item.id))
  const total = chosen.reduce((sum, p) => sum + p.item.people, 0)
  const flip = (id) =>
    setOff((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <Sheet title={`¿Unir ${n(pairs.length)} ${pairs.length === 1 ? 'barrio' : 'barrios'} con su sugerencia?`} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => api.post('/platform/neighborhoods/bulk-merge', { pairs: chosen.map((p) => ({ id: p.item.id, into: p.into.id })) }),
            (d) =>
              `Listo: ${n(d.done)} ${d.done === 1 ? 'barrio quedó unido' : 'barrios quedaron unidos'} con su sugerencia${d.people ? ` (${people(d.people)})` : ''}.`,
          )
        }}
      >
        <ul className="mt-2 max-h-72 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
          {pairs.map((p) => (
            <li key={p.item.id}>
              <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={!off.has(p.item.id)}
                  onChange={() => flip(p.item.id)}
                  className="w-4 h-4 accent-purple-600"
                />
                <span className={`flex-1 min-w-0 break-words ${off.has(p.item.id) ? 'text-gray-400' : 'text-gray-800'}`}>
                  {p.item.name} → <b>{p.into.name}</b>
                </span>
                <span className="text-xs text-gray-500">{n(p.item.people)}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-gray-600">
          Quítale la casilla a los que no son.{' '}
          {total > 0 && (
            <>
              <b className="text-gray-900">{people(total)}</b> {total === 1 ? 'queda' : 'quedan'} con el barrio bueno, y{' '}
            </>
          )}
          esos nombres se corrigen solos de aquí en adelante.{total > 0 ? ` ${backupNote}` : ''}
        </p>
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label={`Unir ${n(chosen.length)}`} disabled={chosen.length === 0} />
      </form>
    </Sheet>
  )
}

// Los botones de abajo de cada ventana
function Actions({ onClose, saving, label, danger = false, disabled = false }) {
  return (
    <div className="mt-4 flex gap-2">
      <button type="button" onClick={onClose} className="flex-1 h-11 rounded-full border border-gray-300 text-sm font-medium text-gray-700">
        Cancelar
      </button>
      <button
        type="submit"
        disabled={saving || disabled}
        className={`flex-1 h-11 rounded-full text-white text-sm font-semibold disabled:opacity-50 ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-purple-600 hover:bg-purple-700'}`}
      >
        {saving ? 'Un momento…' : label}
      </button>
    </div>
  )
}

// Enviar a la API, con el error en la misma ventana
function useSubmit(onDone) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function run(request, doneText) {
    setSaving(true)
    setError('')
    try {
      const res = await request()
      await onDone(doneText(res.data))
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }
  return { saving, error, run }
}

const ErrorText = ({ error }) =>
  error ? (
    <p role="alert" className="mt-2 text-sm text-red-700">
      {error}
    </p>
  ) : null

const backupNote = 'Antes se guarda un respaldo.'

function AddDialog({ onClose, onDone }) {
  const [name, setName] = useState('')
  const { saving, error, run } = useSubmit(onDone)
  return (
    <Sheet title="Agregar barrio" subtitle="Queda en la lista de todas las campañas." onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => api.post('/platform/neighborhoods', { name }),
            (d) => `«${d.name}» quedó en la lista.`,
          )
        }}
      >
        <label className="block text-sm text-gray-600 mt-2">
          Nombre
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
        </label>
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label="Agregar" disabled={!neighborhoodKey(name)} />
      </form>
    </Sheet>
  )
}

function RenameDialog({ item, onClose, onDone }) {
  const [name, setName] = useState(item.name)
  const { saving, error, run } = useSubmit(onDone)
  return (
    <Sheet title={`Corregir «${item.name}»`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => api.patch(`/platform/neighborhoods/${item.id}`, { name }),
            (d) => `Listo: ahora es «${d.name}»${d.people ? ` (${people(d.people)})` : ''}.`,
          )
        }}
      >
        <label className="block text-sm text-gray-600 mt-2">
          Nombre correcto
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
        </label>
        <p className="mt-3 text-sm text-gray-600">
          {item.people > 0 ? (
            <>
              {holdersText(item).the} <b className="text-gray-900">{people(item.people)}</b> que {holdersText(item).has} ({whereText(item)}){' '}
              {holdersText(item).stay} con el nombre nuevo.{' '}
            </>
          ) : null}
          Si alguien vuelve a escribir «{item.name}», se guarda el nuevo.{item.people > 0 ? ` ${backupNote}` : ''}
        </p>
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label="Guardar" disabled={!neighborhoodKey(name)} />
      </form>
    </Sheet>
  )
}

function MergeDialog({ item, into: initial, options, onClose, onDone }) {
  const [into, setInto] = useState(initial ?? null)
  const [query, setQuery] = useState('')
  const { saving, error, run } = useSubmit(onDone)
  const q = neighborhoodKey(query)
  const choices = options.filter((o) => o.id !== item.id && (!q || neighborhoodKey(o.name).includes(q))).slice(0, 8)
  return (
    <Sheet title={into ? `¿Unir «${item.name}» con «${into.name}»?` : `Unir «${item.name}» con…`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (into)
            run(
              () => api.post(`/platform/neighborhoods/${item.id}/merge`, { into: into.id }),
              (d) => `Listo: «${item.name}» quedó unido con «${d.name}»${d.people ? ` (${people(d.people)})` : ''}.`,
            )
        }}
      >
        {!initial && (
          <>
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar el barrio bueno"
              aria-label="Buscar el barrio bueno"
              className={`${field} mt-2`}
            />
            <ul role="listbox" aria-label="Barrios de la lista" className="mt-2 border border-gray-200 rounded-lg divide-y divide-gray-100">
              {choices.map((o) => (
                <li
                  key={o.id}
                  role="option"
                  aria-selected={into?.id === o.id}
                  onClick={() => setInto(o)}
                  className={`px-3 py-2 text-sm cursor-pointer ${into?.id === o.id ? 'bg-purple-50 font-semibold text-purple-800' : 'text-gray-800 hover:bg-gray-50'}`}
                >
                  {o.name}
                </li>
              ))}
              {choices.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">Ninguno coincide.</li>}
            </ul>
          </>
        )}
        {into && (
          <p className="mt-3 text-sm text-gray-600">
            {item.people > 0 ? (
              <>
                {holdersText(item).the} <b className="text-gray-900">{people(item.people)}</b> que {holdersText(item).has} (
                {whereText(item)}) {holdersText(item).stay} con <b className="text-gray-900">{into.name}</b>, y «{item.name}» sale de la
                lista.{' '}
              </>
            ) : (
              <>«{item.name}» sale de la lista. </>
            )}
            Si alguien lo vuelve a escribir, se guarda «{into.name}».{item.people > 0 ? ` ${backupNote}` : ''}
          </p>
        )}
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label="Unir" disabled={!into} />
      </form>
    </Sheet>
  )
}

function RemoveDialog({ item, onClose, onDone }) {
  const { saving, error, run } = useSubmit(onDone)
  const isNew = item.status === 'new'
  return (
    <Sheet title={`¿${isNew ? 'Borrar' : 'Quitar'} «${item.name}»?`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(
            () => api.delete(`/platform/neighborhoods/${item.id}`),
            (d) => `Listo: «${item.name}» salió de la lista${d.people ? ` y ${people(d.people)} quedaron sin barrio` : ''}.`,
          )
        }}
      >
        <p className="mt-2 text-sm text-gray-600">
          Sale de la lista
          {item.people > 0 ? (
            <>
              {' '}
              y {item.people === 1 ? 'la' : 'las'} <b className="text-gray-900">{people(item.people)}</b> que lo{' '}
              {item.people === 1 ? 'tiene' : 'tienen'} ({whereText(item)}) {item.people === 1 ? 'queda' : 'quedan'} sin barrio. {backupNote}
            </>
          ) : (
            '.'
          )}
        </p>
        {item.people > 0 && <p className="mt-2 text-xs text-gray-500">Si era otro de la lista mal escrito, mejor usa «Unir con…».</p>}
        <ErrorText error={error} />
        <Actions onClose={onClose} saving={saving} label={isNew ? 'Borrar' : 'Quitar'} danger />
      </form>
    </Sheet>
  )
}

export default PlatformNeighborhoods
