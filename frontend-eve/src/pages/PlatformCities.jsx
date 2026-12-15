import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import CityField from './CityField.jsx'
import useConfirm from '../hooks/useConfirm.jsx'
import { officialMunicipality, setAddedMunicipalities } from '../utils/municipalities.js'

// Super Admin › Barrios y ciudades › Ciudades. La lista de municipios es fija
// y solo tú le agregas ciudades (nadie más: ni en pantallas, ni por Excel, ni
// sin señal). Aquí:
// - «Por revisar»: lo escrito que no es de la lista, en todas las campañas (lo
//   de antes, o lo poco que se cuela). «Corregir a…» las pasa todas, en todas
//   las campañas, con un respaldo antes; las que son la misma ciudad escrita
//   distinto («BOGOTA» → BOGOTÁ) se corrigen todas con un botón.
// - «Agregadas por ti»: las que agregaste (un municipio nuevo, o un lugar que
//   no está en la lista oficial). Ver backend-eve/src/cities/cities.service.ts.

const STEP = 50
const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const peopleText = (count) => `${n(count)} ${count === 1 ? 'persona' : 'personas'}`
const btn = 'h-8 px-3 rounded-full text-xs font-medium border whitespace-nowrap disabled:opacity-50'
const field = 'w-full border border-gray-300 rounded px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400'
const BACKUP = 'Antes se guarda un respaldo de cada campaña que cambia.'

// «todas de Campaña X» / «30 en Campaña X · 7 en Campaña Y»
function whereText(item) {
  if (item.campaigns.length === 1) return item.people === 1 ? `de ${item.campaigns[0].name}` : `todas de ${item.campaigns[0].name}`
  const shown = item.campaigns.slice(0, 3).map((c) => `${n(c.people)} en ${c.name}`)
  return `${shown.join(' · ')}${item.campaigns.length > 3 ? ` · y ${n(item.campaigns.length - 3)} campañas más` : ''}`
}

export default function PlatformCities({ onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [view, setView] = useState('pending') // 'pending' | 'added'
  const [shown, setShown] = useState(STEP)
  const [editing, setEditing] = useState(null)
  const [other, setOther] = useState('')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  const fetchData = useCallback(
    () =>
      api.get('/platform/cities').then(
        (res) => {
          // Las agregadas también cuentan aquí (al escoger «Otra ciudad»)
          setAddedMunicipalities(res.data.added.map((a) => a.name))
          setData(res.data)
          setError('')
        },
        (err) => setError(err.response?.data?.message || 'No se pudo revisar las ciudades. Revisa la conexión.'),
      ),
    [],
  )

  useEffect(() => {
    fetchData()
  }, [fetchData])

  async function changed(text = '') {
    setEditing(null)
    setOther('')
    setNotice(text)
    await fetchData()
    onChanged?.()
  }

  async function fix(item, to) {
    const done = await confirm({
      title: to ? `¿Corregir «${item.value}» a ${to}?` : `¿Dejar sin ciudad a quienes tienen «${item.value}»?`,
      message: `${peopleText(item.people)} (${whereText(item)}) ${item.people === 1 ? 'queda' : 'quedan'} ${to ? `con ${to}` : 'sin ciudad; lo demás de cada persona no cambia'}. ${BACKUP}`,
      confirmLabel: to ? `Corregir a ${to}` : 'Dejar sin ciudad',
      danger: !to,
      action: () => api.post('/platform/cities/fix', { from: item.value, to: to ?? null }).then((r) => r.data),
      busyLabel: 'Corrigiendo…',
      done: (res) => `Listo: ${peopleText(res.updated)} ${to ? `con ${to}` : 'sin ciudad'}.`,
    })
    if (done) await changed()
  }

  // known: { cities, people, examples } de todas las por revisar (no solo las que se muestran)
  async function fixKnown(known) {
    const examples = known.examples.map((item) => `${item.value} → ${item.suggestion}`).join(', ')
    const done = await confirm({
      title: '¿Corregir las que son la misma ciudad escrita distinto?',
      message: `${known.cities === 1 ? 'Una ciudad' : `${n(known.cities)} ciudades`} (${examples}${known.cities > known.examples.length ? '…' : ''}), ${peopleText(known.people)} en total. ${BACKUP}`,
      confirmLabel: 'Corregirlas todas',
      action: () => api.post('/platform/cities/fix-known').then((r) => r.data),
      busyLabel: 'Corrigiendo…',
      done: (res) => `Listo: ${peopleText(res.updated)} quedaron con su ciudad bien escrita.`,
    })
    if (done) await changed()
  }

  async function addToList(item) {
    const done = await confirm({
      title: `¿Agregar «${item.value}» a la lista de ciudades?`,
      message: `Queda en la lista de todas las campañas y desde ya se puede escoger. ${item.people === 1 ? 'La persona que la tiene queda' : `Las ${peopleText(item.people)} que la tienen quedan`} con una ciudad de la lista. Agrégala solo si de verdad es una ciudad.`,
      confirmLabel: 'Agregar a la lista',
      action: () => api.post('/platform/cities', { name: item.value }).then((r) => r.data),
      busyLabel: 'Agregando…',
      done: (res) => `«${res.name}» quedó en la lista.`,
    })
    if (done) await changed()
  }

  async function removeAdded(city) {
    const done = await confirm({
      title: `¿Quitar «${city.name}» de la lista?`,
      message: city.people
        ? `${peopleText(city.people)} la ${city.people === 1 ? 'tiene' : 'tienen'}: no cambia${city.people === 1 ? '' : 'n'}, y queda en «Por revisar» para corregirla.`
        : 'Nadie la tiene. Ya no se podrá escoger.',
      confirmLabel: 'Quitar',
      danger: true,
      action: () => api.delete(`/platform/cities/${city.id}`).then((r) => r.data),
      busyLabel: 'Quitando…',
      done: (res) => `«${res.removed}» ya no está en la lista.`,
    })
    if (done) await changed()
  }

  if (error && !data)
    return (
      <p className="text-sm text-red-700 bg-red-50 rounded-lg px-4 py-3">
        {error}{' '}
        <button type="button" onClick={fetchData} className="underline font-medium">
          Volver a intentar
        </button>
      </p>
    )
  if (!data) return <p className="text-sm text-gray-500">Revisando las ciudades de todas las campañas…</p>

  // El servidor manda las de más personas (items) y cuenta todas (total); «known» resume las escritas distinto de todas
  const { items, added } = data
  const total = data.total ?? items.length
  const known = data.known ?? { cities: 0, people: 0, examples: [] }
  const otherCity = officialMunicipality(other)

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-gray-800">Ciudades</h2>
            <p className="text-sm text-gray-500">
              {view === 'pending'
                ? 'Lo escrito que no es una ciudad de la lista, en todas las campañas. Se corrige en todas a la vez.'
                : 'La lista de municipios de Colombia es fija; solo tú le agregas ciudades.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <div role="tablist" aria-label="Ciudades" className="inline-flex rounded-full bg-gray-100 p-1">
              {[
                ['pending', `Por revisar (${n(total)})`],
                ['added', `Agregadas por ti (${n(added.length)})`],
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
                  className={`h-8 px-4 rounded-full text-sm font-medium whitespace-nowrap ${view === id ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-800'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="h-10 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 whitespace-nowrap"
            >
              ＋ Agregar ciudad
            </button>
          </div>
        </div>

        {notice && (
          <p role="status" className="mt-3 rounded bg-green-50 text-green-800 text-sm px-3 py-2">
            {notice}
          </p>
        )}
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

        {view === 'pending' ? (
          total === 0 ? (
            <p className="mt-4 text-sm text-green-700 text-center py-6">✓ Todas las ciudades de todas las campañas están en la lista.</p>
          ) : (
            <>
              {known.cities > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded border border-purple-200 bg-purple-50 px-3 py-2">
                  <p className="flex-1 min-w-[14rem] text-xs text-purple-900">
                    {known.cities === 1
                      ? 'Una es la misma ciudad escrita distinto'
                      : `${n(known.cities)} son la misma ciudad escrita distinto`}{' '}
                    (ej. {known.examples[0]?.value} → {known.examples[0]?.suggestion}).
                  </p>
                  <button
                    type="button"
                    onClick={() => fixKnown(known)}
                    className="text-sm bg-purple-600 text-white px-3 py-1.5 rounded-md font-medium hover:bg-purple-700"
                  >
                    Corregirlas todas · {peopleText(known.people)}
                  </button>
                </div>
              )}
              <ul className="mt-3 border border-gray-200 rounded-lg divide-y divide-gray-100">
                {items.slice(0, shown).map((item) => (
                  <li key={item.value} className="px-3 sm:px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="flex-1 min-w-[12rem]">
                        <p className="text-sm font-semibold text-gray-900 break-words">{item.value}</p>
                        <p className="text-xs text-gray-500">
                          {peopleText(item.people)} · {whereText(item)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.suggestion && (
                          <button
                            type="button"
                            onClick={() => fix(item, item.suggestion)}
                            className={`${btn} border-purple-600 bg-purple-600 text-white hover:bg-purple-700`}
                          >
                            Corregir a {item.suggestion}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(editing === item.value ? null : item.value)
                            setOther('')
                          }}
                          className={`${btn} border-gray-300 text-gray-700 hover:bg-gray-50`}
                        >
                          {item.suggestion ? 'Otra ciudad' : 'Escoger la ciudad'}
                        </button>
                        <button
                          type="button"
                          onClick={() => fix(item, null)}
                          className={`${btn} border-red-200 text-red-700 hover:bg-red-50`}
                        >
                          Dejar sin ciudad
                        </button>
                        {!item.known && (
                          <button
                            type="button"
                            onClick={() => addToList(item)}
                            className="text-xs font-medium text-purple-700 hover:underline px-1"
                          >
                            Agregar a la lista
                          </button>
                        )}
                      </div>
                    </div>
                    {editing === item.value && (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[14rem]">
                          <CityField value={other} onChange={setOther} label="Corregir a" className="" />
                        </div>
                        <button
                          type="button"
                          disabled={!otherCity}
                          onClick={() => fix(item, otherCity)}
                          className="h-10 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50"
                        >
                          Corregir
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {items.length > shown && (
                <button
                  type="button"
                  onClick={() => setShown((s) => s + STEP)}
                  className="w-full mt-3 py-2.5 rounded-lg border border-dashed border-gray-300 text-sm font-medium text-purple-700 hover:bg-purple-50"
                >
                  Ver más (faltan {n(items.length - shown)})
                </button>
              )}
              {items.length <= shown && total > items.length && (
                <p className="mt-3 text-xs text-gray-500 text-center">
                  Se muestran las {n(items.length)} con más personas de {n(total)}. Cuando corrijas estas, salen las siguientes.
                </p>
              )}
            </>
          )
        ) : added.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500 text-center py-6">
            No has agregado ninguna. Solo hace falta si se crea un municipio nuevo o quieres contar un lugar que no está en la lista
            oficial.
          </p>
        ) : (
          <ul className="mt-4 border border-gray-200 rounded-lg divide-y divide-gray-100">
            {added.map((city) => (
              <li key={city.id} className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex-1 min-w-[10rem]">
                  <p className="text-sm font-semibold text-gray-900 break-words">{city.name}</p>
                  <p className="text-xs text-gray-500">
                    {peopleText(city.people)}
                    {city.createdBy ? ` · la agregó ${city.createdBy}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => removeAdded(city)} className="text-sm text-red-700 hover:underline">
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {adding && (
        <AddCityDialog
          onClose={() => setAdding(false)}
          onDone={async (text) => {
            setAdding(false)
            setView('added')
            await changed(text)
          }}
        />
      )}
    </div>
  )
}

function AddCityDialog({ onClose, onDone }) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const already = name.trim() ? officialMunicipality(name) : null
  return (
    <Sheet title="Agregar ciudad" subtitle="Queda en la lista de todas las campañas y desde ya se puede escoger." onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setSaving(true)
          setError('')
          try {
            const res = await api.post('/platform/cities', { name })
            await onDone(`«${res.data.name}» quedó en la lista.`)
          } catch (err) {
            setError(err.response?.data?.message ?? 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
            setSaving(false)
          }
        }}
      >
        <p className="text-sm text-gray-600 mt-1">Solo si no está en la lista oficial de municipios (por ejemplo, un municipio nuevo).</p>
        <label className="block text-sm text-gray-600 mt-3">
          Nombre
          <input autoFocus value={name} onChange={(e) => setName(e.target.value.toUpperCase())} className={`${field} mt-1`} />
        </label>
        {already && <p className="mt-2 text-sm text-amber-700">Ya está en la lista como «{already}».</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full border border-gray-300 text-sm font-medium text-gray-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim() || !!already}
            className="flex-1 h-11 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50"
          >
            {saving ? 'Un momento…' : 'Agregar'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
