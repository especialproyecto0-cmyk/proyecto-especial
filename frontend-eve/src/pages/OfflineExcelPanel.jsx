import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import { loadNeighborhoods } from '../hooks/useNeighborhoods.js'
import { CHECK_KINDS, chunks, importSummary, toUploadCount, uploadLabel } from '../utils/offlineExcel.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { addedMunicipalities, chosenMunicipality, cityChoicesFor, excelMunicipalities, undecidedCities } from '../utils/municipalities.js'
import useCityOptions from '../hooks/useCityOptions.js'
import ExcelCityChoices from './ExcelCityChoices.jsx'
import { fileTooBig, OFFLINE_EXCEL_MAX_MB } from '../utils/uploadLimit.js'

const card = 'rounded-card bg-surface shadow-card-sm p-4 sm:p-5'
const primary = 'h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover disabled:opacity-40'
const fmt = (n) => Number(n ?? 0).toLocaleString('es-CO')
const TONES = {
  ok: 'bg-ok/10 text-ink',
  warn: 'bg-warn/10 text-ink',
  muted: 'bg-field text-ink',
  bad: 'bg-bad/10 text-ink',
}
const LIST_STEP = 100

// Digitar sin internet: 1) con internet, bajar la plantilla de Excel (con sus
// líderes, barrios y ciudades en listas); 2) cuando vuelve, subir el Excel
// lleno: primero se revisa (qué entra, qué ya estaba, cruces y errores, sin
// guardar nada) y después se sube de a pocas filas. Las filas con error se
// bajan en otro Excel para corregirlas y volver a subirlo.
// digitizer: null = el digitador que entró; { personCedula, name } = el
// Admin, a su nombre (queda «Digitado por» él). name: de quién es la plantilla.
function OfflineExcelPanel({ digitizer = null, name = '', campaign = '' }) {
  const base = digitizer ? `/digitizers/${encodeURIComponent(digitizer.personCedula)}` : '/digitizer'
  const own = !digitizer
  const who = titleCaseName(name)
  const [leaders, setLeaders] = useState(null)
  const [building, setBuilding] = useState(false)
  const [templateError, setTemplateError] = useState('')
  const [fileName, setFileName] = useState('')
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState(null) // la revisión (ver DigitizersService.excelCheck)
  const [checkError, setCheckError] = useState('')
  const [progress, setProgress] = useState(null) // { done, total } mientras sube
  const [results, setResults] = useState(null) // lo que pasó al subir
  const [uploadError, setUploadError] = useState('')
  // Lo decidido para las ciudades que no son de la lista (ver ExcelCityChoices)
  const [cityChoices, setCityChoices] = useState({})
  // Las ciudades que agregó el Super Admin también cuentan como de la lista
  const cityOptions = useCityOptions()
  const fileRef = useRef(null)

  useEffect(() => {
    api
      .get(`${base}/leaders`)
      .then((res) => setLeaders(res.data))
      .catch(() => setLeaders([]))
  }, [base])

  // La plantilla (o, con rows, el Excel de las filas con error para corregir)
  async function download(rows = []) {
    setBuilding(true)
    setTemplateError('')
    try {
      const [{ names }, { allColombianCities }, { downloadTemplate }] = await Promise.all([
        loadNeighborhoods().catch(() => ({ names: [] })),
        import('../utils/colombiaCities.js'),
        import('../utils/offlineTemplate.js'),
      ])
      await downloadTemplate({
        name: who || 'digitador',
        campaign,
        leaders: leaders ?? [],
        barrios: names ?? [],
        cities: [...allColombianCities, ...addedMunicipalities()],
        rows,
        forAdmin: !own,
      })
    } catch {
      setTemplateError('No se pudo armar el Excel. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setBuilding(false)
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setFileName(file.name)
    setCheck(null)
    setCityChoices({})
    setResults(null)
    setCheckError('')
    setUploadError('')
    // El Excel de «Digitar sin internet» tiene su tope (10 MB): se avisa antes de mandarlo
    const tooBig = fileTooBig(file, OFFLINE_EXCEL_MAX_MB)
    if (tooBig) {
      setCheckError(tooBig)
      return
    }
    setChecking(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const { data } = await api.post(`${base}/excel/check`, form)
      setCheck(data)
    } catch (err) {
      setCheckError(err.response?.data?.message || 'No se pudo revisar el archivo. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setChecking(false)
    }
  }

  async function upload() {
    // Cada fila con la ciudad que se decidió (las que no son de la lista)
    const choices = cityCheck?.unknown.length ? cityChoicesFor(cityCheck.unknown, cityChoices) : {}
    const rows = (check?.rows ?? []).map((row) => ({ ...row, municipality: chosenMunicipality(row.municipality, choices) }))
    if (rows.length === 0) return
    const done = []
    setUploadError('')
    setProgress({ done: 0, total: rows.length })
    try {
      for (const part of chunks(rows)) {
        const { data } = await api.post(`${base}/excel/import`, { rows: part })
        done.push(...data.results)
        setProgress({ done: done.length, total: rows.length })
      }
      setResults({ list: done, inSheets: check.mode === 'sheets' })
      setCheck(null)
    } catch (err) {
      if (done.length) setResults({ list: done, inSheets: check.mode === 'sheets' })
      setUploadError(
        `${err.response?.data?.message || 'Se cortó la conexión.'} Vuelve a escoger el mismo archivo: lo que ya entró sale como «Ya estaba».`,
      )
    } finally {
      setProgress(null)
    }
  }

  const inSheets = check?.mode === 'sheets'
  // Las ciudades de lo que se va a subir contra la lista (de nuevo si llegan las agregadas)
  const cityCheck = useMemo(
    () => (check ? excelMunicipalities(check.rows ?? [], (row) => row.municipality) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cityOptions: al llegar las agregadas, se vuelve a revisar
    [check, cityOptions],
  )
  const citiesPending = cityCheck ? undecidedCities(cityCheck.unknown, cityChoices) : 0
  const errorRows = check?.errors ?? []
  return (
    <div className="space-y-3">
      <section className={card} aria-labelledby="sin-internet-plantilla">
        <h3 id="sin-internet-plantilla" className="text-[17px] font-semibold text-ink">
          1. Antes, con internet: baja la plantilla
        </h3>
        {leaders === null ? (
          <p className="text-[13px] text-ink-2 mt-1">Cargando…</p>
        ) : leaders.length === 0 ? (
          <p className="text-[13px] text-ink-2 mt-1">
            {own ? 'Todavía no tienes líderes asignados: pídele al admin que te asigne.' : `${who} todavía no tiene líderes asignados.`}
          </p>
        ) : (
          <>
            <p className="text-[13px] text-ink-2 mt-1">
              Un Excel con {own ? 'tus' : 'sus'} {fmt(leaders.length)} {leaders.length === 1 ? 'líder' : 'líderes'}, los barrios y las ciudades
              en listas para escoger.{' '}
              {own
                ? 'Guárdalo en el computador: si se va el internet, digita en la hoja «Digitar».'
                : `Pásaselo a ${who} (por USB, WhatsApp o correo) antes de que se vaya el internet.`}
            </p>
            <button type="button" onClick={() => download()} disabled={building} className={`${primary} mt-3`}>
              {building ? 'Armando el Excel…' : 'Bajar la plantilla'}
            </button>
          </>
        )}
        {templateError && (
          <p role="alert" className="text-[13px] text-bad mt-2">
            {templateError}
          </p>
        )}
      </section>

      <section className={card} aria-labelledby="sin-internet-subir">
        <h3 id="sin-internet-subir" className="text-[17px] font-semibold text-ink">
          2. Cuando vuelva el internet: sube el Excel
        </h3>
        <p className="text-[13px] text-ink-2 mt-1">
          Antes de guardar nada te muestra qué entra, qué ya estaba, los cruces y los errores.
          {!own && ` Lo que subas aquí queda «Digitado por» ${who}, como si lo hubiera digitado en la app.`}
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={onFile}
          className="sr-only"
          aria-label="Escoger el Excel"
          tabIndex={-1}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={checking || !!progress}
          className="mt-3 h-11 px-5 rounded-full border border-hairline text-[15px] font-medium text-ink hover:bg-field disabled:opacity-40"
        >
          {checking ? `Revisando ${fileName}…` : 'Escoger el Excel'}
        </button>
        {checkError && (
          <p role="alert" className="text-[13px] text-bad mt-2">
            {checkError}
          </p>
        )}

        {check && (
          <div className="mt-4 space-y-3">
            <p className="text-[13px] text-ink-2">
              <b className="text-ink">{fileName}</b> · {fmt(check.results.length)} {check.results.length === 1 ? 'fila' : 'filas'}
              {!own && ` · a nombre de ${titleCaseName(check.digitizer)}`}
            </p>
            {inSheets && (
              <p className="text-[13px] rounded-card-sm border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2">
                Modo planilla: lo nuevo queda en la planilla para que el admin la revise, igual que lo que se digita en la app.
              </p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(CHECK_KINDS).map(([kind, { label, tone }]) => (
                <div key={kind} className={`rounded-card-sm px-3 py-2 ${TONES[tone]}`}>
                  <p className="text-[20px] font-semibold leading-tight">{fmt(check.counts[kind])}</p>
                  <p className="text-[13px] text-ink-2">{label}</p>
                </div>
              ))}
            </div>

            {check.counts.error > 0 && (
              <RowList
                title={`Con error (${fmt(check.counts.error)}): no se suben`}
                rows={check.results.filter((r) => r.kind === 'error')}
                open
                footer={
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => download(errorRows.map((r) => ({ ...r })))}
                      disabled={building}
                      className="h-10 px-4 rounded-full border border-hairline text-[14px] font-medium text-ink hover:bg-field disabled:opacity-40"
                    >
                      {building ? 'Armando el Excel…' : 'Bajar las filas con error para corregirlas'}
                    </button>
                    <p className="text-[12px] text-ink-2 mt-1">Corrígelas en ese archivo y súbelo aquí: las demás no se pierden.</p>
                  </div>
                }
              />
            )}
            {check.counts.cross > 0 && (
              <RowList
                title={`Cruces (${fmt(check.counts.cross)}): ya son de otro líder`}
                note="No se le quitan a su líder: al subir quedan como «Cruzado no ingresado» para el líder de la fila."
                rows={check.results.filter((r) => r.kind === 'cross')}
              />
            )}
            {check.counts.same > 0 && (
              <RowList title={`Ya estaban (${fmt(check.counts.same)}): no se repiten`} rows={check.results.filter((r) => r.kind === 'same')} />
            )}

            {cityCheck && <ExcelCityChoices check={cityCheck} choices={cityChoices} onChange={setCityChoices} />}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={upload}
                disabled={!!progress || toUploadCount(check.counts) === 0 || citiesPending > 0}
                className={primary}
              >
                {progress ? `Subiendo ${fmt(progress.done)} de ${fmt(progress.total)}…` : uploadLabel(check.counts, inSheets)}
              </button>
              <button
                type="button"
                onClick={() => setCheck(null)}
                disabled={!!progress}
                className="h-11 px-4 text-[15px] text-accent hover:text-accent-hover disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
            {progress && (
              <div
                role="progressbar"
                aria-label="Subiendo"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.done}
                className="h-2 rounded-full bg-hairline overflow-hidden"
              >
                <div className="h-full bg-accent transition-all" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
              </div>
            )}
          </div>
        )}

        {uploadError && (
          <p role="alert" className="text-[13px] text-bad mt-3">
            {uploadError}
          </p>
        )}
        {results && (
          <div role="status" className="mt-4 rounded-card-sm bg-ok/10 border border-ok/40 px-3 py-2.5">
            <p className="text-[15px] text-ink font-semibold">✓ {importSummary(results.list, results.inSheets)}</p>
            {results.list.some((r) => r.kind === 'error') && (
              <RowList title="Con error al subir" rows={results.list.filter((r) => r.kind === 'error')} open />
            )}
            {/* Entraron, pero ya estaban en la base: sin rol quedan con lo del Excel; con otro rol, sus datos no cambian */}
            {results.list.some(alreadyInBase) && (
              <RowList title={`Ya estaban en la base (${fmt(results.list.filter(alreadyInBase).length)})`} rows={results.list.filter(alreadyInBase)} />
            )}
          </div>
        )}
      </section>
    </div>
  )
}

const alreadyInBase = (r) => (r.kind === 'created' || r.kind === 'pending') && !!r.message

// Una lista plegable de filas: «Fila 12 · CC 123 · NOMBRE — qué pasó»
function RowList({ title, note, rows, open = false, footer = null }) {
  const [shown, setShown] = useState(LIST_STEP)
  return (
    <details open={open} className="rounded-card-sm border border-hairline px-3 py-2">
      <summary className="cursor-pointer text-[14px] font-semibold text-ink min-h-9 flex items-center">{title}</summary>
      {note && <p className="text-[12px] text-ink-2 mb-1">{note}</p>}
      <ul className="divide-y divide-hairline">
        {rows.slice(0, shown).map((r) => (
          <li key={`${r.line}-${r.cedula}`} className="py-1.5 text-[13px]">
            <span className="text-ink-2">Fila {r.line}</span>
            {r.cedula && <span className="text-ink-2"> · CC {r.cedula}</span>}
            {r.name && <span className="text-ink"> · {titleCaseName(r.name)}</span>}
            <span className="block text-ink">{r.message}</span>
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <button type="button" onClick={() => setShown((s) => s + LIST_STEP)} className="h-9 text-[13px] font-medium text-accent">
          Ver {fmt(Math.min(LIST_STEP, rows.length - shown))} más de {fmt(rows.length)}
        </button>
      )}
      {footer}
    </details>
  )
}

export default OfflineExcelPanel
