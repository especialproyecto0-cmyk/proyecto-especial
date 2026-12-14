import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import { backupIcon, backupTitle, campaignOptions, ofText, whenText } from '../utils/backupList.js'
import {
  STATUS_TEXT,
  defaultFields,
  foundText,
  notRestoredRows,
  parseCedulas,
  roleText,
  showValue,
  totalsText,
  usefulFind,
} from '../utils/personRestore.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Super Admin › Respaldos › «Restaurar personas»: traer de un respaldo a una
// persona (o una lista) sin restaurar toda la campaña. Lo demás de la campaña
// no cambia. Por pasos:
//   1. A quién: una cédula, o una lista pegada o en un archivo.
//   2. De qué respaldo: con una cédula, la app busca en cuál está (del más
//      nuevo al más viejo); con una lista, se escoge.
//   3. Comparar y escoger: sus datos (campo por campo con una persona), su
//      lugar, lo que tenía debajo y su cuenta. Antes de guardar se ve qué pasaría.
//   4. Listo: lo que volvió y lo que no (con su Excel).
// Ver backend-eve/src/backups/person-restore.service.ts.

const btn = 'h-11 px-4 rounded-lg text-[15px] font-semibold disabled:opacity-50'
const primary = `${btn} bg-purple-600 text-white hover:bg-purple-700`
const ghost = `${btn} border border-gray-300 text-gray-800 bg-white hover:bg-gray-50`
const field =
  'w-full h-11 border border-gray-300 rounded-lg px-3 text-[16px] bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
const TONE = { gain: 'text-green-700', warn: 'text-amber-700', same: 'text-gray-500' }
const STEPS = ['A quién', 'De qué respaldo', 'Qué traer', 'Listo']

// live: las campañas de hoy. Solo a esas se les pueden devolver personas (una
// eliminada se trae entera, con «Restaurar…» en su respaldo).
function PersonRestoreSheet({ backups, live, now, initialBackup, onClose, onRestored }) {
  const campaigns = useMemo(() => campaignOptions(backups, live).current, [backups, live])
  const [step, setStep] = useState(1)
  const [campaignId, setCampaignId] = useState(() =>
    initialBackup
      ? (initialBackup.campaigns.find((c) => campaigns.some((o) => o.id === c.id))?.id ?? null)
      : (campaigns[0]?.id ?? null),
  )
  const [mode, setMode] = useState('one')
  const [cedula, setCedula] = useState('')
  const [listText, setListText] = useState('')
  const [backupId, setBackupId] = useState(initialBackup?.id ?? null)
  const [search, setSearch] = useState({}) // id → { state: 'checking' | 'found' | 'absent' | 'error', name, roles }
  const [searching, setSearching] = useState(false)
  const [choice, setChoice] = useState({ data: true, place: true, moveBack: false, below: false, account: true })
  const [fields, setFields] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const stopSearch = useRef(false)
  const fileRef = useRef(null)

  const cedulas = mode === 'one' ? parseCedulas(cedula).slice(0, 1) : parseCedulas(listText)
  const withCampaign = backups.filter((b) => b.campaigns.some((c) => c.id === campaignId))
  const chosen = backups.find((b) => b.id === backupId) ?? null
  const person = preview?.people?.[0] ?? null

  // 2. Con una cédula: buscar en cuál está, del más nuevo al más viejo, hasta dar con ella
  async function findIt(from = 0) {
    stopSearch.current = false
    setSearching(true)
    for (const b of withCampaign.slice(from)) {
      if (stopSearch.current) break
      setSearch((s) => ({ ...s, [b.id]: { state: 'checking' } }))
      try {
        const res = await api.get(`/platform/backups/${b.id}/person`, { params: { campaign: campaignId, cedula: cedulas[0] } })
        setSearch((s) => ({ ...s, [b.id]: { state: usefulFind(res.data) ? 'found' : 'absent', ...res.data } }))
        if (usefulFind(res.data)) {
          setBackupId(b.id)
          break
        }
      } catch {
        setSearch((s) => ({ ...s, [b.id]: { state: 'error' } }))
      }
    }
    setSearching(false)
  }

  async function loadPreview(nextChoice = choice, nextFields = fields) {
    setBusy(true)
    setError('')
    try {
      const res = await api.post(`/platform/backups/${backupId}/people/preview`, {
        campaignId,
        cedulas,
        choice: { ...nextChoice, fields: mode === 'one' ? nextFields : null },
      })
      setPreview(res.data)
      if (mode === 'one' && nextFields === null) setFields(defaultFields(res.data.people[0]))
      return res.data
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo leer el respaldo. Inténtalo de nuevo.')
      return null
    } finally {
      setBusy(false)
    }
  }

  function toChoose() {
    setFields(null)
    setStep(3)
    loadPreview(choice, null)
  }
  function changeChoice(key, value) {
    const next = { ...choice, [key]: value }
    setChoice(next)
    loadPreview(next, fields)
  }
  function toggleField(key) {
    const next = fields.includes(key) ? fields.filter((f) => f !== key) : [...fields, key]
    setFields(next)
    loadPreview(choice, next)
  }

  async function restore() {
    const t = preview?.totals
    const ok = await confirm({
      title: mode === 'one' ? `¿Restaurar a ${person?.name ?? cedulas[0]}?` : `¿Restaurar ${t?.touched ?? 0} personas?`,
      message: `Se traen del respaldo ${ofText(chosen.createdAt, now)}. Antes se guarda un respaldo de cómo está hoy la campaña. Lo demás de la campaña no cambia.`,
      confirmLabel: 'Restaurar',
    })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      const res = await api.post(`/platform/backups/${backupId}/people/restore`, {
        campaignId,
        cedulas,
        choice: { ...choice, fields: mode === 'one' ? fields : null },
      })
      setResult(res.data)
      setStep(4)
      onRestored?.()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo restaurar. No se cambió nada.')
    } finally {
      setBusy(false)
    }
  }

  async function readFile(file) {
    if (!file) return
    try {
      let text
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const XLSX = await import('xlsx')
        const book = XLSX.read(await file.arrayBuffer(), { type: 'array' })
        text = book.SheetNames.map((s) => XLSX.utils.sheet_to_csv(book.Sheets[s])).join('\n')
      } else text = await file.text()
      setListText((prev) => `${prev}${prev ? '\n' : ''}${text}`)
    } catch {
      setError('No se pudo leer ese archivo. Usa un Excel o pega las cédulas.')
    }
  }

  async function downloadNotRestored() {
    const XLSX = await import('xlsx')
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(notRestoredRows(result.skipped, result.kept), { header: ['CEDULA', 'NOMBRE', 'MOTIVO'] }),
      'No se trajeron',
    )
    XLSX.writeFile(book, `No se restauraron - ${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`)
  }

  // Al cerrar, la búsqueda deja de pedir respaldos
  useEffect(
    () => () => {
      stopSearch.current = true
    },
    [],
  )

  // Desde el respaldo de una campaña que ya no existe (o sin ninguna campaña de hoy con respaldos)
  if (campaignId === null)
    return (
      <Sheet title="Restaurar personas" onClose={onClose}>
        <p className="text-sm text-gray-700">
          {initialBackup
            ? 'Esa campaña se eliminó: para traerla, usa «Restaurar…» en su respaldo.'
            : 'Ninguna campaña de hoy tiene respaldos todavía.'}
        </p>
        <button type="button" onClick={onClose} className={`${ghost} mt-4 w-full`}>
          Entendido
        </button>
      </Sheet>
    )

  return (
    <Sheet title="Restaurar personas" subtitle={`Paso ${step} de 4 · ${STEPS[step - 1]}`} onClose={busy ? () => {} : onClose} wide>
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Trae de un respaldo a una persona, o a una lista, sin restaurar toda la campaña: sirve para un borrado por error o para devolver
            datos que se editaron mal. Lo demás de la campaña no cambia.
          </p>
          <label className="block text-sm text-gray-700">
            Campaña
            <select value={campaignId ?? ''} onChange={(e) => setCampaignId(Number(e.target.value))} className={`${field} mt-1`}>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2" role="radiogroup" aria-label="Cuántas">
            {[
              ['one', 'Una persona'],
              ['list', 'Una lista'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={mode === id}
                onClick={() => setMode(id)}
                className={`flex-1 h-11 rounded-lg text-sm ${mode === id ? 'border-2 border-purple-600 bg-purple-50 text-purple-700 font-semibold' : 'border border-gray-300 text-gray-700'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === 'one' ? (
            <label className="block text-sm text-gray-700">
              Cédula
              <input
                value={cedula}
                onChange={(e) => setCedula(e.target.value)}
                inputMode="numeric"
                placeholder="Ej. 1045000000"
                className={`${field} mt-1`}
              />
            </label>
          ) : (
            <div className="space-y-2">
              <label className="block text-sm text-gray-700">
                Cédulas (pégalas de un Excel, una por línea o separadas por comas)
                <textarea
                  value={listText}
                  onChange={(e) => setListText(e.target.value)}
                  rows={6}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-[15px] mt-1 font-mono"
                />
              </label>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                className="hidden"
                aria-label="Archivo con las cédulas"
                onChange={(e) => readFile(e.target.files?.[0]).finally(() => (e.target.value = ''))}
              />
              <div className="flex items-center gap-3 text-sm">
                <button type="button" onClick={() => fileRef.current?.click()} className="text-purple-700 font-medium hover:underline">
                  ⬆ Subir un Excel con las cédulas
                </button>
                <span className="text-gray-500">{cedulas.length.toLocaleString('es-CO')} cédulas</span>
              </div>
            </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="button"
            disabled={!campaignId || cedulas.length === 0}
            onClick={() => {
              setError('')
              setStep(2)
              if (mode === 'one' && !initialBackup) {
                setSearch({})
                setBackupId(null)
                findIt(0)
              } else if (!backupId) setBackupId(withCampaign[0]?.id ?? null)
            }}
            className={`${primary} w-full`}
          >
            Seguir
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            {mode === 'one'
              ? searching
                ? `Buscando la cédula ${cedulas[0]}, del respaldo más nuevo al más viejo…`
                : backupId
                  ? 'Estaba en el respaldo marcado. Puedes escoger otro más viejo.'
                  : 'Escoge de qué respaldo traerla.'
              : 'Escoge de qué respaldo traerlas. Si se borraron con una acción, usa el «Antes de…» de esa acción.'}
          </p>
          <ul className="space-y-1.5 max-h-[45vh] overflow-y-auto" role="radiogroup" aria-label="Respaldos">
            {withCampaign.map((b) => {
              const s = search[b.id]
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={backupId === b.id}
                    onClick={() => setBackupId(b.id)}
                    className={`w-full text-left rounded-lg px-3 py-2.5 ${backupId === b.id ? 'border-2 border-purple-600 bg-purple-50' : 'border border-gray-200 hover:bg-gray-50'}`}
                  >
                    <span className="block text-sm font-medium text-gray-800">
                      {backupIcon(b)} {whenText(b.createdAt, now)} · {backupTitle(b)}
                    </span>
                    {s && (
                      <span
                        className={`block text-xs mt-0.5 ${s.state === 'found' ? 'text-green-700' : s.state === 'error' ? 'text-red-600' : 'text-gray-500'}`}
                      >
                        {s.state === 'checking' ? 'Buscando…' : s.state === 'error' ? 'No se pudo leer' : foundText(s)}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
          {mode === 'one' && !searching && Object.keys(search).length > 0 && Object.keys(search).length < withCampaign.length && (
            <button
              type="button"
              onClick={() => findIt(Object.keys(search).length)}
              className="text-sm text-purple-700 font-medium hover:underline"
            >
              Buscar en los más viejos
            </button>
          )}
          {searching && (
            <button type="button" onClick={() => (stopSearch.current = true)} className="text-sm text-gray-600 hover:underline">
              Detener la búsqueda
            </button>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setStep(1)} className={ghost}>
              Atrás
            </button>
            <button type="button" disabled={!backupId || searching} onClick={toChoose} className={`${primary} flex-1`}>
              Seguir
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">Del respaldo {chosen ? ofText(chosen.createdAt, now) : ''}</p>
          {!preview && busy && <p className="text-sm text-gray-500">Leyendo el respaldo…</p>}
          {preview && mode === 'one' && person && <PersonCompare person={person} fields={fields ?? []} onToggle={toggleField} />}
          {preview && mode === 'list' && <p className="text-sm text-gray-700">{listFoundText(preview)}</p>}
          {preview && (person ? person.status !== 'notInBackup' : preview.found > 0) && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-gray-800 mb-1">Qué traer</legend>
              {mode === 'list' && (
                <Check
                  on={choice.data}
                  onChange={(v) => changeChoice('data', v)}
                  label="Sus datos de antes (solo los que estaban escritos)"
                />
              )}
              <Check
                on={choice.place}
                onChange={(v) => changeChoice('place', v)}
                label="Su lugar, si hoy no lo tiene (afiliado de…, líder de…)"
              />
              <Check
                on={choice.moveBack}
                onChange={(v) => changeChoice('moveBack', v)}
                disabled={!choice.place}
                label="Y si hoy está con otro líder o coordinador, moverlo de vuelta"
              />
              {(mode === 'list' || person?.below.leaders > 0 || person?.below.affiliates > 0) && (
                <Check
                  on={choice.below}
                  onChange={(v) => changeChoice('below', v)}
                  label={
                    person
                      ? `También lo que tenía debajo (${[person.below.leaders && `${person.below.leaders} líderes`, person.below.affiliates && `${person.below.affiliates} afiliados`].filter(Boolean).join(' y ')})`
                      : 'También lo que tenía debajo cada líder o coordinador de la lista'
                  }
                />
              )}
              <Check
                on={choice.account}
                onChange={(v) => changeChoice('account', v)}
                label="Su cuenta (usuario y clave como estaban), si hoy no tiene. Vuelve suspendida: si debe seguir, el Admin la reactiva en Credenciales"
              />
            </fieldset>
          )}
          {preview && <Totals preview={preview} busy={busy} />}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setStep(2)} disabled={busy} className={ghost}>
              Atrás
            </button>
            <button
              type="button"
              onClick={restore}
              disabled={busy || !preview || preview.totals.touched === 0}
              className={`${primary} flex-1`}
            >
              {busy && preview ? 'Un momento…' : 'Restaurar'}
            </button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="space-y-3">
          <p className="text-[15px] font-semibold text-green-700">✓ Restaurado</p>
          <ul className="text-sm text-gray-800 space-y-1">
            {totalsText(result.totals, true).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {result.photosMissing > 0 && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {result.photosMissing === 1 ? '1 foto ya no estaba' : `${result.photosMissing} fotos ya no estaban`} en Amazon: volvieron sin
              foto.
            </p>
          )}
          <p className="text-sm text-gray-600">En la ficha de cada una queda anotado de qué respaldo volvió.</p>
          {result.skipped.length + result.kept.length > 0 && (
            <button type="button" onClick={downloadNotRestored} className={ghost}>
              ⬇ Bajar las {(result.skipped.length + result.kept.length).toLocaleString('es-CO')} que no se trajeron o se dejaron así
            </button>
          )}
          <button type="button" onClick={onClose} className={`${primary} w-full`}>
            Listo
          </button>
        </div>
      )}
      {confirmDialog}
    </Sheet>
  )
}

// «De 300 cédulas, 296 estaban en ese respaldo» (con el singular bien)
function listFoundText(preview) {
  const total = preview.requested.toLocaleString('es-CO')
  const found = preview.found.toLocaleString('es-CO')
  return `De ${total} ${preview.requested === 1 ? 'cédula' : 'cédulas'}, ${found} ${preview.found === 1 ? 'estaba' : 'estaban'} en ese respaldo.`
}

// Una persona: en el respaldo y hoy, campo por campo, con qué traer
function PersonCompare({ person, fields, onToggle }) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[15px] font-semibold text-gray-900">
          {titleCaseName(person.name)} <span className="font-normal text-gray-500">· CC {person.cedula}</span>
        </p>
        <p
          className={`text-sm ${person.status === 'gone' ? 'text-green-700' : person.status === 'notInBackup' ? 'text-red-600' : 'text-gray-600'}`}
        >
          {STATUS_TEXT[person.status]}
        </p>
      </div>
      {person.status !== 'notInBackup' && (
        <>
          {person.existsNow && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="py-1 pr-2 font-medium">Traer</th>
                    <th className="py-1 pr-2 font-medium">Dato</th>
                    <th className="py-1 pr-2 font-medium">En el respaldo</th>
                    <th className="py-1 font-medium">Hoy</th>
                  </tr>
                </thead>
                <tbody>
                  {person.fields.map((f) => (
                    <tr key={f.key} className={`border-t border-gray-100 ${f.differs ? '' : 'text-gray-400'}`}>
                      <td className="py-1.5 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Traer ${f.label}`}
                          checked={fields.includes(f.key)}
                          disabled={!f.differs}
                          onChange={() => onToggle(f.key)}
                          className="w-4 h-4 accent-purple-600"
                        />
                      </td>
                      <td className="py-1.5 pr-2">{f.label}</td>
                      <td className={`py-1.5 pr-2 ${f.differs ? 'font-medium text-gray-900' : ''}`}>{showValue(f.backup)}</td>
                      <td className="py-1.5">{showValue(f.now)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {person.roles.length > 0 && (
            <ul className="text-sm space-y-1">
              {person.roles.map((r) => {
                const t = roleText(r)
                return (
                  <li key={r.role}>
                    {t.was} · <span className={TONE[t.tone]}>{t.now}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {person.account.backup && (
            <p className="text-sm text-gray-700">
              Cuenta: <span className="font-mono">{person.account.backup}</span>
              {person.account.now ? ' · hoy tiene cuenta' : ' · hoy no tiene: vuelve'}
            </p>
          )}
        </>
      )}
    </div>
  )
}

function Check({ on, onChange, label, disabled = false }) {
  return (
    <label className={`flex items-start gap-2.5 text-sm ${disabled ? 'text-gray-400' : 'text-gray-800'}`}>
      <input
        type="checkbox"
        checked={on}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="w-5 h-5 mt-px shrink-0 accent-purple-600"
      />
      <span>{label}</span>
    </label>
  )
}

// Lo que pasaría al restaurar (se recalcula con cada cambio)
function Totals({ preview, busy }) {
  const lines = totalsText(preview.totals)
  const notDone = preview.skipped.length + preview.kept.length
  return (
    <div className={`rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5 text-sm ${busy ? 'opacity-60' : ''}`} aria-live="polite">
      {lines.length === 0 ? (
        <p className="text-gray-600">Con lo marcado no cambiaría nada.</p>
      ) : (
        <ul className="text-gray-800 space-y-0.5">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {notDone > 0 && (
        <ul className="mt-1.5 text-amber-800 space-y-0.5">
          {[...preview.skipped, ...preview.kept].slice(0, 5).map((s) => (
            <li key={`${s.cedula}-${s.reason}`}>
              {titleCaseName(s.name)}: {s.reason}
            </li>
          ))}
          {notDone > 5 && <li>… y {(notDone - 5).toLocaleString('es-CO')} más (al terminar puedes bajar la lista)</li>}
        </ul>
      )}
    </div>
  )
}

export default PersonRestoreSheet
