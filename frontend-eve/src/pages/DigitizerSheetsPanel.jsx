import { useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import DigitizerExcelColumns from './DigitizerExcelColumns.jsx'
import { SearchBox, Segmented, Stat, control } from './assignmentsUi.jsx'
import { TriCheckbox } from './ListControls.jsx'
import {
  DEFAULT_COLUMNS,
  affiliatesText,
  colombiaDay,
  combinedFileName,
  dayLabel,
  groupByDay,
  integratedText,
  pendingTotals,
  sheetFileName,
  sheetsText,
  stateText,
} from '../utils/digitizerSheets.js'
import { keysState, toggleKeys } from '../utils/leaderSelection.js'
import { foldText } from '../utils/affiliateSearch.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Cargas › Digitadores › Planillas (modo planilla, ver
// backend-eve/src/digitizers/digitizer-sheets.service.ts). Arriba, cómo entra
// lo que digitan y las columnas del Excel; abajo, las planillas por día: cada
// una con cómo entraría (nuevos, ya estaban, cruces), su Excel y «Ver». Se
// marcan varias para bajar un solo Excel (para la carga masiva), integrarlas
// a la base o descartarlas. settings: { enabled, mode, columns, open }.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'
const time = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }) : ''
const when = (iso) =>
  iso
    ? new Date(iso).toLocaleString('es-CO', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'America/Bogota',
      })
    : ''
const n = (v) => Number(v ?? 0).toLocaleString('es-CO')

const CHIP = {
  new: 'bg-green-50 text-green-800',
  existing: 'bg-indigo-50 text-indigo-800',
  cross: 'bg-amber-50 text-amber-900',
  bad: 'bg-red-50 text-red-800',
  muted: 'bg-field text-ink-2',
}
// nowrap: que no se parta (ej. «3 nuevos» al lado de su explicación)
function Chip({ tone, nowrap = false, children }) {
  return (
    <span
      className={`inline-block rounded-badge px-2 py-0.5 text-[12px] font-semibold ${CHIP[tone]} ${nowrap ? 'shrink-0 whitespace-nowrap' : ''}`}
    >
      {children}
    </span>
  )
}

function SheetChips({ sheet: s }) {
  const c = s.counts
  if (s.status === 'open') {
    return (
      <>
        {c.new > 0 && (
          <Chip tone="new">
            {n(c.new)} {c.new === 1 ? 'nuevo' : 'nuevos'}
          </Chip>
        )}
        {c.existing > 0 && (
          <Chip tone="existing">
            {n(c.existing)} ya {c.existing === 1 ? 'estaba' : 'estaban'}
          </Chip>
        )}
        {c.cross > 0 && (
          <Chip tone="cross">
            {n(c.cross)} {c.cross === 1 ? 'cruce' : 'cruces'}
          </Chip>
        )}
        {s.total === 0 && <Chip tone="muted">vacía</Chip>}
      </>
    )
  }
  return (
    <>
      {s.status === 'integrated' ? (
        <Chip tone="new">✓ Integrada · {when(s.closedAt)}</Chip>
      ) : s.status === 'uploaded' ? (
        <Chip tone="existing">📄 Subida por Excel · {when(s.closedAt)}</Chip>
      ) : (
        <Chip tone="muted">Descartada · {when(s.closedAt)}</Chip>
      )}
      {s.status === 'uploaded' && c.inBase > 0 && <Chip tone="existing">{n(c.inBase)} en la base</Chip>}
      {c.integrated > 0 && <Chip tone="new">{n(c.integrated)} entraron</Chip>}
      {c.existing > 0 && <Chip tone="existing">{n(c.existing)} ya estaban</Chip>}
      {c.notIntegrated > 0 && <Chip tone="bad">{n(c.notIntegrated)} no entraron</Chip>}
    </>
  )
}

const ROW_TONE = {
  new: 'new',
  integrated: 'new',
  existing: 'existing',
  'integrated-existing': 'existing',
  cross: 'cross',
  'not-integrated': 'bad',
  uploaded: 'existing',
}

// «Ver»: los afiliados de una planilla, con cómo entrarían (o cómo entraron)
function SheetRows({ sheetId }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    api
      .post('/digitizers/sheets/rows', { ids: [sheetId] })
      .then((res) => alive && setRows(res.data))
      .catch(() => alive && setError('No se pudieron cargar.'))
    return () => {
      alive = false
    }
  }, [sheetId])
  if (error) return <p className="px-4 pb-3 text-[13px] text-bad">{error}</p>
  if (!rows) return <p className="px-4 pb-3 text-[13px] text-ink-2">Cargando…</p>
  return (
    <ul className="mx-3 sm:mx-4 mb-3 rounded-card-sm border border-hairline divide-y divide-hairline bg-field/40">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <span className="flex-1 min-w-[10rem]">
            <span className="block text-[14px] text-ink">
              {r.firstName} {r.lastName}
            </span>
            <span className="block text-[12px] text-ink-2">
              CC {r.cedula}
              {r.phone ? ` · ${r.phone}` : ''}
              {r.address ? ` · ${r.address}` : ''}
            </span>
          </span>
          <Chip tone={ROW_TONE[r.state] ?? 'muted'}>{stateText(r)}</Chip>
        </li>
      ))}
      {rows.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-2">Sin afiliados.</li>}
    </ul>
  )
}

// Cómo entra lo que digitan (solo si el Super Admin habilitó el modo planilla)
function ModeCard({ settings, onSaved, onColumns }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function choose(mode) {
    if (mode === settings.mode || saving) return
    setSaving(true)
    setError('')
    try {
      const { data } = await api.patch('/digitizers/mode', { mode })
      onSaved(data)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo cambiar')
    } finally {
      setSaving(false)
    }
  }

  const options = [
    ['direct', 'Directo a la base', 'Lo que digitan entra de una, con el nombre de quien lo digitó.'],
    [
      'sheets',
      'En planilla (tú decides)',
      'Los afiliados quedan en planillas por día, sin tocar la base. Cada digitador baja su Excel; tú lo pasas a tu Excel maestro o lo integras desde aquí. Líderes y coordinadores siguen entrando directo.',
    ],
  ]
  const isDefault = settings.columns.length === DEFAULT_COLUMNS.length && settings.columns.every((c, i) => c === DEFAULT_COLUMNS[i])
  return (
    <section className={card} aria-labelledby="modo-titulo">
      <h3 id="modo-titulo" className="text-[17px] font-semibold text-ink">
        ¿Cómo entra lo que digitan?
      </h3>
      <p className="text-[13px] text-ink-2 mt-0.5">
        Puedes cambiarlo cuando quieras. Cambiar de modo no mueve nada de lo que ya se digitó.
      </p>
      <div role="radiogroup" aria-label="Cómo entra lo que digitan" className="grid gap-2 sm:grid-cols-2 mt-3">
        {options.map(([id, title, text]) => {
          const on = settings.mode === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(id)}
              disabled={saving}
              className={`flex gap-3 text-left rounded-card-sm border-[1.5px] px-4 py-3 transition ${on ? 'border-accent bg-accent/5' : 'border-hairline hover:bg-field'}`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 w-5 h-5 shrink-0 rounded-full ${on ? 'border-[6px] border-accent' : 'border-2 border-ink-2/40'}`}
              />
              <span>
                <span className="block text-[15px] font-semibold text-ink">{title}</span>
                <span className="block text-[13px] text-ink-2 mt-0.5 leading-snug">{text}</span>
              </span>
            </button>
          )
        })}
      </div>
      {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-4 pt-3 border-t border-hairline">
        <p className="flex-1 min-w-[12rem] text-[14px] text-ink">
          <b>Columnas del Excel:</b>{' '}
          {isDefault
            ? 'las de siempre (COORDINA, NOMBRE COORDINADOR, LIDER, NOMBRE LIDER, CEDULA…)'
            : `${settings.columns.length}: ${settings.columns.slice(0, 4).join(', ')}…`}
        </p>
        <button type="button" onClick={onColumns} className={small}>
          Cambiar columnas
        </button>
      </div>
    </section>
  )
}

function DigitizerSheetsPanel({ settings, onChanged }) {
  const [current, setCurrent] = useState(settings)
  const [seen, setSeen] = useState(settings)
  if (seen !== settings) {
    setSeen(settings)
    setCurrent(settings)
  }
  const [status, setStatus] = useState('open')
  const [sheets, setSheets] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [query, setQuery] = useState('')
  const [who, setWho] = useState('todos')
  const [marked, setMarked] = useState(() => new Set())
  const [expanded, setExpanded] = useState(null)
  const [notice, setNotice] = useState(null) // { text, error? }
  const [working, setWorking] = useState(null) // { verb, done, total }
  const [dialog, setDialog] = useState(null) // 'columns' | 'integrate'
  const [confirm, confirmDialog] = useConfirm()

  useEffect(() => {
    let alive = true
    api
      .get('/digitizers/sheets', { params: { status } })
      .then((res) => {
        if (!alive) return
        setSheets(res.data)
        setError('')
      })
      .catch(() => alive && setError('No se pudieron cargar las planillas.'))
    return () => {
      alive = false
    }
  }, [status, reload])

  function changeStatus(next) {
    setStatus(next)
    setSheets(null)
    setMarked(new Set())
    setExpanded(null)
  }

  const digitizers = useMemo(
    () => [...new Map((sheets ?? []).map((s) => [s.enteredBy, s.enteredByName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')),
    [sheets],
  )
  const q = foldText(query)
  const shown = (sheets ?? []).filter(
    (s) =>
      (who === 'todos' || s.enteredBy === who) &&
      (!q || foldText(`${s.leaderName} ${s.coordinatorName} ${s.enteredByName} ${s.leaderCedula}`).includes(q)),
  )
  const days = groupByDay(shown)
  const today = colombiaDay()
  const markedSheets = (sheets ?? []).filter((s) => marked.has(s.id))
  const totals = pendingTotals(markedSheets)
  const all = pendingTotals(sheets ?? [])

  async function downloadExcel(list) {
    setNotice(null)
    try {
      const [{ data: rows }, { previewSheetsExcel }] = await Promise.all([
        api.post('/digitizers/sheets/rows', { ids: list.map((s) => s.id) }),
        import('../utils/digitizerSheetExcel.js'),
      ])
      previewSheetsExcel(rows, current.columns, list.length === 1 ? sheetFileName(list[0]) : combinedFileName(list))
    } catch {
      setNotice({ text: 'No se pudo armar el Excel. Revisa la conexión e inténtalo otra vez.', error: true })
    }
  }

  // Una por una (cada planilla en su petición), con el avance a la vista
  async function runEach(list, verb, path, doneText) {
    setDialog(null)
    setNotice(null)
    setWorking({ verb, done: 0, total: list.length })
    const results = []
    const failed = []
    for (const [i, s] of list.entries()) {
      try {
        const { data } = await api.post(`/digitizers/sheets/${s.id}/${path}`)
        results.push(data)
      } catch (err) {
        failed.push(`${s.leaderName}: ${err.response?.data?.message || 'no se pudo'}`)
      }
      setWorking({ verb, done: i + 1, total: list.length })
    }
    setWorking(null)
    setMarked(new Set())
    setExpanded(null)
    setReload((x) => x + 1)
    onChanged()
    const text = results.length ? doneText(results) : ''
    setNotice(failed.length ? { text: `${text} No se pudo con ${failed.join('; ')}.`.trim(), error: true } : { text })
  }

  const integrate = () => runEach(markedSheets, 'Integrando', 'integrate', integratedText)

  async function discard() {
    const ok = await confirm({
      title: `¿Descartar ${sheetsText(markedSheets.length)}?`,
      message: `No entra nada a la base (${affiliatesText(totals.total)}). Quedan en «Revisadas», con su Excel.`,
      confirmLabel: 'Descartar',
      danger: true,
    })
    if (ok)
      runEach(
        markedSheets,
        'Descartando',
        'discard',
        (r) => `Listo: ${sheetsText(r.length)} ${r.length === 1 ? 'descartada' : 'descartadas'}.`,
      )
  }

  // «Ya la subí por Excel»: se cierran sin tocar la base (ver DigitizerSheetsService.markUploaded)
  async function markUploaded(list) {
    const one = list.length === 1
    const ok = await confirm({
      title: one ? '¿Ya subiste esta planilla por Excel?' : `¿Ya subiste estas ${list.length} planillas por Excel?`,
      message: `Se ${one ? 'cierra' : 'cierran'} sin tocar la base: no entra nada y no se crean cruces. ${one ? 'Queda' : 'Quedan'} en «Revisadas» como «Subida por Excel», con su Excel.`,
      confirmLabel: one ? 'Sí, cerrarla' : 'Sí, cerrarlas',
    })
    if (ok)
      runEach(
        list,
        'Cerrando',
        'mark-uploaded',
        (r) => `Listo: ${sheetsText(r.length)} ${r.length === 1 ? 'cerrada como subida' : 'cerradas como subidas'} por Excel.`,
      )
  }

  return (
    <div className="space-y-4">
      {current.enabled ? (
        <ModeCard
          settings={current}
          onSaved={(next) => {
            setCurrent((c) => ({ ...c, ...next }))
            onChanged()
          }}
          onColumns={() => setDialog('columns')}
        />
      ) : (
        <p className="text-[14px] rounded-card-sm bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3">
          El modo planilla ya no está habilitado para tu campaña: lo que digitan entra directo a la base. Lo que quedó pendiente lo puedes
          integrar o descartar aquí.
        </p>
      )}

      <section className={card} aria-labelledby="planillas-titulo">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <h3 id="planillas-titulo" className="text-[17px] font-semibold text-ink">
              Planillas
            </h3>
            <p className="text-[13px] text-ink-2">Lo que digitaron en modo planilla. Nada de esto está en la base hasta que lo integres.</p>
          </div>
          <Segmented
            label="Qué planillas"
            value={status}
            onChange={changeStatus}
            options={[
              ['open', 'Por revisar'],
              ['closed', 'Revisadas'],
            ]}
          />
        </div>

        {status === 'open' && sheets && sheets.length > 0 && (
          <div className="grid grid-cols-3 gap-2 mt-4">
            <Stat value={sheets.length} label={sheets.length === 1 ? 'planilla sin integrar' : 'planillas sin integrar'} />
            <Stat value={all.total} label="afiliados en ellas" />
            <Stat value={all.existing + all.cross} label="ya estaban o se cruzan" />
          </div>
        )}

        {sheets && sheets.length > 0 && (
          <div className="grid gap-2 mt-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Digitador" className={control}>
              <option value="todos">Todos los digitadores</option>
              {digitizers.map(([username, name]) => (
                <option key={username} value={username}>
                  {titleCaseName(name)}
                </option>
              ))}
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Buscar líder, coordinador o digitador" />
          </div>
        )}

        {notice?.text && (
          <p
            role="status"
            className={`mt-3 rounded-card-sm px-3 py-2 text-[14px] ${notice.error ? 'bg-red-50 text-bad' : 'bg-green-50 text-green-800'}`}
          >
            {notice.text}
          </p>
        )}

        {error ? (
          <p className="text-[14px] text-bad mt-4">{error}</p>
        ) : !sheets ? (
          <p className="text-[14px] text-ink-2 py-6 text-center">Cargando…</p>
        ) : sheets.length === 0 ? (
          <p className="text-[14px] text-ink-2 py-6 text-center">
            {status === 'open' ? 'No hay planillas por revisar.' : 'Todavía no has integrado ni descartado planillas.'}
          </p>
        ) : days.length === 0 ? (
          <p className="text-[14px] text-ink-2 py-6 text-center">Nada coincide con la búsqueda.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {days.map((d) => {
              const ids = d.sheets.map((s) => s.id)
              return (
                <section key={d.day} className="rounded-card-sm border border-hairline overflow-hidden" aria-label={dayLabel(d.day, today)}>
                  <div className="flex items-center gap-3 px-3 sm:px-4 min-h-11 bg-field">
                    <TriCheckbox
                      state={keysState(ids, marked)}
                      onChange={() => setMarked((m) => toggleKeys(ids, m))}
                      label={`Marcar las planillas de ${dayLabel(d.day, today)}`}
                    />
                    <p className="flex-1 text-[14px] font-semibold text-ink py-2">
                      {dayLabel(d.day, today)}{' '}
                      <span className="font-normal text-ink-2">
                        · {sheetsText(d.sheets.length)} · {affiliatesText(d.total)}
                      </span>
                    </p>
                  </div>
                  <ul className="divide-y divide-hairline">
                    {d.sheets.map((s) => (
                      <li key={s.id}>
                        <div className="flex items-start gap-3 px-3 sm:px-4 py-3">
                          <input
                            type="checkbox"
                            checked={marked.has(s.id)}
                            onChange={() => setMarked((m) => toggleKeys([s.id], m))}
                            aria-label={`Marcar la planilla de ${s.leaderName} (${titleCaseName(s.enteredByName)})`}
                            className="mt-1 w-4 h-4 shrink-0 accent-purple-600"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-[15px] font-semibold text-ink break-words">
                              {s.leaderName || s.leaderCedula}
                              {s.seq > 1 && <span className="text-[13px] font-normal text-ink-2"> · {s.seq}.ª del día</span>}
                            </p>
                            <p className="text-[13px] text-ink-2">
                              Coord. {s.coordinatorName || '—'} · {titleCaseName(s.enteredByName)} · {affiliatesText(s.total)}
                              {s.lastAt ? ` · ${time(s.lastAt)}` : ''}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <SheetChips sheet={s} />
                            </div>
                            {s.status === 'open' && s.total > 0 && s.counts.existing === s.total && (
                              <p className="mt-1.5 text-[13px] text-ink">
                                Todos ya están en la base con su líder: ¿la subiste por Excel?{' '}
                                <button type="button" onClick={() => markUploaded([s])} className="font-medium text-accent hover:underline">
                                  Sí, cerrarla
                                </button>
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                            <button type="button" onClick={() => downloadExcel([s])} disabled={s.total === 0} className={small}>
                              ⬇ Excel
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpanded((x) => (x === s.id ? null : s.id))}
                              aria-expanded={expanded === s.id}
                              className="h-9 px-3 rounded-full text-[13px] font-medium text-accent hover:bg-field"
                            >
                              {expanded === s.id ? 'Ocultar' : 'Ver'}
                            </button>
                          </div>
                        </div>
                        {expanded === s.id && <SheetRows sheetId={s.id} />}
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        )}

        {(markedSheets.length > 0 || working) && (
          <div className="sticky bottom-0 z-10 mt-3 -mx-4 -mb-4 pl-4 pr-4 sm:pr-20 py-3 bg-surface/95 backdrop-blur border-t border-hairline rounded-b-card flex flex-col sm:flex-row sm:items-center gap-2">
            {working ? (
              <p role="status" className="text-[15px] text-ink sm:flex-1">
                {working.verb} {working.done + (working.done < working.total ? 1 : 0)} de {working.total}…
              </p>
            ) : (
              <>
                <p className="text-[15px] text-ink sm:flex-1">
                  <b>
                    {sheetsText(markedSheets.length)} {markedSheets.length === 1 ? 'marcada' : 'marcadas'}
                  </b>{' '}
                  · {affiliatesText(totals.total)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setMarked(new Set())} className="h-10 px-3 text-[14px] text-accent">
                    Desmarcar
                  </button>
                  <button type="button" onClick={() => downloadExcel(markedSheets)} className={`${small} h-10`}>
                    ⬇ Un Excel
                  </button>
                  {status === 'open' && (
                    <>
                      <button type="button" onClick={() => markUploaded(markedSheets)} className={`${small} h-10`}>
                        Ya la subí por Excel
                      </button>
                      <button
                        type="button"
                        onClick={discard}
                        className="h-10 px-3 rounded-full border border-red-200 text-[14px] font-medium text-bad"
                      >
                        Descartar
                      </button>
                      <button
                        type="button"
                        onClick={() => setDialog('integrate')}
                        className="h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold"
                      >
                        Integrar a la base
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {dialog === 'integrate' && (
        <Sheet
          title={`Integrar ${sheetsText(markedSheets.length)}`}
          subtitle={`${affiliatesText(totals.total)} · antes de integrar, esto es lo que va a pasar`}
          onClose={() => setDialog(null)}
        >
          <ul className="mt-2 rounded-card-sm border border-hairline divide-y divide-hairline">
            <li className="flex items-start gap-3 px-3 py-2.5">
              <Chip tone="new" nowrap>
                {n(totals.new)} nuevos
              </Chip>
              <span className="text-[14px] text-ink">Entran a la base con su líder, y con «Digitado por» de quien los digitó.</span>
            </li>
            {totals.existing > 0 && (
              <li className="flex items-start gap-3 px-3 py-2.5">
                <Chip tone="existing" nowrap>
                  {n(totals.existing)} ya estaban
                </Chip>
                <span className="text-[14px] text-ink">
                  Ya eran afiliados de ese mismo líder: no se duplican; solo se llena lo que les faltaba.
                </span>
              </li>
            )}
            {totals.cross > 0 && (
              <li className="flex items-start gap-3 px-3 py-2.5">
                <Chip tone="cross" nowrap>
                  {n(totals.cross)} {totals.cross === 1 ? 'cruce' : 'cruces'}
                </Chip>
                <span className="text-[14px] text-ink">Ya son de otro líder: no entran y quedan en el reporte de Cruces.</span>
              </li>
            )}
          </ul>
          {(totals.existing > 0 || totals.cross > 0) && (
            <div className="mt-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
              <p>
                <b>¿Ya las subiste por Excel?</b> Entonces no las integres: lo que ya estaba no queda con «Digitado por» y, si en tu Excel
                corregiste el líder de alguien, quedarían cruces de más.
              </p>
              <button type="button" onClick={() => markUploaded(markedSheets)} className="mt-1.5 font-semibold text-accent hover:underline">
                Cerrarlas como «Ya la subí por Excel»
              </button>
            </div>
          )}
          <p className="text-[13px] text-ink-2 mt-3">Las planillas integradas quedan cerradas: el digitador ya no las puede cambiar.</p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setDialog(null)}
              className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
            >
              Cancelar
            </button>
            <button type="button" onClick={integrate} className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold">
              Integrar {n(totals.new + totals.existing)}
            </button>
          </div>
        </Sheet>
      )}
      {dialog === 'columns' && (
        <DigitizerExcelColumns
          columns={current.columns}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setCurrent((c) => ({ ...c, ...next }))
            setDialog(null)
            setNotice({ text: 'Columnas guardadas: así bajan el Excel tus digitadores y tú.' })
            onChanged()
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

export default DigitizerSheetsPanel
