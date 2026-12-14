import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import Sheet from './Sheet.jsx'
import PersonLink from './PersonLink.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { PhotoConfirm, PhotoSources } from './PersonPhotoPicker.jsx'
import { zipEntries } from '../utils/zipReader.js'
import { BATCH, chunks, imageType, isJunk, isZip, notSavedRows, planUpload, sortFiles } from '../utils/personPhotoBulk.js'
import { preparePhoto, sendPrepared, uploadPersonPhoto } from '../utils/photoUpload.js'
import { whenText } from '../utils/digitizers.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Cargas › Fotos de personas (solo el Admin): la foto de la persona, una por
// cédula, la misma si es coordinador, líder y afiliado. Dos partes:
// - Cargar en bloque: fotos sueltas o un .zip, cada archivo con la cédula como
//   nombre. Solo a quien no tiene foto, salvo que digas «Reemplazar esas». Se
//   achican en este computador y suben de a 10, así que aguanta miles.
// - Puestas por coordinadores: las últimas que pusieron desde Digitar, para
//   revisarlas de un vistazo y cambiar o quitar las malas.
// Ver backend-eve/src/people/person-photo.service.ts.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'
const primary = 'h-11 px-5 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50'
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const photosWord = (count) => (count === 1 ? '1 foto' : `${n(count)} fotos`)
const CHECK_PART = 20_000
const PARALLEL = 3

function PersonPhotosPanel() {
  const [tab, setTab] = useState('bulk')
  // «Puestas por coordinadores» solo donde los coordinadores entran a digitar
  // (con cuenta, en Credenciales); una campaña Edil no tiene eso
  const hasCoordinators = useCampaignHas('credentials')
  if (!hasCoordinators)
    return (
      <div className="space-y-4 max-w-5xl">
        <BulkUpload />
      </div>
    )
  return (
    <div className="space-y-4 max-w-5xl">
      <Segmented
        label="Fotos de personas"
        value={tab}
        onChange={setTab}
        options={[
          ['bulk', 'Cargar en bloque'],
          ['recent', 'Puestas por coordinadores'],
        ]}
      />
      {tab === 'bulk' ? <BulkUpload /> : <RecentPhotos />}
    </div>
  )
}

// ---------------- Cargar en bloque ----------------

// Los archivos escogidos (y lo que traen los .zip) como { name, read }
async function collect(files) {
  const items = []
  const problems = []
  for (const file of files) {
    if (isZip(file.name)) {
      try {
        for (const entry of await zipEntries(file)) if (!isJunk(entry.name)) items.push({ name: entry.name, read: entry.read })
      } catch (err) {
        problems.push({ name: file.name, reason: err.message })
      }
    } else items.push({ name: file.name, read: async () => file })
  }
  return { items, problems }
}

async function checkPeople(cedulas) {
  const people = []
  const missing = []
  for (let i = 0; i < cedulas.length; i += CHECK_PART) {
    const res = await api.post('/person-photos/bulk/check', { cedulas: cedulas.slice(i, i + CHECK_PART) })
    people.push(...res.data.people)
    missing.push(...res.data.missing)
  }
  return { people, missing }
}

// Varias a la vez, sin pasarse de `limit`
async function eachLimited(list, limit, work) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) await work(list[next++])
    }),
  )
}

const EMPTY_RESULT = { saved: [], hadPhoto: [], missing: [], failed: [] }

function BulkUpload() {
  const [phase, setPhase] = useState('pick') // pick | reading | ready | uploading | done
  const [plan, setPlan] = useState(null) // { toSave, hadPhoto, missing, skipped }
  const [replace, setReplace] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [result, setResult] = useState(EMPTY_RESULT)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const stop = useRef(false)
  const inputRef = useRef(null)

  async function choose(fileList) {
    const files = [...(fileList ?? [])]
    if (files.length === 0) return
    setError('')
    setPhase('reading')
    try {
      const { items, problems } = await collect(files)
      const { ok, skipped } = sortFiles(items)
      const check = ok.length ? await checkPeople(ok.map((i) => i.cedula)) : { people: [], missing: [] }
      setPlan({ ...planUpload(ok, check), skipped: [...problems, ...skipped] })
      setReplace(false)
      setResult(EMPTY_RESULT)
      setPhase('ready')
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'No se pudieron leer los archivos.')
      setPhase('pick')
    }
  }

  // Sube una lista (replace: también a quien ya tenía) y va sumando cómo le fue a cada una
  async function upload(list, withReplace, base = EMPTY_RESULT) {
    stop.current = false
    setPhase('uploading')
    setProgress({ done: 0, total: list.length })
    const out = { saved: [...base.saved], hadPhoto: [...base.hadPhoto], missing: [...base.missing], failed: [...base.failed] }
    let done = 0
    for (const part of chunks(list, BATCH)) {
      if (stop.current) {
        out.failed.push(...list.slice(done).map((i) => ({ ...i, reason: 'Se detuvo antes de subirla' })))
        break
      }
      let tickets
      try {
        tickets = new Map(
          (await api.post('/person-photos/bulk/tickets', { cedulas: part.map((i) => i.cedula) })).data.tickets.map((t) => [t.cedula, t]),
        )
      } catch (err) {
        out.failed.push(...part.map((i) => ({ ...i, reason: err.response?.data?.message || 'Sin conexión con el servidor' })))
        done += part.length
        setProgress({ done, total: list.length })
        continue
      }
      const sent = []
      await eachLimited(part, PARALLEL, async (item) => {
        const ticket = tickets.get(item.cedula)
        if (!ticket) return out.missing.push(item)
        try {
          const blob = await item.read()
          const file = new File([blob], item.name.split('/').pop(), { type: imageType(item.name) })
          await sendPrepared(ticket, await preparePhoto(file))
          sent.push({ item, key: ticket.key })
        } catch (err) {
          out.failed.push({ ...item, reason: err.message || 'No se pudo subir' })
        }
      })
      if (sent.length) {
        try {
          const res = await api.post('/person-photos/bulk/save', {
            items: sent.map((s) => ({ cedula: s.item.cedula, photoPath: s.key })),
            replace: withReplace,
          })
          const status = new Map(res.data.results.map((r) => [r.cedula, r.status]))
          for (const s of sent) {
            const st = status.get(s.item.cedula)
            if (st === 'saved') out.saved.push(s.item)
            else if (st === 'had-photo') out.hadPhoto.push(s.item)
            else if (st === 'missing') out.missing.push(s.item)
            else out.failed.push({ ...s.item, reason: 'La foto no se pudo guardar' })
          }
        } catch (err) {
          out.failed.push(...sent.map((s) => ({ ...s.item, reason: err.response?.data?.message || 'Sin conexión con el servidor' })))
        }
      }
      done += part.length
      setProgress({ done, total: list.length })
    }
    return out
  }

  // Primero a quien no tiene; después, si se marcó, se reemplaza a quien ya tenía
  async function start() {
    let out = { ...EMPTY_RESULT, missing: plan.missing }
    if (plan.toSave.length) out = await upload(plan.toSave, false, out)
    if (replace && plan.hadPhoto.length && !stop.current) out = await upload(plan.hadPhoto, true, out)
    else out = { ...out, hadPhoto: [...out.hadPhoto, ...plan.hadPhoto] }
    setResult(out)
    setPhase('done')
  }

  // «Reemplazar esas» e «Intentar otra vez», desde el resultado
  async function again(list, withReplace, base) {
    const out = await upload(list, withReplace, base)
    setResult(out)
    setPhase('done')
  }

  async function downloadNotSaved() {
    const XLSX = await import('xlsx')
    const rows = notSavedRows([
      { items: result.missing, reason: 'No hay nadie con esa cédula en la campaña' },
      { items: result.hadPhoto, reason: 'Ya tenía foto: no se cambió' },
      { items: result.failed, reason: 'No se pudo subir' },
      { items: plan?.skipped ?? [], reason: 'No sirve' },
    ])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows, { header: ['ARCHIVO', 'CEDULA', 'MOTIVO'] }), 'No quedaron')
    XLSX.writeFile(book, `Fotos que no quedaron - ${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`)
  }

  function reset() {
    setPlan(null)
    setResult(EMPTY_RESULT)
    setPhase('pick')
  }

  const notSaved = result.missing.length + result.hadPhoto.length + result.failed.length + (plan?.skipped.length ?? 0)

  return (
    <section className={card} aria-labelledby="fotos-bloque">
      <h3 id="fotos-bloque" className="text-[17px] font-semibold text-ink">
        Fotos de personas, en bloque
      </h3>
      <p className="text-[13px] text-ink-2 mt-0.5 max-w-2xl">
        La foto de cada coordinador, líder o afiliado: es la misma en todos sus roles y sale en su ficha. Cada archivo con la cédula como
        nombre, por ejemplo <b>1045000000.jpg</b>. Solo se le pone a quien no tiene foto.
      </p>

      {(phase === 'pick' || phase === 'reading') && (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            choose(e.dataTransfer.files)
          }}
          className={`mt-4 rounded-card-sm border-2 border-dashed px-4 py-8 flex flex-col items-center text-center gap-2 ${
            dragging ? 'border-accent bg-accent/5' : 'border-hairline'
          }`}
        >
          {phase === 'reading' ? (
            <p className="text-[15px] text-ink" role="status">
              Leyendo los archivos…
            </p>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-ink">Arrastra aquí las fotos o un .zip</p>
              <p className="text-[13px] text-ink-2">jpg, png o webp · también varios .zip a la vez</p>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept="image/*,.zip,application/zip"
                className="hidden"
                aria-label="Escoger las fotos o el .zip"
                onChange={(e) => {
                  const files = e.target.files
                  choose(files).finally(() => (e.target.value = ''))
                }}
              />
              <button type="button" onClick={() => inputRef.current?.click()} className={`${small} mt-1`}>
                Escoger archivos
              </button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-3 text-[13px] text-bad">{error}</p>}

      {phase === 'ready' && plan && (
        <div className="mt-4 space-y-3">
          <ul className="space-y-1.5 text-[14px]">
            <li>
              <b className="text-green-700">{photosWord(plan.toSave.length)}</b> para poner
            </li>
            {plan.hadPhoto.length > 0 && (
              <li>
                <b className="text-amber-800">{n(plan.hadPhoto.length)}</b> ya {plan.hadPhoto.length === 1 ? 'tiene' : 'tienen'} foto: no se
                cambian
                <label className="ml-2 inline-flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={replace}
                    onChange={(e) => setReplace(e.target.checked)}
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                  Reemplazar también {plan.hadPhoto.length === 1 ? 'esa' : `esas ${n(plan.hadPhoto.length)}`}
                </label>
              </li>
            )}
            {plan.missing.length > 0 && (
              <li>
                <b className="text-amber-800">{n(plan.missing.length)}</b> sin nadie con esa cédula en la campaña
              </li>
            )}
            {plan.skipped.length > 0 && (
              <li>
                <b className="text-amber-800">{n(plan.skipped.length)}</b>{' '}
                {plan.skipped.length === 1 ? 'archivo no sirve' : 'archivos no sirven'} (sin cédula en el nombre, repetidos o no son fotos)
              </li>
            )}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={start}
              disabled={plan.toSave.length + (replace ? plan.hadPhoto.length : 0) === 0}
              className={primary}
            >
              Subir {photosWord(plan.toSave.length + (replace ? plan.hadPhoto.length : 0))}
            </button>
            <button type="button" onClick={reset} className={small}>
              Escoger otros
            </button>
          </div>
        </div>
      )}

      {phase === 'uploading' && (
        <div className="mt-4 space-y-2" role="status">
          <p className="text-[15px] text-ink">
            Subiendo {n(progress.done)} de {n(progress.total)}…
          </p>
          <div className="w-full bg-field rounded-full h-2" aria-hidden="true">
            <div
              className="h-2 rounded-full bg-accent transition-all"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
            />
          </div>
          <p className="text-[12px] text-ink-2">No cierres esta pantalla mientras sube. Se achican aquí mismo antes de subir.</p>
          <button type="button" onClick={() => (stop.current = true)} className={small}>
            Detener
          </button>
        </div>
      )}

      {phase === 'done' && (
        <div className="mt-4 space-y-3">
          <ul className="space-y-1.5 text-[14px]" aria-label="Cómo quedó">
            <li>
              <b className="text-green-700">✓ {photosWord(result.saved.length)}</b> {result.saved.length === 1 ? 'guardada' : 'guardadas'}
            </li>
            {result.hadPhoto.length > 0 && (
              <li>
                <b className="text-amber-800">{n(result.hadPhoto.length)}</b> ya {result.hadPhoto.length === 1 ? 'tenía' : 'tenían'} foto:
                no se cambiaron ·{' '}
                <button
                  type="button"
                  onClick={() => again(result.hadPhoto, true, { ...result, hadPhoto: [] })}
                  className="font-semibold text-accent"
                >
                  Reemplazar {result.hadPhoto.length === 1 ? 'esa' : `esas ${n(result.hadPhoto.length)}`}
                </button>
              </li>
            )}
            {result.missing.length > 0 && (
              <li>
                <b className="text-amber-800">{n(result.missing.length)}</b> sin nadie con esa cédula en la campaña
              </li>
            )}
            {(plan?.skipped.length ?? 0) > 0 && (
              <li>
                <b className="text-amber-800">{n(plan.skipped.length)}</b>{' '}
                {plan.skipped.length === 1 ? 'archivo no servía' : 'archivos no servían'} (sin cédula en el nombre, repetidos o no eran
                fotos)
              </li>
            )}
            {result.failed.length > 0 && (
              <li>
                <b className="text-bad">{n(result.failed.length)}</b> no se pudieron subir ·{' '}
                <button
                  type="button"
                  onClick={() => again(result.failed, replace, { ...result, failed: [] })}
                  className="font-semibold text-accent"
                >
                  Intentar otra vez
                </button>
              </li>
            )}
          </ul>
          <div className="flex flex-wrap gap-2">
            {notSaved > 0 && (
              <button type="button" onClick={downloadNotSaved} className={small}>
                ⬇ Bajar la lista de las que no quedaron
              </button>
            )}
            <button type="button" onClick={reset} className={small}>
              Cargar más fotos
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

// ---------------- Puestas por coordinadores ----------------

const RANGES = [
  ['today', 'Hoy'],
  ['week', 'Esta semana'],
  ['all', 'Todas'],
]
const PAGE = 60
const ROLE = { coordinator: 'Coordinador', leader: 'Líder', affiliate: 'Afiliado' }

function RecentPhotos() {
  const [range, setRange] = useState('today')
  const [coordinator, setCoordinator] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  const load = useCallback(
    async (offset = 0) => {
      try {
        const res = await api.get('/person-photos/recent', {
          params: { range, coordinator: coordinator || undefined, limit: PAGE, offset },
        })
        setData((prev) => (offset && prev ? { ...res.data, rows: [...prev.rows, ...res.data.rows] } : res.data))
        setError('')
      } catch {
        setError('No se pudieron cargar las fotos. Revisa tu conexión e inténtalo de nuevo.')
      }
    },
    [range, coordinator],
  )
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga async estándar (setState llega después del await)
    load(0)
  }, [load])

  return (
    <section className={card} aria-labelledby="fotos-recientes">
      <h3 id="fotos-recientes" className="text-[17px] font-semibold text-ink">
        Puestas por coordinadores
      </h3>
      <p className="text-[13px] text-ink-2 mt-0.5">
        Las que pusieron desde Digitar (la suya, la de sus líderes y la que tomaron al digitar a cada afiliado que entró), las más nuevas
        primero. Toca una para verla grande, cambiarla o quitarla.
      </p>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {RANGES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={range === id}
            onClick={() => setRange(id)}
            className={`h-9 px-3 rounded-full text-[13px] font-medium border ${range === id ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'}`}
          >
            {label}
          </button>
        ))}
        <select
          value={coordinator}
          onChange={(e) => setCoordinator(e.target.value)}
          aria-label="Coordinador"
          className="h-9 rounded-full border border-hairline bg-surface px-3 text-[13px] text-ink"
        >
          <option value="">Todos los coordinadores</option>
          {(data?.coordinators ?? []).map((c) => (
            <option key={c.cedula} value={c.cedula}>
              {titleCaseName(c.name)} ({n(c.photos)})
            </option>
          ))}
        </select>
      </div>

      {error && <p className="mt-3 text-[13px] text-bad">{error}</p>}
      {!data && !error && <p className="mt-3 text-[14px] text-ink-2">Cargando…</p>}
      {data && data.rows.length === 0 && (
        <p className="mt-4 text-[14px] text-ink-2">
          {range === 'today'
            ? 'Hoy todavía no han puesto fotos.'
            : range === 'week'
              ? 'Esta semana no han puesto fotos.'
              : 'Los coordinadores todavía no han puesto fotos.'}
        </p>
      )}
      {data && data.rows.length > 0 && (
        <>
          <p className="mt-3 text-[13px] text-ink-2">{photosWord(data.total)}</p>
          <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3">
            {data.rows.map((r) => (
              <li key={r.cedula}>
                <button type="button" onClick={() => setOpen(r)} className="w-full text-left group">
                  <img
                    src={r.thumbUrl ?? r.url}
                    alt={`Foto de ${titleCaseName(r.name)}`}
                    loading="lazy"
                    className="w-full aspect-square object-cover rounded-card-sm bg-field border border-hairline group-hover:opacity-85"
                  />
                  <p className="mt-1 text-[13px] font-semibold text-ink leading-tight break-words">{titleCaseName(r.name)}</p>
                  <p className="text-[11px] text-ink-2 leading-tight">
                    {ROLE[r.role] ?? 'Persona'} · {r.selfie ? 'la suya' : `por ${titleCaseName(r.byName ?? '')}`}
                    {r.fromDigit ? ' al digitar' : ''} · {whenText(r.at)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
          {data.rows.length < data.total && (
            <button type="button" onClick={() => load(data.rows.length)} className="mt-3 w-full h-10 text-[13px] font-medium text-accent">
              Ver más ({n(data.total - data.rows.length)})
            </button>
          )}
        </>
      )}
      {open && (
        <PhotoDetail
          row={open}
          onClose={() => setOpen(null)}
          onChanged={() => {
            setOpen(null)
            load(0)
          }}
        />
      )}
    </section>
  )
}

// Una foto grande: quién es, quién la puso, y cambiarla o quitarla
function PhotoDetail({ row, onClose, onChanged }) {
  const [file, setFile] = useState(null)
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const name = titleCaseName(row.name)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await uploadPersonPhoto(row.cedula, file)
      onChanged()
    } catch (err) {
      setError(err.serverMessage || err.message || 'No se pudo guardar la foto.')
      setBusy(false)
    }
  }
  async function remove() {
    const ok = await confirm({
      title: '¿Quitar la foto?',
      message: `${titleCaseName(name)} queda sin foto de la persona. Si digita o le digitan, se la vuelven a pedir.`,
      confirmLabel: 'Quitar foto',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/person-photos/${encodeURIComponent(row.cedula)}`)
      onChanged()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo quitar la foto.')
    }
  }

  if (file)
    return (
      <PhotoConfirm
        file={file}
        title={`¿Es la foto de ${titleCaseName(name)}?`}
        note={
          row.fromDigit
            ? 'Reemplaza la de registro aquí; la del registro sigue en su ficha, en «📷 Fotos».'
            : 'Reemplaza la que puso el coordinador.'
        }
        busy={busy}
        error={error}
        onSave={save}
        onOther={() => setFile(null)}
        onClose={() => setFile(null)}
      />
    )
  return (
    <Sheet title={name} subtitle={`CC ${row.cedula} · ${ROLE[row.role] ?? 'Persona'}`} onClose={onClose}>
      <img src={row.url ?? row.thumbUrl} alt={`Foto de ${name}`} className="w-full max-h-[60vh] object-contain rounded-card-sm bg-field" />
      <p className="text-[13px] text-ink-2 mt-2">
        {row.fromDigit ? 'La tomó' : 'La puso'} {row.selfie ? 'la misma persona' : titleCaseName(row.byName ?? 'un coordinador')}
        {row.fromDigit ? ' al digitar' : ''} · {whenText(row.at)}
      </p>
      {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
      {choosing ? (
        <div className="mt-3">
          <PhotoSources who={name} onPick={setFile} />
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" onClick={() => setChoosing(true)} className={primary}>
            Cambiar
          </button>
          <button
            type="button"
            onClick={remove}
            className="h-11 px-5 rounded-card-sm border border-red-200 text-bad text-[15px] font-medium"
          >
            Quitar
          </button>
          <PersonLink cedula={row.cedula} className="h-11 px-3 inline-flex items-center text-[14px] font-medium">
            Ver ficha ›
          </PersonLink>
        </div>
      )}
      {confirmDialog}
    </Sheet>
  )
}

export default PersonPhotosPanel
