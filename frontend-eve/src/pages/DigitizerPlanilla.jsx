import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { PersonFields, PersonProblem } from './PersonFormFields.jsx'
import { SearchBox } from './assignmentsUi.jsx'
import Sheet from './Sheet.jsx'
import { cleanPayload, personProblem } from '../utils/personForm.js'
import { checkNotice, correctionPayload, matchesPerson, repeatStreak, streakNotice, whenText } from '../utils/digitizers.js'
import { dayLabel, sheetFileName } from '../utils/digitizerSheets.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isNetworkError, isUnreachable, pendingFor } from '../utils/offlineQueue.js'
import { readDraft, writeDraft } from '../utils/offlineData.js'
import { uploadDigitizerPhoto } from '../utils/photoUpload.js'
import OptionalPhotoField, { PhotoResult } from './OptionalPhotoField.jsx'
import { NoticeBox } from './NoticeBox.jsx'
import { cleanRequired, focusField, missingFields, missingSummary } from '../utils/requiredFields.js'

// Qué se digita en cada planilla del Digitador (ver DigitizerDashboard.jsx):
// afiliados de un líder, líderes de un coordinador o coordinadores de un grupo.
// Mismos campos (y los mismos que se omiten) que Cargas › Manual.
const PLANILLAS = {
  affiliates: {
    check: 'affiliate',
    parentKey: 'leaderCedula',
    post: '/digitizer/affiliates',
    entries: (parent) => `/digitizer/leaders/${encodeURIComponent(parent)}/entries`,
    // Modo planilla: lo pendiente de ese líder (ver DigitizerSheetsService)
    drafts: (parent) => `/digitizer/leaders/${encodeURIComponent(parent)}/drafts`,
    omit: ['phone2', 'email', 'sex', 'birthDate'],
    one: 'afiliado',
    many: 'afiliados',
  },
  leaders: {
    check: 'leader',
    parentKey: 'coordinatorCedula',
    post: '/digitizer/leaders',
    entries: (parent) => `/digitizer/coordinators/${encodeURIComponent(parent)}/entries`,
    omit: [],
    one: 'líder',
    many: 'líderes',
  },
  coordinators: {
    check: 'coordinator',
    parentKey: 'groupCode',
    post: '/digitizer/coordinators',
    entries: () => '/digitizer/coordinator-entries',
    omit: [],
    one: 'coordinador',
    many: 'coordinadores',
  },
}

const EMPTY = {
  cedula: '',
  firstName: '',
  lastName: '',
  phone: '',
  phone2: '',
  email: '',
  address: '',
  neighborhood: '',
  municipality: '',
  birthDate: '',
  sex: '',
}
const BLOCKING = ['same', 'other', 'invalid', 'pending-same', 'pending-other']
const ENTRIES_STEP = 30
// Sin respuesta en este tiempo, se guarda en el equipo (ver useOfflineQueue)
const SAVE_TIMEOUT_MS = 15_000
const OFFLINE_LIST = 'Sin señal: lo que ya hay en esta planilla se ve cuando vuelva. Puedes seguir digitando.'

const TONES = {
  warn: 'bg-warn/10 text-ink border-warn/40',
  bad: 'bg-bad/10 text-ink border-bad/40',
}

// Una planilla: el formulario arriba (o a la izquierda en el computador) y lo
// que ya hay en ella. Guardar deja todo listo para la siguiente cédula.
// kind: affiliates | leaders | coordinators; parent: la cédula del líder o del
// coordinador (o el código del grupo); onSaved(parent, delta): para las
// cifras (delta 1 al guardar uno, -1 al borrar uno de su planilla).
// mode 'sheets' (modo planilla, solo afiliados): lo que digita queda en su
// planilla hasta que el Admin la revise; columns: las del Excel que descarga.
// queue: lo guardado en este equipo sin señal (ver useOfflineQueue);
// parentName: el nombre del líder, coordinador o grupo, para mostrarlo ahí.
// requiredFields: los campos del afiliado que el Admin volvió obligatorios para los digitadores (punto 86; solo en la de afiliados)
function DigitizerPlanilla({ kind, parent, parentName = '', header, onSaved, mode = 'direct', columns, queue = null, requiredFields = [] }) {
  const config = PLANILLAS[kind]
  const inSheets = mode === 'sheets' && kind === 'affiliates'
  const [entries, setEntries] = useState(null)
  const [sheetInfo, setSheetInfo] = useState(null) // { integrated, openSheets }
  const [loadError, setLoadError] = useState('')
  const [correcting, setCorrecting] = useState(null)
  const [confirm, confirmDialog] = useConfirm()

  const loadEntries = useCallback(() => {
    if (!parent && kind !== 'coordinators') return
    api
      .get(inSheets ? config.drafts(parent) : config.entries(parent))
      .then((res) => {
        if (inSheets) {
          setEntries(res.data.drafts.map((d) => ({ ...d, draft: true })))
          setSheetInfo({ integrated: res.data.integrated, openSheets: res.data.openSheets })
        } else setEntries(res.data)
        setLoadError('')
      })
      .catch((err) => setLoadError(isNetworkError(err) ? OFFLINE_LIST : err.response?.data?.message || 'No se pudo cargar la planilla'))
  }, [config, parent, kind, inSheets])

  // Sin señal no se pide; al volver, o cuando se sube lo guardado, se pone al día
  const offline = !!queue?.offline
  const uploadedAt = queue?.uploadedAt
  useEffect(() => {
    if (!offline) loadEntries()
  }, [loadEntries, offline, uploadedAt])

  function saved(delta = 1) {
    loadEntries()
    onSaved?.(parent, delta)
  }

  function correctByCedula(cedula) {
    const entry = entries?.find((e) => e.mine && e.cedula === cedula)
    if (entry) setCorrecting(entry)
  }

  // Modo planilla: borrar uno suyo que todavía no se ha revisado (ej. una cédula mal escrita)
  async function removeDraft(entry) {
    const ok = await confirm({
      title: `¿Borrar a ${titleCaseName(entry.name)} de tu planilla?`,
      message: 'Todavía no estaba en la base: se borra de tu planilla y ya.',
      confirmLabel: 'Borrar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/digitizer/drafts/${entry.id}`)
      saved(-1)
    } catch (err) {
      setLoadError(err.response?.data?.message || 'No se pudo borrar')
      loadEntries()
    }
  }

  const minePending = entries?.filter((e) => e.mine).length ?? 0
  const kept = queue ? pendingFor(queue.pending, config.check, parent) : []
  return (
    <div className="space-y-3">
      {header}
      {inSheets && (
        <div role="note" className="rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
          <p>
            📋 <b>Modo planilla:</b> lo que digitas queda en tu planilla y no entra a la base hasta que el admin la revise. Al terminar,
            descarga tu Excel.
          </p>
          {sheetInfo?.integrated > 0 && minePending === 0 && (
            <p className="mt-1 text-ink">
              ✓ Lo que digitaste antes aquí ({sheetInfo.integrated.toLocaleString('es-CO')}) ya se revisó. Lo que digites ahora va a una
              planilla nueva.
            </p>
          )}
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <EntryForm
          config={config}
          parent={parent}
          parentName={parentName}
          mode={inSheets ? 'sheets' : 'direct'}
          queue={queue}
          onSaved={saved}
          onCorrect={correctByCedula}
          requiredFields={kind === 'affiliates' ? requiredFields : []}
        />
        <Entries
          config={config}
          entries={entries}
          error={loadError}
          kept={kept}
          offline={offline}
          onCorrect={setCorrecting}
          onRemove={inSheets ? removeDraft : null}
          inSheets={inSheets}
          actions={inSheets && <SheetDownloads openSheets={sheetInfo?.openSheets ?? []} columns={columns} />}
        />
      </div>
      {confirmDialog}
      {correcting && (
        <CorrectSheet
          entry={correcting}
          config={config}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null)
            loadEntries()
          }}
        />
      )}
    </div>
  )
}

function EntryForm({ config, parent, parentName, mode, queue, onSaved, onCorrect, requiredFields = [] }) {
  // Lo que iba escribiendo sobrevive a recargar la página (ej. vuelve la señal
  // con la sesión vencida y hay que entrar otra vez; ver offlineData.js)
  const draftKey = `${config.check}:${parent ?? ''}`
  const [data, setData] = useState(() => ({ ...EMPTY, ...readDraft(draftKey) }))
  const [restored, setRestored] = useState(() => !!readDraft(draftKey))
  useEffect(() => {
    writeDraft(draftKey, data)
  }, [draftKey, data])
  const [check, setCheck] = useState(null)
  // Cédulas seguidas que ya había digitado otra persona (¿les tocó la misma planilla?)
  const [streak, setStreak] = useState(null)
  const [saving, setSaving] = useState(false)
  // Cédula lista para el siguiente cuando termina de guardar (mientras guarda, los campos no se pueden tocar)
  const focusNext = useRef(false)
  useEffect(() => {
    if (saving || !focusNext.current) return
    focusNext.current = false
    cedulaRef.current?.focus()
  }, [saving])
  const [done, setDone] = useState(null)
  const [error, setError] = useState('')
  // La foto (opcional, ver OptionalPhotoField): se sube después de guardar
  const [photo, setPhoto] = useState(null)
  const cedulaRef = useRef(null)
  const currentCedula = useRef('')
  // Los campos que el Admin volvió obligatorios (punto 86): después de tocar «Guardar» sin ellos,
  // salen en rojo hasta que se llenen (ver utils/requiredFields.js)
  const required = cleanRequired(requiredFields)
  const [tried, setTried] = useState(false)
  const missing = tried ? missingFields(data, { required, hasPhoto: !!photo }) : []

  // Al abrir la planilla, listo para escribir la primera cédula
  useEffect(() => {
    cedulaRef.current?.focus({ preventScroll: true })
  }, [parent])

  function update(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
    if (key === 'cedula') {
      currentCedula.current = value.trim()
      setCheck(null)
    }
    if (key !== 'addressProblem') setError('')
  }

  // Apenas se sale de la cédula: ¿ya está aquí? ¿es de otro? (si es nueva, nada)
  async function checkCedula() {
    const cedula = data.cedula.trim()
    if (!cedula || check?.cedula === cedula) return
    try {
      const res = await api.get('/digitizer/check', { params: { kind: config.check, cedula, parent: parent || '' } })
      setStreak((s) => repeatStreak(s, cedula, res.data))
      if (currentCedula.current === cedula) setCheck({ cedula, result: res.data })
    } catch {
      // sin aviso: al guardar, el servidor igual no deja repetir
    }
  }

  const notice = checkNotice(check?.result, config.check, mode)
  const repeated = streakNotice(streak)
  const blocked = BLOCKING.includes(check?.result?.status)
  // Ya es afiliada de otro líder: no se guarda, pero se puede anotar el cruce
  const crossing = !!notice?.cross && check?.cedula === data.cedula.trim()
  const canSubmit =
    data.cedula.trim() && data.firstName.trim() && data.lastName.trim() && parent && !personProblem(data) && !blocked && !saving

  function ready() {
    setRestored(false)
    // La ciudad de la anterior queda puesta: casi siempre es la misma
    setData((prev) => ({ ...EMPTY, municipality: prev.municipality }))
    setCheck(null)
    setPhoto(null)
    setTried(false)
    currentCedula.current = ''
    // Con «Guardando…» los campos siguen quietos: el cursor va a la cédula apenas se sueltan (ver focusNext)
    focusNext.current = true
    cedulaRef.current?.focus()
    if (document.activeElement === cedulaRef.current) focusNext.current = false
  }

  // «Anotar como cruce»: la persona sigue con su líder y para este queda en
  // «Cruzado no ingresado» (ver DigitizersService.recordCross)
  async function recordCross() {
    if (!crossing || saving) return
    setSaving(true)
    setError('')
    try {
      const res = await api.post('/digitizer/crosses', { cedula: check.cedula, leaderCedula: parent })
      setDone({ cross: true, cedula: check.cedula, owner: res.data?.ownerName || '', already: !!res.data?.already })
      ready()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo anotar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setSaving(false)
    }
  }

  // Sin señal: queda en este equipo y se sube sola cuando vuelva (ver useOfflineQueue)
  function keepHere(payload, name) {
    const kept = queue.save({
      kind: config.check,
      post: config.post,
      parentKey: config.parentKey,
      parent,
      parentName,
      data: payload,
      name,
      cedula: data.cedula.trim(),
    })
    if (kept.duplicate) return setError('Esa cédula ya está guardada en este equipo para esta planilla: se sube cuando vuelva la señal.')
    if (kept.full) return setError('Este equipo ya no tiene espacio para guardar más sin señal. Espera a que vuelva y se suba lo guardado.')
    setDone({ name, queued: true, photo: photo ? 'lost' : null })
    ready()
    queue.sync()
  }

  async function submit(e) {
    e.preventDefault()
    if (crossing) return recordCross()
    if (!canSubmit) return
    // Lo que el Admin pidió y está vacío: no se guarda, se dice qué falta y el cursor va al primero (también sin señal)
    const lacking = missingFields(data, { required, hasPhoto: !!photo })
    if (lacking.length) {
      setTried(true)
      focusField(e.currentTarget, lacking[0])
      return
    }
    const payload = { ...cleanPayload(data), [config.parentKey]: parent }
    const name = `${data.firstName} ${data.lastName}`.trim().toUpperCase()
    setError('')
    // Sin señal, o con lo de antes todavía por subir (para no saltarse el orden): al equipo
    if (queue && (queue.offline || queue.pending.length > 0)) return keepHere(payload, name)
    setSaving(true)
    const file = photo
    try {
      const res = await api.post(config.post, payload, { timeout: SAVE_TIMEOUT_MS })
      // kept: ya estaba en la base con otro rol; el nombre es el que quedó, no el que se escribió
      const saved = { name: res.data?.name || name, message: res.data?.message || null, kept: !!res.data?.kept, pending: !!res.data?.pending }
      setDone({ ...saved, photo: file ? 'uploading' : null })
      ready()
      onSaved()
      // La foto, sin hacer esperar para seguir con el siguiente (a la persona, o al registro de la planilla)
      if (file) {
        const target = { draftId: res.data?.draftId, cedula: res.data?.cedula || payload.cedula }
        const mark = (status) => setDone((d) => (d?.name === saved.name && d?.photo === 'uploading' ? { ...d, photo: status } : d))
        uploadDigitizerPhoto(target, file)
          .then(mark)
          .catch(() => mark('failed'))
      }
    } catch (err) {
      if (queue && isUnreachable(err)) {
        queue.markOffline()
        keepHere(payload, name)
      } else setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setSaving(false)
    }
  }

  // Enter en la cédula pasa a Nombres (y la revisa); en lo demás, guarda
  function onKeyDown(e) {
    if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return
    if (e.target === cedulaRef.current) {
      e.preventDefault()
      const fields = [...e.currentTarget.querySelectorAll('input:not([type=hidden]):not([type=file]), select')]
      fields[fields.indexOf(e.target) + 1]?.focus()
    }
  }

  const noticeBox = notice && (
    <div role="status" className={`-mt-1 mb-3 rounded-card-sm border px-3 py-2 text-[13px] ${TONES[notice.tone]}`}>
      <p className="font-semibold">{notice.title}</p>
      {notice.text && <p className="text-ink-2 mt-0.5">{notice.text}</p>}
      {notice.mine && (
        <button type="button" onClick={() => onCorrect(check.cedula)} className="mt-1 text-accent font-medium">
          Corregir
        </button>
      )}
      {crossing && (
        <button
          type="button"
          onClick={recordCross}
          disabled={saving}
          className="mt-2 h-10 px-4 rounded-full bg-ink text-white text-[14px] font-semibold hover:opacity-90 disabled:opacity-40"
        >
          {saving ? 'Anotando…' : 'Anotar como cruce'}
        </button>
      )}
    </div>
  )

  return (
    <form
      onSubmit={submit}
      onKeyDown={onKeyDown}
      className="rounded-card bg-surface shadow-card-sm p-4 [&_input]:scroll-mt-20 [&_select]:scroll-mt-20"
      noValidate
    >
      {repeated && (
        <div role="alert" className="mb-3 rounded-card-sm border border-bad/50 bg-bad/10 px-3 py-2.5 text-[13px] text-ink">
          <p className="font-semibold">⚠ {repeated.title}</p>
          <p className="text-ink-2 mt-0.5">{repeated.text}</p>
        </div>
      )}
      {restored && (
        <p role="status" className="mb-3 rounded-card-sm bg-field px-3 py-2 text-[13px] text-ink-2">
          Recuperamos lo que estabas escribiendo antes de que se recargara la página.
        </p>
      )}
      {done?.cross && (
        <div role="status" className="mb-3 rounded-card-sm bg-ok/10 border border-ok/40 px-3 py-2 text-[13px] text-ink">
          <p>
            ✓ {done.already ? 'Ya estaba anotado como cruce' : 'Cruce anotado'}: <b>CC {done.cedula}</b>
            {done.owner ? ` sigue con ${titleCaseName(done.owner)}` : ''}.
          </p>
          <p className="text-ink-2 mt-0.5">Para este líder queda en «Cruzado no ingresado».</p>
        </div>
      )}
      {done?.queued && (
        <div role="status" className="mb-3 rounded-card-sm bg-amber-50 border border-amber-300 px-3 py-2 text-[13px] text-ink">
          <p>
            ✓ Guardado en este equipo: <b>{done.name}</b>
          </p>
          <p className="text-ink-2 mt-0.5">{queue?.offline ? 'Sin señal: se sube solo cuando vuelva.' : 'Se sube en un momento, en orden con lo demás.'}</p>
          <PhotoResult status={done.photo} />
        </div>
      )}
      {done && !done.cross && !done.queued && (
        <div role="status" className={`mb-3 rounded-card-sm border px-3 py-2 text-[13px] text-ink ${done.kept ? TONES.warn : 'bg-ok/10 border-ok/40'}`}>
          <p>
            ✓ {done.pending ? 'Guardado en tu planilla' : 'Guardado'}: <b>{done.name}</b>
          </p>
          {done.message && <p className={done.kept ? 'mt-1 font-medium' : 'text-ink-2 mt-0.5'}>{done.kept ? `⚠ ${done.message}` : done.message}</p>}
          <PhotoResult
            status={done.photo}
            failedText={done.pending ? 'La foto no subió: se guardó sin foto en tu planilla.' : 'La foto no subió: se guardó sin foto.'}
          />
        </div>
      )}
      {/* Mientras dice «Guardando…» no se escribe: al terminar, el formulario se limpia para el siguiente y borraría lo escrito */}
      <fieldset disabled={saving} aria-busy={saving} className="min-w-0 m-0 p-0 border-0">
      <PersonFields
        data={data}
        onChange={update}
        omit={config.omit}
        cedula={{ inputRef: cedulaRef, onBlur: checkCedula, notice: noticeBox }}
        required={required}
        missing={missing}
      />
      <PersonProblem data={data} />
      {!crossing && (
        <OptionalPhotoField
          file={photo}
          onChange={setPhoto}
          who={`este ${config.one}`}
          disabled={saving}
          required={required.includes('photo')}
          missing={missing.includes('photo')}
        />
      )}
      </fieldset>
      {missing.length > 0 && !crossing && (
        <div className="mb-2">
          <NoticeBox tone="bad" role="alert">
            {missingSummary(missing)}
          </NoticeBox>
        </div>
      )}
      {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
      {crossing ? (
        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-full bg-ink text-white text-[15px] font-semibold hover:opacity-90 disabled:opacity-40 transition"
        >
          {saving ? 'Anotando…' : 'Anotar como cruce'}
        </button>
      ) : (
        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
        >
          {saving ? 'Guardando…' : 'Guardar y seguir'}
        </button>
      )}
    </form>
  )
}

// Lo que ya hay en la planilla: lo suyo con «Corregir»; lo de otros, solo el nombre.
// Modo planilla: lo pendiente de revisar (lo suyo también se puede borrar) y,
// arriba de la lista (actions), su Excel: a mano aunque la lista sea larga.
// kept: lo guardado sin señal en este equipo, por subir.
function Entries({ config, entries, error, kept = [], offline, onCorrect, onRemove, inSheets, actions }) {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(ENTRIES_STEP)
  const waiting = !entries && !error && (offline ? OFFLINE_LIST : 'Cargando…')
  if (waiting && kept.length === 0) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[13px] text-ink-2">{waiting}</p>
  if (error && !entries && kept.length === 0) return <p className="rounded-card bg-surface shadow-card-sm p-4 text-[13px] text-bad">{error}</p>

  const list = entries ?? []
  const filtered = list.filter((e) => matchesPerson(e, query))
  const mine = list.filter((e) => e.mine).length
  return (
    <section className="rounded-card bg-surface shadow-card-sm p-4">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">
        {inSheets ? 'Sin revisar' : 'En esta planilla'} · {list.length.toLocaleString('es-CO')}
        {mine > 0 && mine < list.length && <span className="normal-case font-normal"> (tuyos {mine})</span>}
        {kept.length > 0 && <span className="normal-case font-normal text-amber-800"> · {kept.length.toLocaleString('es-CO')} por subir</span>}
      </p>
      {actions}
      {(error || waiting) && <p className={`text-[13px] mt-2 ${error === OFFLINE_LIST || waiting ? 'text-ink-2' : 'text-bad'}`}>{error || waiting}</p>}
      {kept.length > 0 && (
        <ul aria-label="Por subir" className="mt-1 divide-y divide-hairline">
          {kept.slice(0, ENTRIES_STEP).map((k) => (
            <li key={k.id} className="py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-medium text-ink truncate">{k.name}</p>
                <p className="text-[12px] text-ink-2 truncate">tú · CC {k.cedula}</p>
              </div>
              <span className="shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-300">
                por subir
              </span>
            </li>
          ))}
          {kept.length > ENTRIES_STEP && (
            <li className="py-2 text-[12px] text-ink-2">y {(kept.length - ENTRIES_STEP).toLocaleString('es-CO')} más por subir</li>
          )}
        </ul>
      )}
      {list.length > 8 && (
        <div className="mt-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar en la planilla…" />
        </div>
      )}
      {entries && list.length === 0 && kept.length === 0 && (
        <p className="text-[13px] text-ink-2 mt-2">
          {inSheets ? `Nada pendiente en tu planilla.` : `Todavía no hay ${config.many}.`} El primero que guardes aparece aquí.
        </p>
      )}
      <ul className="mt-1 divide-y divide-hairline">
        {filtered.slice(0, shown).map((e, i) => (
          <li key={e.cedula ?? `o-${i}`} className="py-2.5 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[14px] font-medium text-ink truncate">{e.name || '—'}</p>
              <p className="text-[12px] text-ink-2 truncate">
                {e.mine ? `tú · ${whenText(e.registeredAt)}` : e.by ? `por ${titleCaseName(e.by)}` : 'ya estaba'}
                {e.groupName ? ` · ${e.groupName}` : ''}
              </p>
            </div>
            {e.mine && (
              <button
                type="button"
                onClick={() => onCorrect(e)}
                className="shrink-0 h-9 px-3 rounded-full text-[13px] font-medium text-accent hover:bg-field"
              >
                Corregir
              </button>
            )}
            {e.mine && onRemove && (
              <button
                type="button"
                onClick={() => onRemove(e)}
                aria-label={`Borrar a ${e.name} de tu planilla`}
                className="shrink-0 h-9 px-2 rounded-full text-[13px] font-medium text-bad hover:bg-field"
              >
                Borrar
              </button>
            )}
          </li>
        ))}
      </ul>
      {filtered.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + ENTRIES_STEP)}
          className="mt-1 w-full h-10 text-[13px] font-medium text-accent"
        >
          Ver más ({(filtered.length - shown).toLocaleString('es-CO')})
        </button>
      )}
    </section>
  )
}

// Modo planilla: bajar el Excel de su planilla de este líder (normalmente la
// de hoy; si quedaron otras sin revisar de otros días, también). Con más de
// MANY_DAYS días sin revisar, un solo Excel con todo lo pendiente (en una
// hoja, del día más viejo al más nuevo) y los días por separado plegados:
// si el Admin se atrasa semanas, no se llena de botones.
const MANY_DAYS = 3

function SheetDownloads({ openSheets, columns }) {
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [showDays, setShowDays] = useState(false)
  const withRows = openSheets.filter((s) => s.total > 0)
  if (withRows.length === 0) return null
  const many = withRows.length > MANY_DAYS
  const pending = withRows.reduce((sum, s) => sum + s.total, 0)

  // list: las planillas que van en el archivo, todas en una hoja
  async function download(key, list) {
    setBusy(key)
    setError('')
    try {
      const ordered = [...list].sort((a, b) => a.day.localeCompare(b.day) || a.seq - b.seq)
      const [results, { saveSheetsExcel }] = await Promise.all([
        Promise.all(ordered.map((s) => api.get(`/digitizer/sheets/${s.id}/rows`))),
        import('../utils/digitizerSheetExcel.js'),
      ])
      const rows = results.flatMap((r) => r.data)
      const first = rows[0] ?? {}
      const [oldest, newest] = [ordered[0], ordered[ordered.length - 1]]
      const day = oldest.day === newest.day ? oldest.day : `${oldest.day} al ${newest.day}`
      saveSheetsExcel([{ title: first.leaderName, rows }], columns, sheetFileName({ ...first, day, seq: ordered.length === 1 ? oldest.seq : 1 }))
    } catch {
      setError('No se pudo descargar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(null)
    }
  }

  const dayText = (s) => `${dayLabel(s.day)}${s.seq > 1 ? ` (${s.seq}.ª)` : ''} · ${s.total.toLocaleString('es-CO')}`
  const dayButton = (s, small) => (
    <button
      key={s.id}
      type="button"
      onClick={() => download(s.id, [s])}
      disabled={busy !== null}
      className={
        small
          ? 'w-full min-h-11 px-3 flex items-center justify-between gap-2 rounded-card-sm text-left text-[14px] text-ink hover:bg-field disabled:opacity-60'
          : 'w-full h-11 rounded-full bg-ok text-white text-[14px] font-semibold disabled:opacity-60'
      }
    >
      {small ? (
        <>
          <span>{dayText(s)}</span>
          <span className="text-[13px] font-medium text-ok">{busy === s.id ? 'Preparando…' : '⬇ Excel'}</span>
        </>
      ) : busy === s.id ? (
        'Preparando…'
      ) : withRows.length === 1 ? (
        '⬇ Descargar Excel de esta planilla'
      ) : (
        `⬇ Excel · ${dayText(s)}`
      )}
    </button>
  )

  return (
    <div className="mt-2 pb-3 mb-1 border-b border-hairline space-y-2">
      {many ? (
        <>
          <p className="text-[12px] text-ink-2">
            {withRows.length} días sin revisar (desde el {dayLabel(withRows[withRows.length - 1].day).replace(/^(Hoy|Ayer), /, '')}). Si se
            acumulan, avísale al admin.
          </p>
          <button
            type="button"
            onClick={() => download('all', withRows)}
            disabled={busy !== null}
            className="w-full h-11 rounded-full bg-ok text-white text-[14px] font-semibold disabled:opacity-60"
          >
            {busy === 'all' ? 'Preparando…' : `⬇ Excel de todo lo pendiente · ${pending.toLocaleString('es-CO')}`}
          </button>
          <button
            type="button"
            onClick={() => setShowDays((v) => !v)}
            aria-expanded={showDays}
            className="w-full h-10 text-[13px] font-medium text-accent"
          >
            {showDays ? 'Ocultar los días' : `Ver por día (${withRows.length})`}
          </button>
          {showDays && <div className="rounded-card-sm border border-hairline divide-y divide-hairline">{withRows.map((s) => dayButton(s, true))}</div>}
        </>
      ) : (
        withRows.map((s) => dayButton(s, false))
      )}
      {error && <p className="text-[12px] text-bad">{error}</p>}
    </div>
  )
}

// Corregir algo que digitó él mismo (la cédula no se cambia)
function CorrectSheet({ entry, config, onClose, onSaved }) {
  const [data, setData] = useState(() => {
    const start = {}
    for (const key of Object.keys(EMPTY)) start[key] = entry[key] ?? ''
    return start
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function update(key, value) {
    setData((prev) => ({ ...prev, [key]: value }))
  }

  const canSave = data.firstName.trim() && data.lastName.trim() && !personProblem(data) && !saving

  async function save(e) {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      const url = entry.draft ? `/digitizer/drafts/${entry.id}` : `/digitizer/people/${encodeURIComponent(entry.cedula)}`
      await api.patch(url, correctionPayload(data, config.omit))
      onSaved()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar la corrección')
      setSaving(false)
    }
  }

  return (
    <Sheet title="Corregir" subtitle={entry.name} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <PersonFields data={data} onChange={update} omit={config.omit} cedula={{ readOnly: true }} />
        <PersonProblem data={data} />
        {error && <p className="text-[13px] text-bad mb-2">{error}</p>}
        <button
          type="submit"
          disabled={!canSave}
          className="w-full h-11 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-40 transition"
        >
          {saving ? 'Guardando…' : 'Guardar corrección'}
        </button>
      </form>
    </Sheet>
  )
}

export default DigitizerPlanilla
