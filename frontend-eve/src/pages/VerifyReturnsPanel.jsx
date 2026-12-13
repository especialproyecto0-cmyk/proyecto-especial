import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { Field, PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whenText } from '../utils/digitizers.js'
import { CAMPAIGN_RETURN_LABELS, CAMPAIGN_RETURN_OPTIONS } from '../utils/campaignVerify.js'
import ReplacePersonPhoto from './ReplacePersonPhoto.jsx'

// «Verificación › Por corregir» (Admin de la campaña de origen; ver
// VerifyOriginPanel): otra campaña la está
// verificando antes de integrarla, persona por persona, y le devolvió estas
// para que las corrija con sus planillas (ver backend campaign-verify). Al
// corregir, vuelven solas al verificador. La cédula de un afiliado se puede
// cambiar aquí (queda con su mismo líder y su foto); la de un líder o un
// coordinador, en Organización.

const PAGE = 50
const OMIT = ['phone2', 'email', 'sex', 'birthDate']
const FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality']
const n = (value) => (value ?? 0).toLocaleString('es-CO')

function VerifyReturnsPanel({ status, onChange }) {
  const [field, setField] = useState('')
  const [data, setData] = useState(null)
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(() => {
    return api
      .get('/verify-returns/list', { params: { field: field || undefined, limit: PAGE, offset } })
      .then((res) => {
        setData(res.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar. Revisa la conexión e inténtalo otra vez.'))
  }, [field, offset])

  useEffect(() => {
    load()
  }, [load])

  function done(text) {
    setEditing(null)
    setNotice(text)
    load()
    onChange?.()
  }

  const destination = status?.destination?.name ?? 'La otra campaña'
  const chips = [
    ['', 'Todos', data?.all ?? 0],
    ...CAMPAIGN_RETURN_OPTIONS.map(([id, label]) => [id, label, data?.byField?.[id] ?? 0]),
  ].filter(([id, , count]) => id === '' || count > 0)

  return (
    <div className="space-y-4 max-w-4xl">
      <p className="text-sm text-gray-600">
        Esto te lo devolvió «{destination}» para que lo corrijas con tus planillas: al guardar, vuelve solo a la verificación.
      </p>

      <div role="group" aria-label="Qué hay que corregir" className="flex flex-wrap gap-2">
        {chips.map(([id, label, count]) => (
          <button
            key={id || 'all'}
            type="button"
            aria-pressed={field === id}
            onClick={() => {
              setField(id)
              setOffset(0)
              setEditing(null)
            }}
            className={`min-h-10 px-3.5 rounded-full text-sm border ${
              field === id
                ? 'bg-purple-600 text-white border-purple-600 font-semibold'
                : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-50'
            }`}
          >
            {label} · {n(count)}
          </button>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-900 flex items-center gap-3"
        >
          <span className="flex-1 min-w-0">✓ {notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-green-900/70">
            ×
          </button>
        </div>
      )}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}
      {!data && !error && <p className="text-sm text-gray-500">Cargando…</p>}

      {data && data.total === 0 && (
        <div className="bg-white rounded-lg shadow p-6 text-center">
          <p className="text-base font-semibold text-gray-800">✓ No tienes nada por corregir</p>
          <p className="text-sm text-gray-500 mt-1">Lo que el verificador te devuelva aparece aquí, con el motivo.</p>
        </div>
      )}

      {data && data.total > 0 && (
        <section aria-label="Lista por corregir" className="bg-white rounded-lg shadow divide-y divide-gray-100">
          {data.rows.map((r) =>
            editing === r.cedula ? (
              <CorrectForm key={r.cedula} row={r} destination={destination} onCancel={() => setEditing(null)} onDone={done} />
            ) : (
              <div key={r.cedula} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="flex-1 min-w-[220px]">
                  <p className="text-sm font-semibold text-gray-900">
                    {titleCaseName(`${r?.firstName ?? ''} ${r?.lastName ?? ''}`)}
                  </p>
                  <p className="text-xs text-gray-500">
                    CC {r.cedula} · <span className="capitalize">{r.role}</span>
                    {r.leaderName ? ` de ${titleCaseName(r.leaderName)}` : ''}
                  </p>
                </div>
                <p className="flex-1 min-w-[200px] text-sm text-blue-900">
                  {r.reason}
                  {r.note ? <span className="text-gray-600"> «{r.note}»</span> : null}
                </p>
                <p className="text-xs text-gray-500 min-w-[120px]">
                  «{destination}» · {whenText(r.at)}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(r.cedula)
                    setNotice('')
                  }}
                  className="min-h-10 px-4 rounded-full bg-purple-50 text-purple-700 text-sm font-semibold hover:bg-purple-100"
                >
                  Corregir
                </button>
              </div>
            ),
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-gray-600">
            <span>
              {n(offset + 1)}–{n(offset + data.rows.length)} de {n(data.total)}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE))}
                className="min-h-10 px-3 rounded border border-gray-300 disabled:opacity-40"
              >
                ‹ Anteriores
              </button>
              <button
                type="button"
                disabled={offset + PAGE >= data.total}
                onClick={() => setOffset(offset + PAGE)}
                className="min-h-10 px-3 rounded border border-gray-300 disabled:opacity-40"
              >
                Siguientes ›
              </button>
            </span>
          </div>
        </section>
      )}
    </div>
  )
}

function CorrectForm({ row, destination, onCancel, onDone }) {
  const [confirm, confirmDialog] = useConfirm()
  const [data, setData] = useState(() => ({ cedula: row.cedula, ...Object.fromEntries(FIELDS.map((k) => [k, row[k] ?? ''])) }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = titleCaseName(`${row.firstName ?? ''} ${row.lastName ?? ''}`)
  // Devuelta por la foto: no se manda otra vez sin una nueva (el servidor también lo revisa)
  const askPhoto = row.fields.includes('photo')
  const [photo, setPhoto] = useState({ now: row.photo ?? null, changed: !!row.photoChanged })
  const missingPhoto = askPhoto && !photo.changed
  const ok = data.cedula.trim() && data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !missingPhoto
  const asked = row.fields.map((f) => CAMPAIGN_RETURN_LABELS[f]).filter(Boolean)

  async function save() {
    if (!ok || busy) return
    setBusy(true)
    setError('')
    try {
      const payload = cleanPayload(data)
      const res = await api.post(`/verify-returns/${encodeURIComponent(row.cedula)}/correct`, {
        ...Object.fromEntries(FIELDS.map((k) => [k, payload[k] ?? ''])),
        cedula: data.cedula.trim(),
      })
      const changed = res.data.cedula !== row.cedula ? ` (ahora con la cédula ${res.data.cedula})` : ''
      onDone(`Corregiste a ${titleCaseName(`${data.firstName} ${data.lastName}`)}${changed}: vuelve al verificador.`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  async function remove() {
    const yes = await confirm({
      title: `¿Quitar a ${titleCaseName(name)} de tu campaña?`,
      message: 'Se borra como afiliado de tu campaña (antes se guarda un respaldo). Hazlo solo si no es de tu campaña.',
      confirmLabel: 'Quitarla',
    })
    if (!yes) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/verify-returns/${encodeURIComponent(row.cedula)}/remove`)
      onDone(`Quitaste a ${titleCaseName(name)} de tu campaña.`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo quitar. Revisa la conexión e inténtalo otra vez.')
      setBusy(false)
    }
  }

  return (
    <div className="px-4 py-4 bg-purple-50/40 border-l-4 border-purple-400 space-y-3" aria-label={`Corregir a ${name}`}>
      {confirmDialog}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">{name}</p>
        <p className="text-xs text-gray-500">
          <span className="capitalize">{row.role}</span>
          {row.leaderName ? ` de ${titleCaseName(row.leaderName)}` : ''} · coordinador {titleCaseName(row.coordinatorName)}
        </p>
      </div>
      <p className="text-sm text-blue-900 bg-blue-50 rounded px-3 py-2">
        <b>Te piden revisar {asked.length ? asked.join(', ').toLowerCase() : 'los datos'}.</b>
        {row.note ? ` «${row.note}»` : ''} — «{destination}» · {whenText(row.at)}
      </p>
      {askPhoto && (
        <div className="max-w-md">
          <ReplacePersonPhoto
            cedula={row.cedula}
            name={titleCaseName(name)}
            photo={photo.now}
            changed={photo.changed}
            required
            onChanged={(now) => setPhoto({ now, changed: true })}
          />
        </div>
      )}
      <div className="max-w-md">
        <Field
          label={row.canChangeCedula ? 'Cédula' : 'Cédula (la de un líder o coordinador no se cambia aquí: de ella dependen sus afiliados o líderes y su usuario)'}
          value={data.cedula}
          onChange={(v) => setData((p) => ({ ...p, cedula: v.replace(/\D/g, '') }))}
          inputMode="numeric"
          readOnly={!row.canChangeCedula}
        />
        <PersonFields data={data} onChange={(k, v) => setData((p) => ({ ...p, [k]: v }))} omit={OMIT} cedula={{ hidden: true }} />
        <PersonProblem data={data} />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {missingPhoto && <p className="text-sm text-gray-600">Para mandarla otra vez a verificar, primero ponle la foto nueva.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {row.canChangeCedula ? (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="min-h-10 text-sm text-red-700 hover:underline disabled:opacity-50"
          >
            No es de mi campaña: quitarla
          </button>
        ) : (
          <span />
        )}
        <span className="flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="min-h-10 px-4 rounded-full border border-gray-300 text-sm">
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!ok || busy}
            className="min-h-10 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50"
          >
            {busy ? 'Guardando…' : 'Guardar y mandar a verificar'}
          </button>
        </span>
      </div>
    </div>
  )
}

export default VerifyReturnsPanel
