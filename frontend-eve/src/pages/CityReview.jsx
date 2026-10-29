import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import CityField from './CityField.jsx'
import { officialMunicipality } from '../utils/municipalities.js'

// «Ciudades por revisar» (Configuración): las ciudades escritas que no son de
// la lista de municipios (llegan de cargas por Excel, de antes de que el
// campo Ciudad solo aceptara la lista, o de algo guardado sin señal con una
// versión vieja). Cada una con cuántas personas la tienen y «Corregir a…»,
// que las pasa todas de una vez. Las que son la misma ciudad escrita distinto
// («BOGOTA» → BOGOTÁ) se corrigen todas con un botón. Ver PeopleService.cityReview.
const STEP = 50
const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const peopleText = (count) => `${n(count)} ${count === 1 ? 'persona' : 'personas'}`

export default function CityReview() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(STEP)
  const [editing, setEditing] = useState(null)
  const [other, setOther] = useState('')
  const [confirm, confirmDialog] = useConfirm()

  const fetchItems = () =>
    api.get('/people/cities').then(
      (res) => {
        setError('')
        setItems(res.data)
      },
      (err) => setError(err.response?.data?.message || 'No se pudo revisar las ciudades. Revisa la conexión.'),
    )
  const load = () => {
    setError('')
    fetchItems()
  }

  useEffect(() => {
    fetchItems()
  }, [])

  async function fix(item, to) {
    const done = await confirm({
      title: to ? `¿Corregir «${item.value}» a ${to}?` : `¿Dejar sin ciudad a quienes tienen «${item.value}»?`,
      message: to
        ? `${peopleText(item.people)} con «${item.value}» ${item.people === 1 ? 'queda' : 'quedan'} con ${to}.`
        : `${peopleText(item.people)} con «${item.value}» ${item.people === 1 ? 'queda' : 'quedan'} sin ciudad. Lo demás de cada persona no cambia.`,
      confirmLabel: to ? `Corregir a ${to}` : 'Dejar sin ciudad',
      danger: !to,
      action: () => api.post('/people/cities/fix', { from: item.value, to: to ?? null }).then((r) => r.data),
      busyLabel: 'Corrigiendo…',
      done: (data) => `Listo: ${peopleText(data.updated)} ${to ? `con ${to}` : 'sin ciudad'}.`,
    })
    if (!done) return
    setEditing(null)
    setOther('')
    setItems((prev) => prev?.filter((row) => row.value !== item.value) ?? prev)
    load()
  }

  async function fixKnown(known) {
    const people = known.reduce((sum, item) => sum + item.people, 0)
    const examples = known
      .slice(0, 3)
      .map((item) => `${item.value} → ${item.suggestion}`)
      .join(', ')
    const done = await confirm({
      title: '¿Corregir las que son la misma ciudad escrita distinto?',
      message: `${known.length === 1 ? 'Una ciudad' : `${n(known.length)} ciudades`} (${examples}${known.length > 3 ? '…' : ''}), ${peopleText(people)} en total.`,
      confirmLabel: 'Corregirlas todas',
      action: () => api.post('/people/cities/fix-known').then((r) => r.data),
      busyLabel: 'Corrigiendo…',
      done: (data) => `Listo: ${peopleText(data.updated)} quedaron con su ciudad bien escrita.`,
    })
    if (!done) return
    setItems((prev) => prev?.filter((row) => !row.known) ?? prev)
    load()
  }

  const known = (items ?? []).filter((item) => item.known)
  const otherCity = officialMunicipality(other)

  return (
    <div className="bg-white rounded-lg shadow p-4 mb-4 border border-gray-200">
      {confirmDialog}
      <p className="font-medium text-gray-800 mb-1">Ciudades por revisar{items?.length ? ` · ${n(items.length)}` : ''}</p>
      <p className="text-xs text-gray-500 mb-3">
        Ciudades escritas que no están en la lista de municipios de Colombia (llegan de cargas por Excel o de antes). Corrígelas para que
        los informes por ciudad cuadren.
      </p>

      {error && (
        <p className="text-sm text-red-600">
          {error}{' '}
          <button type="button" onClick={load} className="underline font-medium">
            Volver a intentar
          </button>
        </p>
      )}
      {!error && items === null && <p className="text-sm text-gray-500">Revisando…</p>}
      {items?.length === 0 && <p className="text-sm text-green-700">✓ Todas las ciudades están en la lista.</p>}

      {known.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded border border-purple-200 bg-purple-50 px-3 py-2 mb-3">
          <p className="flex-1 min-w-[14rem] text-xs text-purple-900">
            {known.length === 1 ? 'Una es la misma ciudad escrita distinto' : `${n(known.length)} son la misma ciudad escrita distinto`}{' '}
            (ej. {known[0].value} → {known[0].suggestion}).
          </p>
          <button
            type="button"
            onClick={() => fixKnown(known)}
            className="text-sm bg-purple-600 text-white px-3 py-1.5 rounded-md font-medium hover:bg-purple-700"
          >
            Corregirlas todas · {peopleText(known.reduce((sum, item) => sum + item.people, 0))}
          </button>
        </div>
      )}

      {items?.length > 0 && (
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded">
          {items.slice(0, shown).map((item) => (
            <li key={item.value} className="px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="flex-1 min-w-[10rem] text-sm text-gray-800 break-words">
                  <span className="font-medium">{item.value}</span>
                  <span className="text-gray-500"> · {peopleText(item.people)}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {item.suggestion && (
                    <button
                      type="button"
                      onClick={() => fix(item, item.suggestion)}
                      className="text-sm bg-purple-600 text-white px-3 py-1.5 rounded-md font-medium hover:bg-purple-700"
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
                    className="text-sm border border-gray-300 text-gray-700 px-3 py-1.5 rounded-md hover:bg-gray-50"
                  >
                    {item.suggestion ? 'Otra ciudad' : 'Escoger la ciudad'}
                  </button>
                  <button type="button" onClick={() => fix(item, null)} className="text-sm text-red-600 px-2 py-1.5 hover:underline">
                    Dejar sin ciudad
                  </button>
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
                    className="text-sm bg-purple-600 text-white px-3 py-2 rounded-md font-medium hover:bg-purple-700 disabled:opacity-50"
                  >
                    Corregir
                  </button>
                </div>
              )}
            </li>
          ))}
          {items.length > shown && (
            <li>
              <button type="button" onClick={() => setShown((s) => s + STEP)} className="w-full py-2 text-sm font-medium text-purple-700">
                Ver más ({n(items.length - shown)})
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
