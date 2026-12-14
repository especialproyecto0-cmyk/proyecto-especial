import { useEffect, useRef, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import DigitizerExcelColumns from './DigitizerExcelColumns.jsx'
import DigitizerSheetFilters from './DigitizerSheetFilters.jsx'
import { Segmented } from './assignmentsUi.jsx'
import { TriCheckbox } from './ListControls.jsx'
import {
  DEFAULT_COLUMNS,
  EMPTY_FILTERS,
  activeFilters,
  defaultFilters,
  affiliatesText,
  colombiaDay,
  combinedFileName,
  dayFileName,
  dayLabel,
  daysAgo,
  integratedText,
  integrateCount,
  pendingTotals,
  sheetFileName,
  sheetParams,
  sheetsText,
  shiftDay,
  stateText,
} from '../utils/digitizerSheets.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { downloadNotIn, longDay, notInFilename } from '../utils/coordinatorDigit.js'

// Cargas › Digitadores › Planillas (modo planilla, ver
// backend-eve/src/digitizers/digitizer-sheets.service.ts). Arriba, cómo entra
// lo que digitan y las columnas del Excel; abajo, las planillas por día: cada
// una con cómo entraría (nuevos, ya estaban, cruces), su Excel y «Ver». Se
// marcan varias (o un día entero) para bajar un solo Excel (para la carga
// masiva), integrarlas a la base o descartarlas. settings: { enabled, mode,
// columns, open }. Para cuando sean miles: los filtros los aplica el
// servidor, de cada día llega solo el resumen y sus planillas se traen al
// abrirlo (de entrada, abiertos hoy y ayer).
// «De coordinadores»: lo que digitan los coordinadores (siempre va a
// planillas). Cada registro pasa por un verificador: al integrar entra solo
// lo verificado (✓ y ⚠) y lo que falta se queda; lo que no entró se baja en
// Excel y lo ⚠ queda en «Por verificar después».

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
  const v = s.verify
  if (s.status === 'open' && v) {
    return (
      <>
        {v.ok > 0 && <Chip tone="new">✓ {n(v.ok)}</Chip>}
        {v.unlisted > 0 && <Chip tone="cross">⚠ {n(v.unlisted)} por verificar después</Chip>}
        {v.rejected > 0 && <Chip tone="bad">✗ {n(v.rejected)} no entraron</Chip>}
        {v.toVerify > 0 && <Chip tone="muted">{n(v.toVerify)} sin verificar</Chip>}
        {v.integrated > 0 && <Chip tone="existing">{n(v.integrated)} ya integrados</Chip>}
        {c.cross > 0 && (
          <Chip tone="cross">
            {n(c.cross)} {c.cross === 1 ? 'cruce' : 'cruces'}
          </Chip>
        )}
      </>
    )
  }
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
  'to-verify': 'muted',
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
    <ul className="mx-3 sm:ml-12 sm:mr-4 mb-3 rounded-card-sm border border-hairline divide-y divide-hairline bg-field/40">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <span className="flex-1 min-w-[10rem]">
            <span className="block text-[14px] text-ink">
              {titleCaseName(`${r?.firstName ?? ''} ${r?.lastName ?? ''}`)}
            </span>
            <span className="block text-[12px] text-ink-2">
              CC {r.cedula}
              {r.phone ? ` · ${r.phone}` : ''}
              {r.address ? ` · ${r.address}` : ''}
            </span>
          </span>
          {r.verifyStatus === 'ok' && <Chip tone="new">✓ Verificado</Chip>}
          {r.verifyStatus === 'unlisted' && <Chip tone="cross">⚠ No aparece en ningún sistema</Chip>}
          <Chip tone={ROW_TONE[r.state] ?? 'muted'}>{stateText(r)}</Chip>
          {r.typedName && <span className="basis-full text-[12px] text-ink-2">Lo escribió: {r.typedName}</span>}
          {r.removedBefore && (
            <span data-testid="removed-before" className="basis-full rounded-card-sm bg-red-50 px-2 py-1 text-[12.5px] font-medium text-red-900">
              ⚠ {r.removedBefore}
            </span>
          )}
        </li>
      ))}
      {rows.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-2">Sin afiliados.</li>}
    </ul>
  )
}

// Cómo entra lo que digitan (solo si el Super Admin habilitó el modo planilla)
// La ventana «Integrar» (punto 77): los que ya se habían eliminado como afiliados. Sin marcar no entran
// («No entró», cerrado); «Que entre igual» los deja entrar. De un coordinador: lo que aprobó el mismo
// Admin al verificar entra sin volver a preguntar (solo se informa).
function RemovedToIntegrate({ info, letIn, onToggle, fromCoordinators }) {
  if (!info) return <p className="mt-3 text-[13px] text-ink-2">Revisando si alguno ya se había eliminado…</p>
  if (info.error)
    return (
      <p role="alert" className="mt-3 rounded-card-sm border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-900">
        No se pudo revisar si alguno ya se había eliminado. Si integras, los que ya se habían eliminado no entran. Cierra y vuelve a abrir para
        verlos.
      </p>
    )
  const rows = info.rows ?? []
  const toDecide = rows.filter((r) => !r.mine)
  const mine = rows.filter((r) => r.mine)
  if (rows.length === 0) return null
  const one = toDecide.length === 1
  return (
    <div className="mt-3 space-y-2">
      {toDecide.length > 0 && (
        <div data-testid="integrate-removed" className="rounded-card-sm border border-red-200 bg-red-50 px-3 py-3 space-y-2.5">
          <div>
            <p className="text-[14px] font-semibold text-red-900">
              ⚠ {n(toDecide.length)} ya se {one ? 'había eliminado' : 'habían eliminado'} como {one ? 'afiliado' : 'afiliados'}
              {fromCoordinators ? (one ? ' y lo aprobó otro verificador' : ' y los aprobó otro verificador') : ''}
            </p>
            <p className="text-[13px] text-red-900">
              {one ? 'No entra' : 'No entran'}, salvo que {one ? 'lo marques' : 'los marques'}. Si {one ? 'lo' : 'los'} vuelven a digitar, te vuelve a salir este aviso.
            </p>
          </div>
          <ul className="space-y-2">
            {toDecide.map((r) => {
              const on = letIn.has(r.id)
              return (
                <li key={r.id} data-testid="removed-to-integrate" className="flex flex-wrap items-start gap-3 rounded-card-sm border border-red-200 bg-surface px-3 py-2.5">
                  <div className="flex-1 min-w-[200px] space-y-0.5 text-[13px] leading-snug">
                    <p className="text-[14.5px] font-semibold text-ink">
                      {titleCaseName(r.name)} <span className="text-[12.5px] font-normal text-ink-2">· CC {r.cedula}</span>
                    </p>
                    <p className="text-ink">{r.removal}</p>
                    <p className="text-ink-2">
                      Ahora lo digitó {fromCoordinators ? `el coordinador ${titleCaseName(r.typedByName)}` : titleCaseName(r.typedByName)}
                      {r.leaderName ? ` para el líder ${titleCaseName(r.leaderName)}` : ''}
                      {r.verifiedByName ? ` · lo aprobó ${titleCaseName(r.verifiedByName)}` : ''}
                    </p>
                    {r.state === 'cross' && <p className="text-amber-900">Ya es afiliado de otro líder: aunque lo marques, no entra (queda en Cruces).</p>}
                  </div>
                  <label
                    className={`shrink-0 flex items-center gap-2 min-h-11 px-3 rounded-full border text-[13.5px] font-semibold cursor-pointer ${on ? 'border-accent bg-blue-50 text-ink' : 'border-hairline text-ink'}`}
                  >
                    <input type="checkbox" checked={on} onChange={() => onToggle(r.id)} className="w-[18px] h-[18px] accent-blue-600" />
                    Que entre igual
                  </label>
                </li>
              )
            })}
          </ul>
          {info.total > rows.length && (
            <p className="text-[13px] text-red-900">
              Y {n(info.total - rows.length)} más que no caben aquí: no entran. Para dejarlos entrar, integra menos planillas a la vez.
            </p>
          )}
        </div>
      )}
      {mine.length > 0 && (
        <p className="rounded-card-sm border border-hairline px-3 py-2.5 text-[13px] text-ink">
          <Chip tone="new" nowrap>
            ✓ {n(mine.length)} {mine.length === 1 ? 'entra' : 'entran'}
          </Chip>{' '}
          {mine.length === 1 ? (
            <>
              <b>{titleCaseName(mine[0].name)}</b> también se había eliminado, pero lo aprobaste tú al verificar: ya lo decidiste, entra sin volver a
              preguntarte.
            </>
          ) : (
            'También se habían eliminado, pero los aprobaste tú al verificar: ya lo decidiste, entran sin volver a preguntarte.'
          )}
        </p>
      )}
    </div>
  )
}

function ModeCard({ settings, onSaved, onColumns }) {
  const [confirm, confirmDialog] = useConfirm()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Pasar a «Directo a la base» pide el código de seguridad (punto 77): lo digitado entraría sin que
  // nadie lo revise. La ventana misma lo manda y dice si el código no sirve. Volver a planilla no lo pide.
  async function choose(mode) {
    if (mode === settings.mode || saving) return
    setError('')
    if (mode === 'direct') {
      const data = await confirm({
        title: '¿Pasar a «Directo a la base»?',
        message:
          'Desde ahora, lo que digiten entra de una a la base, sin que lo revises. Los que ya se habían eliminado entran igual y te quedan en Validación › Eliminados › Por revisar.\n\nLas planillas que ya están por revisar no se mueven: las sigues integrando o descartando como siempre. El cambio queda en el Historial.',
        confirmLabel: 'Pasar a directo',
        cancelLabel: 'Seguir en planilla',
        code: true,
        busyLabel: 'Cambiando…',
        action: (specialCode) => api.patch('/digitizers/mode', { mode, specialCode }).then((r) => r.data),
      })
      if (data) onSaved(data)
      return
    }
    setSaving(true)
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
    [
      'direct',
      'Directo a la base',
      'Lo que digitan entra de una, sin que lo revises. Los que ya se habían eliminado entran igual y te quedan en Validación › Eliminados › Por revisar.',
      true,
    ],
    [
      'sheets',
      'En planilla (tú decides)',
      'Los afiliados quedan en planillas por día, sin tocar la base. Cada digitador baja su Excel; tú lo pasas a tu Excel maestro o lo integras desde aquí. Al integrar, los que ya se habían eliminado no entran salvo que los marques. Líderes y coordinadores siguen entrando directo.',
      false,
    ],
  ]
  const isDefault = settings.columns.length === DEFAULT_COLUMNS.length && settings.columns.every((c, i) => c === DEFAULT_COLUMNS[i])
  return (
    <section className={card} aria-labelledby="modo-titulo">
      <h3 id="modo-titulo" className="text-[17px] font-semibold text-ink">
        ¿Cómo entra lo que digitan?
      </h3>
      <p className="text-[13px] text-ink-2 mt-0.5">
        Cambiar de modo no mueve nada de lo que ya se digitó. Pasar a «Directo a la base» pide el código de seguridad de la campaña.
      </p>
      <div role="radiogroup" aria-label="Cómo entra lo que digitan" className="grid gap-2 sm:grid-cols-2 mt-3">
        {options.map(([id, title, text, locked]) => {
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
                {locked && !on && (
                  <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-badge bg-field px-2 py-0.5 text-[12px] font-semibold text-ink-2">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="5" y="11" width="14" height="10" rx="2" />
                      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                    </svg>
                    Pide el código de seguridad
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      {error && <p className="text-[13px] text-bad mt-2">{error}</p>}
      {confirmDialog}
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

const DAYS_STEP = 14
const SHEETS_STEP = 50
const NO_MARKS = new Map()

// Un día de planillas: el resumen (sin traerlas) y, abierto, sus planillas.
// sheets: undefined (sin traer), 'error' o la lista.
function DaySection({
  day: d,
  today,
  open,
  onToggle,
  sheets,
  onLoad,
  marked,
  onMarkDay,
  onMarkSheet,
  expanded,
  onExpand,
  onExcel,
  onExcelDay,
  onUploaded,
  fromCoordinators,
}) {
  const [limit, setLimit] = useState(SHEETS_STEP)
  useEffect(() => {
    if (open && sheets === undefined) onLoad()
  }, [open, sheets, onLoad])

  const label = dayLabel(d.day, today)
  const list = Array.isArray(sheets) ? sheets : null
  const total = list ? list.length : d.sheets
  const markedHere = [...marked.values()].filter((s) => s.day === d.day).length
  const state = markedHere === 0 ? 'none' : markedHere >= total ? 'all' : 'some'
  const c = d.counts
  const who = d.oneDigitizer ? titleCaseName(d.oneDigitizer) : `${n(d.digitizers)} ${fromCoordinators ? 'coordinadores' : 'digitadores'}`
  return (
    <section className="rounded-card-sm border border-hairline overflow-hidden" aria-label={label}>
      <div className="flex items-center gap-3 px-3 sm:px-4 py-1.5 bg-field">
        <TriCheckbox state={state} onChange={onMarkDay} label={`Marcar las planillas de ${label}`} />
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 text-left py-1.5">
          <span className="block text-[15px] font-semibold text-ink">
            {label}
            <span className="block sm:inline font-normal text-[14px] text-ink-2">
              <span className="hidden sm:inline"> · </span>
              {sheetsText(d.sheets)} · {affiliatesText(d.total)}
              <span className="hidden sm:inline"> · {who}</span>
            </span>
          </span>
          <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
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
            {c.toVerify > 0 && <Chip tone="muted">{n(c.toVerify)} sin verificar</Chip>}
            {c.integrated > 0 && <Chip tone="new">{n(c.integrated)} entraron</Chip>}
            {c.notIntegrated > 0 && <Chip tone="bad">{n(c.notIntegrated)} no entraron</Chip>}
          </span>
        </button>
        <button
          type="button"
          onClick={onExcelDay}
          disabled={d.total === 0}
          aria-label={`Excel de ${label}`}
          className={`${small} shrink-0`}
        >
          ⬇<span className="hidden sm:inline"> Excel del día</span>
        </button>
        <button
          type="button"
          onClick={onToggle}
          tabIndex={-1}
          aria-hidden="true"
          className="w-8 h-9 -mr-1 shrink-0 text-ink-2 text-[18px] leading-none"
        >
          <span className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
        </button>
      </div>
      {open &&
        (sheets === 'error' ? (
          <p className="px-4 py-3 text-[14px] text-bad">
            No se pudieron cargar.{' '}
            <button type="button" onClick={onLoad} className="font-medium text-accent hover:underline">
              Reintentar
            </button>
          </p>
        ) : !list ? (
          <p className="px-4 py-3 text-[14px] text-ink-2">Cargando…</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {list.slice(0, limit).map((s) => (
              <li key={s.id}>
                <div className="flex items-start gap-3 px-3 sm:pl-12 sm:pr-4 py-3">
                  <input
                    type="checkbox"
                    checked={marked.has(s.id)}
                    onChange={() => onMarkSheet(s)}
                    aria-label={`Marcar la planilla de ${s.leaderName} (${titleCaseName(s.enteredByName)})`}
                    className="mt-1 w-4 h-4 shrink-0 accent-purple-600"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-semibold text-ink break-words">
                      {titleCaseName(s.leaderName) || s.leaderCedula}
                      {s.seq > 1 && <span className="text-[13px] font-normal text-ink-2"> · {s.seq}.ª del día</span>}
                    </p>
                    <p className="text-[13px] text-ink-2">
                      Coord. {titleCaseName(s.coordinatorName) || '—'} · {titleCaseName(s.enteredByName)} · {affiliatesText(s.total)}
                      {s.lastAt ? ` · ${time(s.lastAt)}` : ''}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <SheetChips sheet={s} />
                      {s.status === 'open' && s.removedBefore > 0 && (
                        <Chip tone="bad">
                          ⚠ {n(s.removedBefore)} ya se {s.removedBefore === 1 ? 'había eliminado' : 'habían eliminado'}
                        </Chip>
                      )}
                    </div>
                    {s.status === 'open' && !s.fromCoordinator && s.total > 0 && s.counts.existing === s.total && (
                      <p className="mt-1.5 text-[13px] text-ink">
                        Todos ya están en la base con su líder: ¿la subiste por Excel?{' '}
                        <button type="button" onClick={() => onUploaded([s])} className="font-medium text-accent hover:underline">
                          Sí, cerrarla
                        </button>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                    <button type="button" onClick={() => onExcel([s])} disabled={s.total === 0} className={small}>
                      ⬇ Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => onExpand(expanded === s.id ? null : s.id)}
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
            {list.length > limit && (
              <li className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => setLimit((x) => x + SHEETS_STEP)}
                  className="w-full h-10 rounded-full text-[14px] font-medium text-accent hover:bg-field"
                >
                  Ver más planillas de este día (faltan {n(list.length - limit)})
                </button>
              </li>
            )}
          </ul>
        ))}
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
  // De quién: los digitadores (modo planilla) o los coordinadores que digitan
  const withCoordinators = (settings.fromCoordinators ?? 0) > 0
  const [source, setSource] = useState(settings.enabled || !withCoordinators ? 'digitizers' : 'coordinators')
  const fromCoordinators = source === 'coordinators'
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // la búsqueda, cuando deja de escribir
  const [reload, setReload] = useState(0)
  // Lo que depende de los filtros lleva su «key»: al cambiarlos, se arranca de cero
  const [summary, setSummary] = useState(null) // { key, reload, data } | { key, reload, error }
  const [cache, setCache] = useState({}) // `${key}|${reload}|${day}` → planillas del día | 'error' (solo las de lo que se ve)
  const [toggled, setToggled] = useState({ key: '', days: {} }) // días que abrió o cerró
  const [marks, setMarks] = useState({ key: '', map: NO_MARKS }) // id → planilla
  const [moreDays, setMoreDays] = useState({ key: '', n: DAYS_STEP })
  const [expanded, setExpanded] = useState(null)
  const [notice, setNotice] = useState(null) // { text, error? }
  const [working, setWorking] = useState(null) // { verb, done, total }
  const [dialog, setDialog] = useState(null) // 'columns' | 'integrate'
  // La ventana «Integrar» (punto 77): lo que ya se había eliminado (lo pide al abrirla) y los que el
  // Admin marcó «Que entre igual» (por el id de la fila)
  const [removedInfo, setRemovedInfo] = useState(null) // null: cargando · { rows, total } · { error }
  const [letIn, setLetIn] = useState(() => new Set())
  const [confirm, confirmDialog] = useConfirm()
  const inflight = useRef(new Map())

  useEffect(() => {
    const timer = setTimeout(() => setQ(query), 300)
    return () => clearTimeout(timer)
  }, [query])

  const key = JSON.stringify({ ...sheetParams(status, filters, q), ...(withCoordinators ? { source } : {}) })
  useEffect(() => {
    let alive = true
    api
      .get('/digitizers/sheets/days', { params: JSON.parse(key) })
      .then((res) => alive && setSummary({ key, reload, data: res.data }))
      .catch(() => alive && setSummary({ key, reload, error: true }))
    return () => {
      alive = false
    }
  }, [key, reload])

  const data = summary?.data ?? null
  const stale = !!summary && (summary.key !== key || summary.reload !== reload)
  // Las planillas de un día, con los filtros del resumen que se ve
  const tag = summary ? `${summary.key}|${summary.reload}` : ''
  const daySheets = (day) => cache[`${tag}|${day}`]
  function loadDay(day) {
    const id = `${tag}|${day}`
    if (Array.isArray(cache[id])) return Promise.resolve(cache[id])
    if (!inflight.current.has(id)) {
      // Al guardar, se olvidan los días de filtros anteriores
      const save = (value) =>
        setCache((c) => ({ ...Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith(`${tag}|`))), [id]: value }))
      const request = api
        .get('/digitizers/sheets', { params: { ...JSON.parse(summary.key), day } })
        .then((res) => {
          save(res.data)
          return res.data
        })
        .catch((err) => {
          save('error')
          throw err
        })
        .finally(() => inflight.current.delete(id))
      inflight.current.set(id, request)
    }
    return inflight.current.get(id)
  }

  const marked = marks.key === key ? marks.map : NO_MARKS
  const markedSheets = [...marked.values()]
  const totals = pendingTotals(markedSheets)
  const setMarked = (fn) => setMarks((m) => ({ key, map: fn(m.key === key ? m.map : NO_MARKS) }))
  const markSheet = (s) =>
    setMarked((m) => {
      const next = new Map(m)
      if (next.has(s.id)) next.delete(s.id)
      else next.set(s.id, s)
      return next
    })
  // La casilla del día: las marca todas (aunque el día esté cerrado) o las desmarca
  async function markDay(day) {
    let list
    try {
      list = await loadDay(day)
    } catch {
      setNotice({ text: 'No se pudieron cargar las planillas de ese día.', error: true })
      return
    }
    setMarked((m) => {
      const next = new Map(m)
      const all = list.every((s) => next.has(s.id))
      for (const s of list) {
        if (all) next.delete(s.id)
        else next.set(s.id, s)
      }
      return next
    })
  }

  function changeStatus(next) {
    setStatus(next)
    setFilters(defaultFilters(next))
    setQuery('')
    setQ('')
    setExpanded(null)
  }
  const changeFilters = (patch) => setFilters((f) => ({ ...f, ...patch }))
  function clearFilters() {
    setFilters(defaultFilters(status))
    setQuery('')
    setQ('')
  }
  function showOldest() {
    setFilters({ ...EMPTY_FILTERS, order: 'old' })
    setQuery('')
    setQ('')
  }

  const today = colombiaDay()
  const days = data?.days ?? []
  const toggledDays = toggled.key === key ? toggled.days : {}
  // Abiertos de entrada: hoy, ayer y el primero (o todos, si son pocos)
  const isOpen = (d, i) => toggledDays[d.day] ?? (i === 0 || d.day === today || d.day === shiftDay(today, -1) || days.length <= 3)
  const toggleDay = (d, i) => setToggled((t) => ({ key, days: { ...(t.key === key ? t.days : {}), [d.day]: !isOpen(d, i) } }))
  const dayLimit = moreDays.key === key ? moreDays.n : DAYS_STEP
  const matched = data && !stale ? days.reduce((sum, d) => sum + d.sheets, 0) : null
  const tabs = data?.tabs
  const inTab = tabs ? tabs[status] : null
  const behind = status === 'open' && data?.oldestOpenDay ? daysAgo(data.oldestOpenDay, today) : 0
  const oldestShown = filters.order === 'old' && activeFilters(filters) === 1 && !q
  // «Revisadas» abre en los últimos 30 días: que se vea, y cómo ver todo
  const lastMonthOnly = status === 'closed' && filters.preset === 'last30'
  const showAllDays = () => changeFilters({ preset: 'all' })

  async function downloadExcel(list, filename) {
    setNotice(null)
    try {
      const [{ data: rows }, { previewSheetsExcel }] = await Promise.all([
        api.post('/digitizers/sheets/rows', { ids: list.map((s) => s.id) }),
        import('../utils/digitizerSheetExcel.js'),
      ])
      previewSheetsExcel(rows, current.columns, filename ?? (list.length === 1 ? sheetFileName(list[0]) : combinedFileName(list)))
    } catch {
      setNotice({ text: 'No se pudo armar el Excel. Revisa la conexión e inténtalo otra vez.', error: true })
    }
  }

  // «⬇ Excel del día»: todo el día (con los filtros) en un solo archivo
  async function downloadDay(d) {
    try {
      const list = await loadDay(d.day)
      downloadExcel(list, d.oneDigitizer ? dayFileName(d.day, d.oneDigitizer, list.length) : combinedFileName(list))
    } catch {
      setNotice({ text: 'No se pudo armar el Excel. Revisa la conexión e inténtalo otra vez.', error: true })
    }
  }

  // Una por una (cada planilla en su petición), con el avance a la vista
  async function runEach(list, verb, path, doneText, body = undefined) {
    setDialog(null)
    setNotice(null)
    setWorking({ verb, done: 0, total: list.length })
    const results = []
    const failed = []
    for (const [i, s] of list.entries()) {
      try {
        const { data } = await api.post(`/digitizers/sheets/${s.id}/${path}`, body)
        results.push(data)
      } catch (err) {
        failed.push(`${titleCaseName(s.leaderName)}: ${err.response?.data?.message || 'no se pudo'}`)
      }
      setWorking({ verb, done: i + 1, total: list.length })
    }
    setWorking(null)
    setMarks({ key: '', map: NO_MARKS })
    setExpanded(null)
    setReload((x) => x + 1)
    onChanged()
    const text = results.length ? doneText(results) : ''
    setNotice(failed.length ? { text: `${text} No se pudo con ${failed.join('; ')}.`.trim(), error: true } : { text })
  }

  // De coordinadores: solo las que tienen algo verificado (las demás esperan al verificador)
  const toIntegrate = fromCoordinators ? markedSheets.filter((s) => s.counts.new + s.counts.existing + s.counts.cross > 0) : markedSheets
  const integrate = () => runEach(toIntegrate, 'Integrando', 'integrate', integratedText, { letIn: [...letIn] })

  // Abrir «Integrar»: primero se pregunta si alguno ya se había eliminado como afiliado
  function openIntegrate() {
    setRemovedInfo(null)
    setLetIn(new Set())
    setDialog('integrate')
    api
      .post('/digitizers/sheets/removed', { ids: toIntegrate.map((s) => s.id) })
      .then((res) => setRemovedInfo(res.data))
      .catch(() => setRemovedInfo({ error: true }))
  }
  const toggleLetIn = (id) =>
    setLetIn((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const removedRows = removedInfo?.rows ?? []
  const toEnter = integrateCount(totals, removedRows, letIn)

  // «⬇ No entraron»: lo de todos los coordinadores que no entró, con el motivo
  async function downloadNotInAll() {
    setNotice(null)
    try {
      const { data: rows } = await api.get('/coordinator-access/not-in')
      if (rows.length === 0) return setNotice({ text: 'Todavía no hay registros que no hayan entrado.' })
      await downloadNotIn(rows, notInFilename('coordinadores'))
    } catch {
      setNotice({ text: 'No se pudo bajar el Excel. Revisa la conexión e inténtalo otra vez.', error: true })
    }
  }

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
      {withCoordinators && (
        <Segmented
          label="De quién son las planillas"
          value={source}
          onChange={(next) => {
            setSource(next)
            changeStatus('open')
          }}
          options={[
            ['digitizers', 'De digitadores'],
            ['coordinators', 'De coordinadores'],
          ]}
        />
      )}
      {fromCoordinators ? (
        <FollowUps reload={reload} onChanged={() => setReload((x) => x + 1)} />
      ) : current.enabled ? (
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
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex-1">
            <h3 id="planillas-titulo" className="text-[17px] font-semibold text-ink">
              Planillas
            </h3>
            <p className="text-[13px] text-ink-2">
              {fromCoordinators
                ? 'Lo que digitan los coordinadores. Cada registro lo revisa un verificador: al integrar entra solo lo verificado.'
                : 'Lo que digitaron en modo planilla. Nada de esto está en la base hasta que lo integres.'}
            </p>
            {fromCoordinators && (
              <button type="button" onClick={downloadNotInAll} className="mt-2 text-[14px] font-medium text-bad hover:underline">
                ⬇ No entraron (Excel con el motivo)
              </button>
            )}
          </div>
          <Segmented
            label="Qué planillas"
            value={status}
            onChange={changeStatus}
            options={[
              ['open', `Por revisar${tabs ? ` (${n(tabs.open)})` : ''}`],
              ['closed', `Revisadas${tabs ? ` (${n(tabs.closed)})` : ''}`],
            ]}
          />
        </div>

        {inTab > 0 && (
          <DigitizerSheetFilters
            status={status}
            filters={filters}
            onChange={changeFilters}
            onClear={clearFilters}
            query={query}
            onQuery={setQuery}
            people={data.people ?? []}
            statusCounts={data.statusCounts}
            matched={matched}
            source={fromCoordinators ? 'coordinators' : 'digitizers'}
          />
        )}

        {behind >= 2 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            <p className="flex-1 min-w-[12rem]">
              ⏳ <span className="hidden sm:inline">Hay planillas sin revisar desde el </span>
              <span className="sm:hidden">Sin revisar desde el </span>
              <b>{dayLabel(data.oldestOpenDay, today)}</b> (hace {n(behind)} días).
            </p>
            {!oldestShown && (
              <button type="button" onClick={showOldest} className="font-semibold text-accent hover:underline">
                Ver las más viejas
              </button>
            )}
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

        {summary?.error && !stale ? (
          <p className="text-[14px] text-bad mt-4">No se pudieron cargar las planillas.</p>
        ) : !data ? (
          <p className="text-[14px] text-ink-2 py-6 text-center">Cargando…</p>
        ) : inTab === 0 ? (
          <p className="text-[14px] text-ink-2 py-6 text-center">
            {status === 'open' ? 'No hay planillas por revisar.' : 'Todavía no has integrado ni descartado planillas.'}
          </p>
        ) : days.length === 0 ? (
          <div className={`py-6 text-center ${stale ? 'opacity-60' : ''}`}>
            <p className="text-[14px] text-ink-2">
              {lastMonthOnly && activeFilters(filters, status) === 0 && !q
                ? 'No hay planillas revisadas en los últimos 30 días.'
                : `Ninguna planilla coincide con los filtros${lastMonthOnly ? ' en los últimos 30 días' : ''}.`}
            </p>
            {lastMonthOnly ? (
              <button type="button" onClick={showAllDays} className="mt-1 text-[14px] font-medium text-accent hover:underline">
                Buscar en todos los días
              </button>
            ) : (
              <button type="button" onClick={clearFilters} className="mt-1 text-[14px] font-medium text-accent hover:underline">
                Quitar los filtros
              </button>
            )}
          </div>
        ) : (
          <div className={`mt-3 space-y-3 transition-opacity ${stale ? 'opacity-60' : ''}`} aria-busy={stale}>
            {lastMonthOnly && (
              <p className="text-[13px] text-ink-2">
                Se ven los últimos 30 días.{' '}
                <button type="button" onClick={showAllDays} className="font-medium text-accent hover:underline">
                  Ver todos los días
                </button>
              </p>
            )}
            {days.slice(0, dayLimit).map((d, i) => (
              <DaySection
                key={d.day}
                day={d}
                today={today}
                open={isOpen(d, i)}
                onToggle={() => toggleDay(d, i)}
                sheets={daySheets(d.day)}
                onLoad={() => loadDay(d.day).catch(() => {})}
                marked={marked}
                onMarkDay={() => markDay(d.day)}
                onMarkSheet={markSheet}
                expanded={expanded}
                onExpand={setExpanded}
                onExcel={(list) => downloadExcel(list)}
                onExcelDay={() => downloadDay(d)}
                onUploaded={markUploaded}
                fromCoordinators={fromCoordinators}
              />
            ))}
            {days.length > dayLimit && (
              <button
                type="button"
                onClick={() => setMoreDays({ key, n: dayLimit + DAYS_STEP })}
                className="w-full py-3 rounded-card-sm border border-dashed border-hairline text-[14px] font-medium text-accent hover:bg-field"
              >
                Ver más días (faltan {n(days.length - dayLimit)})
              </button>
            )}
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
                  <button type="button" onClick={() => setMarks({ key: '', map: NO_MARKS })} className="h-10 px-3 text-[14px] text-accent">
                    Desmarcar
                  </button>
                  <button type="button" onClick={() => downloadExcel(markedSheets)} className={`${small} h-10`}>
                    ⬇ Un Excel
                  </button>
                  {status === 'open' && (
                    <>
                      {!fromCoordinators && (
                        <button type="button" onClick={() => markUploaded(markedSheets)} className={`${small} h-10`}>
                          Ya la subí por Excel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={discard}
                        className="h-10 px-3 rounded-full border border-red-200 text-[14px] font-medium text-bad"
                      >
                        Descartar
                      </button>
                      <button
                        type="button"
                        onClick={openIntegrate}
                        disabled={fromCoordinators && totals.new + totals.existing + totals.cross === 0}
                        className="h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold disabled:opacity-40"
                      >
                        {fromCoordinators ? `Integrar ${n(totals.new + totals.existing)}` : 'Integrar a la base'}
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
          title={
            fromCoordinators
              ? `Integrar lo verificado · ${sheetsText(toIntegrate.length)}`
              : `Integrar ${sheetsText(markedSheets.length)}`
          }
          subtitle={
            fromCoordinators && toIntegrate.length < markedSheets.length
              ? `${n(markedSheets.length - toIntegrate.length)} de las marcadas todavía no tienen nada verificado: se quedan como están`
              : `${affiliatesText(totals.total)} · antes de integrar, esto es lo que va a pasar`
          }
          onClose={() => setDialog(null)}
        >
          <ul className="mt-2 rounded-card-sm border border-hairline divide-y divide-hairline">
            <li className="flex items-start gap-3 px-3 py-2.5">
              <Chip tone="new" nowrap>
                {n(totals.new)} {totals.new === 1 ? 'nuevo' : 'nuevos'}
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
          {fromCoordinators && (
            <ul className="mt-2 rounded-card-sm border border-hairline divide-y divide-hairline">
              {totals.unlisted > 0 && (
                <li className="flex items-start gap-3 px-3 py-2.5">
                  <Chip tone="cross" nowrap>
                    ⚠ {n(totals.unlisted)}
                  </Chip>
                  <span className="text-[14px] text-ink">No aparecen en ningún sistema: entran, y quedan en «Por verificar después».</span>
                </li>
              )}
              {totals.toVerify > 0 && (
                <li className="flex items-start gap-3 px-3 py-2.5">
                  <Chip tone="muted" nowrap>
                    {n(totals.toVerify)} sin verificar
                  </Chip>
                  <span className="text-[14px] text-ink">No entran todavía: se quedan en su planilla hasta que el verificador decida.</span>
                </li>
              )}
            </ul>
          )}
          <RemovedToIntegrate info={removedInfo} letIn={letIn} onToggle={toggleLetIn} fromCoordinators={fromCoordinators} />
          {!fromCoordinators && (totals.existing > 0 || totals.cross > 0) && (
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
          <p className="text-[13px] text-ink-2 mt-3">
            {fromCoordinators
              ? 'Lo que entra ya no se puede cambiar desde la planilla. Lo que no entró (✗) no se integra: bájalo con «⬇ No entraron».'
              : 'Las planillas integradas quedan cerradas: el digitador ya no las puede cambiar.'}
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setDialog(null)}
              className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={integrate}
              disabled={!removedInfo}
              className="flex-1 h-11 rounded-full bg-accent text-white text-[15px] font-semibold disabled:opacity-50"
            >
              {removedInfo ? `Integrar ${n(toEnter)}` : 'Revisando…'}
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

// «⚠ Por verificar después»: los que entraron sin aparecer en ningún sistema.
// Cuando se revisan: «Confirmar» (se queda) o «Quitar» (sale de la base).
function FollowUps({ reload, onChanged }) {
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [confirm, confirmDialog] = useConfirm()
  const load = () =>
    api
      .get('/coordinator-access/follow-ups')
      .then((res) => setRows(res.data))
      .catch(() => setError('No se pudo cargar la lista.'))
  // Al integrar (reload), salen los ⚠ que acaban de entrar
  useEffect(() => {
    load()
  }, [reload])

  async function resolve(row, action) {
    if (action === 'remove') {
      const ok = await confirm({
        title: `¿Quitar a ${titleCaseName(row.name)} de la base?`,
        message: row.stillThere
          ? `Deja de ser afiliado de ${titleCaseName(row.leaderName)}. Esto no se deshace desde aquí.`
          : 'Ya no está con ese líder: solo sale de esta lista.',
        confirmLabel: 'Quitar',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(row.id)
    setError('')
    try {
      await api.post(`/coordinator-access/follow-ups/${row.id}`, { action })
      setRows((list) => list.filter((r) => r.id !== row.id))
      onChanged?.()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(null)
    }
  }

  if (!rows || rows.length === 0) return error ? <p className="text-[13px] text-bad">{error}</p> : null
  return (
    <section className="rounded-card-sm border border-amber-300 bg-amber-50 px-4 py-3" aria-label="Por verificar después">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-[12rem] text-[14px] text-amber-900">
          ⚠ <b>{rows.length === 1 ? '1 afiliado entró' : `${n(rows.length)} afiliados entraron`} sin aparecer en ningún sistema</b>: revísalos
          después y confirma o quita cada uno.
        </p>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-[14px] font-semibold text-accent">
          {open ? 'Ocultar' : 'Ver la lista'}
        </button>
      </div>
      {error && <p className="text-[13px] text-bad mt-1">{error}</p>}
      {open && (
        <ul className="mt-2 rounded-card-sm bg-surface border border-hairline divide-y divide-hairline">
          {rows.slice(0, 300).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
              <span className="flex-1 min-w-[12rem]">
                <span className="block text-[14px] text-ink">{titleCaseName(r.name)}</span>
                <span className="block text-[12px] text-ink-2">
                  CC {r.cedula} · líder {titleCaseName(r.leaderName)} · coord. {titleCaseName(r.coordinatorName)} · {longDay(r.verifiedAt)}
                  {r.verifiedByName ? ` · ${titleCaseName(r.verifiedByName)}` : ''}
                </span>
              </span>
              <button type="button" disabled={busy === r.id} onClick={() => resolve(r, 'confirm')} className={small}>
                ✓ Confirmar
              </button>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => resolve(r, 'remove')}
                className="h-9 px-3 rounded-full text-[13px] font-medium border border-red-200 text-bad disabled:opacity-50"
              >
                Quitar
              </button>
            </li>
          ))}
          {rows.length > 300 && <li className="px-3 py-2 text-[12px] text-ink-2">y {n(rows.length - 300)} más: ve confirmando y salen.</li>}
        </ul>
      )}
      {confirmDialog}
    </section>
  )
}

export default DigitizerSheetsPanel
