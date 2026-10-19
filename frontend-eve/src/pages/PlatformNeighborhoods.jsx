import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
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
  const [dialog, setDialog] = useState(null) // { kind: 'add'|'rename'|'merge'|'remove', item?, into? }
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
  const listedNames = listed.map((i) => i.name)
  const q = neighborhoodKey(query)
  const found = q
    ? listed.filter((i) => neighborhoodKey(i.name).includes(q) || i.aliases.some((a) => neighborhoodKey(a).includes(q)))
    : listed
  const byName = new Map(listed.map((i) => [i.name, i]))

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
            <ul className="mt-4 border border-gray-200 rounded-lg divide-y divide-gray-100">
              {pending.map((item) => {
                const like = similarNeighborhood(item.name, listedNames)
                return (
                  <li key={item.id} className="px-3 sm:px-4 py-3 flex flex-col md:flex-row md:items-start gap-2 md:gap-3">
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
                          ¿Es <b>{like}</b>?{' '}
                          <button
                            type="button"
                            onClick={() => setDialog({ kind: 'merge', item, into: byName.get(like) })}
                            className="ml-1 font-semibold text-purple-700 hover:underline"
                          >
                            Unir con {like}
                          </button>
                        </p>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => approve(item)}
                        disabled={busy === item.id}
                        className={`${btn} bg-green-600 border-green-600 text-white`}
                      >
                        ✓ Dejar
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: 'rename', item })}
                        className={`${btn} border-gray-300 text-gray-700`}
                      >
                        Corregir
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: 'merge', item })}
                        className={`${btn} border-gray-300 text-gray-700`}
                      >
                        Unir con…
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: 'remove', item })}
                        className={`${btn} border-red-200 text-red-700`}
                      >
                        Borrar
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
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
    </div>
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
