import { useEffect, useState } from 'react'
import useConfirm from '../hooks/useConfirm.jsx'
import useIsPhone from '../hooks/useIsPhone.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { ALERT_TONES, filterCampaignRows, splitForApproval } from '../utils/campaignVerify.js'
import { campaignAdapter } from '../utils/verifyAdapters.js'
import ReturnForm from './ReturnForm.jsx'
import RejectForm from './RejectForm.jsx'
import { PersonPhotoThumb } from './PersonPhotoThumb.jsx'

// «Verificar» otra campaña › «Tabla»: su paquete en filas con todas las columnas. Un dato se corrige en la misma celda
// (Enter guarda y baja a la siguiente fila, Esc cancela; la cédula no: esa se devuelve) y queda en la campaña de origen con
// «Deshacer». Cada fila trae ✓ ✗ ↩; con las casillas se decide de a varios. Aprobar de a varios solo a los que no tienen
// aviso: los de aviso se miran uno por uno o con «Ver los N». En el celular, tarjetas con los mismos botones.
// La misma tabla sirve para verificar lo que digitan los coordinadores (Digitadores › Verificar): adapter dice cómo se
// guarda y qué se le dice a quien verifica (ver utils/verifyAdapters.js); leaders, el filtro por líder. wide: la tabla usa
// el ancho de la pantalla (sin el menú lateral del Admin; con él, el de la página).

const STEP = 50
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const COLUMNS = [
  ['firstName', 'Nombres'],
  ['lastName', 'Apellidos'],
  ['phone', 'Celular'],
  ['address', 'Dirección'],
  ['neighborhood', 'Barrio'],
  ['municipality', 'Municipio'],
]
const GRID =
  'grid grid-cols-[30px_44px_96px_minmax(0,1fr)_minmax(0,1fr)_100px_minmax(0,1.3fr)_minmax(0,.8fr)_minmax(0,.8fr)_minmax(0,1fr)_172px] gap-2'
// ✓ y ⚠ entran a la campaña (⚠ para verificarla después): de a varios, solo los que no tienen aviso
const APPROVALS = {
  ok: { icon: '✓', one: 'correcto', many: 'correctos' },
  unlisted: { icon: '⚠', one: 'no aparece en ningún sistema', many: 'no aparecen en ningún sistema' },
}
const nameOf = (r) => titleCaseName(`${r.firstName ?? ''} ${r.lastName ?? ''}`)

function CampaignWorkTable({ base, rows: allRows, skipped, sourceName, onOpen, onChanged, onGroup, adapter, leaders, truncated, wide = true }) {
  const ad = adapter ?? campaignAdapter(base, sourceName)
  const { keyOf } = ad
  const phone = useIsPhone()
  const [confirm, confirmDialog] = useConfirm()
  const [chip, setChip] = useState('all')
  const [leader, setLeader] = useState('')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(STEP)
  const [marked, setMarked] = useState(() => new Set())
  const [action, setAction] = useState(null) // { kind: 'return'|'reject', key } o { kind, many: true }
  const [editing, setEditing] = useState(null) // { key, field, value }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [photos, setPhotos] = useState({}) // las fotos pedidas aparte (lo de los coordinadores): clave → { thumb, full } o null

  // El filtro por líder (lo de los coordinadores llega de varios líderes a la vez)
  const activeLeader = leaders?.some((l) => l.key === leader) ? leader : ''
  const rows = activeLeader ? allRows.filter((r) => ad.leaderOf?.(r) === activeLeader) : allRows
  const clean = rows.filter((r) => !(r.alerts?.length > 0))
  const counts = {
    all: rows.length,
    clean: clean.length,
    alerts: rows.length - clean.length,
    skipped: rows.filter((r) => skipped.has(keyOf(r))).length,
  }
  const activeChip = counts[chip] > 0 || chip === 'all' ? chip : 'all'
  const list =
    activeChip === 'clean' ? filterCampaignRows(clean, { query }) : filterCampaignRows(rows, { query, chip: activeChip, skipped, keyOf })
  const visible = list.slice(0, shown)
  const chosen = allRows.filter((r) => marked.has(keyOf(r))).map(keyOf)
  const visibleClean = visible.filter((r) => !(r.alerts?.length > 0))
  const allCleanMarked = visibleClean.length > 0 && visibleClean.every((r) => marked.has(keyOf(r)))
  const approvable = splitForApproval(allRows, chosen, keyOf).ok.length
  // Lo de los coordinadores trae solo «tiene foto»: las de las filas que se ven se piden aparte
  const loadPhotos = ad.loadPhotos
  const missingPhotos = loadPhotos ? visible.filter((r) => r.hasPhoto && !r.photo && !(keyOf(r) in photos)).map(keyOf).join(',') : ''
  useEffect(() => {
    if (!missingPhotos) return undefined
    let alive = true
    const asked = missingPhotos.split(',')
    const keep = (found) =>
      alive && setPhotos((prev) => ({ ...prev, ...Object.fromEntries(asked.map((k) => [k, found[k] ?? null])) }))
    loadPhotos(missingPhotos)
      .then((res) => keep(res.data?.photos ?? {}))
      .catch(() => keep({}))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se piden al cambiar las filas que se ven, no el adaptador
  }, [missingPhotos])
  const photoOf = (r) => r.photo ?? photos[keyOf(r)] ?? null

  const toggle = (key) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  function toggleCleanPage() {
    setMarked((prev) => {
      const next = new Set(prev)
      for (const r of visibleClean) {
        if (allCleanMarked) next.delete(keyOf(r))
        else next.add(keyOf(r))
      }
      return next
    })
  }

  async function run(fn, done) {
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      if (done) setNotice(done(res.data))
      await onChanged()
      return true
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const unmark = (keys) =>
    setMarked((prev) => {
      const next = new Set(prev)
      for (const k of keys) next.delete(k)
      return next
    })

  // ✓ o ⚠ de a varios: solo los que no tienen aviso
  async function approveMarked(decision = 'ok') {
    const label = APPROVALS[decision]
    const { ok, withAlerts } = splitForApproval(allRows, chosen, keyOf)
    if (ok.length === 0) return setError('Los que marcaste tienen avisos: míralos uno por uno o con «Ver los N».')
    if (withAlerts.length > 0) {
      const names = withAlerts.slice(0, 3).map(nameOf)
      const more = withAlerts.length > 3 ? ` y ${n(withAlerts.length - 3)} más` : ''
      const go = await confirm({
        title: `¿Marcar ${ok.length === 1 ? `1 como ${label.one}` : `${n(ok.length)} como ${label.many}`}?`,
        message: `Marcaste ${n(chosen.length)}, pero ${withAlerts.length === 1 ? '1 tiene aviso y no se marca' : `${n(withAlerts.length)} tienen aviso y no se marcan`} de a varios: ${names.join(', ')}${more}. Míralos uno por uno o con «Ver los N»: siguen marcados en la tabla.`,
        confirmLabel: `${label.icon} Marcar ${n(ok.length)}`,
      })
      if (!go) return
    }
    const keys = ok.map(keyOf)
    if (
      await run(
        () => ad.decide(keys, decision),
        (d) =>
          d.decided === 1 ? `${label.icon} 1 quedó como ${label.one}.` : `${label.icon} ${n(d.decided)} quedaron como ${label.many}.`,
      )
    )
      unmark(keys)
  }
  async function reject(keys, form) {
    if (
      await run(
        () => ad.decide(keys, 'rejected', form),
        (d) => (d.decided === 1 ? '✗ 1 quedó por fuera.' : `✗ ${n(d.decided)} quedaron por fuera.`),
      )
    ) {
      unmark(keys)
      setAction(null)
    }
  }
  async function giveBack(keys, form) {
    if (await run(() => ad.giveBack(keys, form), (d) => ad.returnedNotice(d.returned))) {
      unmark(keys)
      setAction(null)
    }
  }
  const approveOne = (r, decision = 'ok') =>
    run(
      () => ad.decideOne(r, decision),
      () => `${APPROVALS[decision].icon} ${nameOf(r)}: ${APPROVALS[decision].one}.`,
    )

  // Corregir en la celda: guarda, y con Enter baja a la siguiente fila (el mismo dato)
  async function saveCell(next) {
    const cell = editing
    if (!cell) return
    const row = allRows.find((r) => keyOf(r) === cell.key)
    const before = row?.[cell.field] ?? ''
    if (row && cell.value.trim() !== String(before).trim()) {
      const okSaved = await run(() => ad.fix(row, cell.field, cell.value))
      if (!okSaved) return
    }
    if (next) {
      const i = visible.findIndex((r) => keyOf(r) === cell.key)
      const below = visible[i + 1]
      setEditing(below ? { key: keyOf(below), field: cell.field, value: below[cell.field] ?? '' } : null)
    } else setEditing(null)
  }
  const unfix = (r, field) =>
    run(
      () => ad.unfix(r, field),
      () => 'Quedó como estaba.',
    )

  const chips = [
    ['all', 'Por verificar'],
    ['clean', 'Sin aviso'],
    ['alerts', 'Con aviso'],
    ['skipped', 'Saltados'],
  ].filter(([id]) => id === 'all' || counts[id] > 0)

  return (
    // En pantallas grandes la tabla usa el ancho de la pantalla (hasta 1.600 px), no solo el de la página
    <section
      className={`rounded-card bg-surface shadow-card-sm p-3 sm:p-4 space-y-3 ${
        wide ? 'lg:relative lg:left-1/2 lg:w-[min(1600px,calc(100vw-3rem))] lg:-translate-x-1/2' : ''
      }`}
      aria-label="Lo que falta verificar"
    >
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-2">
        {chips.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeChip === id}
            onClick={() => {
              setChip(id)
              setShown(STEP)
            }}
            className={`h-9 px-3 rounded-full text-[13px] font-medium border ${
              activeChip === id ? 'bg-accent text-white border-accent' : 'bg-surface text-ink border-hairline hover:bg-field'
            }`}
          >
            {label} · {n(counts[id])}
          </button>
        ))}
        {leaders?.length > 1 && (
          <select
            value={activeLeader}
            onChange={(e) => {
              setLeader(e.target.value)
              setShown(STEP)
            }}
            aria-label="Líder"
            className="h-10 w-full sm:w-64 sm:ml-auto rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink"
          >
            <option value="">Todos los líderes ({n(allRows.length)})</option>
            {leaders.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label} ({n(l.count)})
              </option>
            ))}
          </select>
        )}
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(STEP)
          }}
          placeholder="Buscar por nombre, cédula o celular"
          aria-label="Buscar"
          className={`h-10 w-full sm:w-72 rounded-card-sm border border-hairline bg-field px-3 text-[15px] text-ink ${leaders?.length > 1 ? '' : 'sm:ml-auto'}`}
        />
      </div>
      {truncated && (
        <p className="text-[13px] text-ink-2">Se ven los primeros {n(allRows.length)}: escoge un coordinador para ver solo los suyos.</p>
      )}

      {error && (
        <p role="alert" className="text-[14px] text-bad bg-bad/10 rounded-card-sm px-3 py-2">
          {error}
        </p>
      )}
      {notice && (
        <div role="status" className="flex items-center gap-3 text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
          <span className="flex-1 min-w-0">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-ink-2">
            ×
          </button>
        </div>
      )}

      {chosen.length > 0 &&
        (action?.kind === 'return' && action.many ? (
          <ReturnForm
            count={chosen.length}
            busy={busy}
            options={ad.returnOptions}
            title="¿Qué tienen que corregir?"
            to={ad.to}
            intro={ad.returnIntro(true)}
            onCancel={() => setAction(null)}
            onSubmit={(form) => giveBack(chosen, form)}
          />
        ) : action?.kind === 'reject' && action.many ? (
          <RejectForm
            count={chosen.length}
            busy={busy}
            options={ad.rejectOptions}
            onCancel={() => setAction(null)}
            onSubmit={(form) => reject(chosen, form)}
          />
        ) : (
          <div
            className={`flex flex-wrap items-center gap-2 rounded-card-sm border border-accent/30 bg-accent/5 px-3 py-2 ${
              phone ? 'sticky bottom-2 z-10 shadow-card-sm bg-surface' : ''
            }`}
          >
            <span className="flex-1 min-w-[120px] text-[14px] font-semibold text-ink">
              {chosen.length === 1 ? '1 marcada' : `${n(chosen.length)} marcadas`}
            </span>
            <button type="button" onClick={() => setMarked(new Set())} className="min-h-10 px-2 text-[14px] text-ink-2">
              Quitar marcas
            </button>
            <button
              type="button"
              onClick={() => setAction({ kind: 'return', many: true })}
              disabled={busy}
              className="min-h-10 px-4 rounded-full border border-accent/40 bg-surface text-accent text-[14px] font-semibold disabled:opacity-50"
            >
              ↩ Devolver…
            </button>
            <button
              type="button"
              onClick={() => setAction({ kind: 'reject', many: true })}
              disabled={busy}
              className="min-h-10 px-4 rounded-full border border-bad/40 bg-surface text-bad text-[14px] font-semibold disabled:opacity-50"
            >
              ✗ No entra…
            </button>
            <button
              type="button"
              onClick={() => approveMarked('unlisted')}
              disabled={busy}
              className="min-h-10 px-4 rounded-full border border-warn/50 bg-warn/10 text-ink text-[14px] font-semibold disabled:opacity-50"
            >
              ⚠ No aparecen ({n(approvable)})
            </button>
            <button
              type="button"
              onClick={() => approveMarked('ok')}
              disabled={busy}
              className="min-h-10 px-4 rounded-full bg-ok text-white text-[14px] font-semibold disabled:opacity-50"
            >
              ✓ Correctos ({n(approvable)})
            </button>
          </div>
        ))}

      {list.length === 0 ? (
        <p className="text-[14px] text-ink-2 py-4 text-center">Nadie con ese filtro.</p>
      ) : phone ? (
        <ul className="space-y-2.5" aria-label="Personas por verificar">
          {visible.map((r) => (
            <li
              key={keyOf(r)}
              className={`rounded-card-sm border p-3 space-y-2 ${marked.has(keyOf(r)) ? 'border-accent' : 'border-hairline'}`}
            >
              <div className="flex gap-3 items-start">
                <input
                  type="checkbox"
                  checked={marked.has(keyOf(r))}
                  onChange={() => toggle(keyOf(r))}
                  aria-label={`Marcar a ${nameOf(r)}`}
                  className="w-6 h-6 mt-0.5 accent-[var(--apple-accent)]"
                />
                <PersonPhotoThumb key={photoOf(r)?.thumb ?? 'sin'} photo={photoOf(r)} name={nameOf(r)} size="w-14 h-14" />
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-semibold text-ink">{nameOf(r)}</p>
                  <p className="text-[13px] text-ink-2">
                    {r.cedula} · {r.phone || 'sin celular'}
                  </p>
                  <p className="text-[13px] text-ink-2">{[r.address, r.neighborhood].filter(Boolean).join(', ') || 'Sin dirección'}</p>
                  {ad.showLeader && r.leaderName && <p className="text-[12px] text-ink-2">Líder {titleCaseName(r.leaderName)}</p>}
                </div>
                <button type="button" onClick={() => onOpen(keyOf(r))} className="text-[14px] font-semibold text-accent min-h-9">
                  Corregir
                </button>
              </div>
              <AlertChips row={r} ad={ad} onGroup={onGroup} big />
              <RowButtons row={r} keyOf={keyOf} busy={busy} onOk={approveOne} onAction={setAction} big />
              <RowForm
                row={r}
                ad={ad}
                action={action}
                busy={busy}
                onCancel={() => setAction(null)}
                reject={reject}
                giveBack={giveBack}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <div
            role="table"
            aria-label="Personas por verificar"
            className={`${wide ? 'min-w-[1030px]' : 'min-w-[940px]'} border border-hairline rounded-card-sm overflow-hidden text-[13px]`}
          >
            <div role="row" className={`${GRID} items-center px-3 py-2 bg-field text-[12px] font-semibold text-ink-2`}>
              <span role="columnheader">
                <input
                  type="checkbox"
                  checked={allCleanMarked}
                  onChange={toggleCleanPage}
                  disabled={visibleClean.length === 0}
                  aria-label="Marcar los sin aviso de esta página"
                  title="Marcar los sin aviso de esta página"
                  className="w-4 h-4 accent-[var(--apple-accent)]"
                />
              </span>
              <span role="columnheader">Foto</span>
              <span role="columnheader">Cédula</span>
              {COLUMNS.map(([, label]) => (
                <span key={label} role="columnheader">
                  {label}
                </span>
              ))}
              <span role="columnheader">Avisos</span>
              <span role="columnheader">Decidir</span>
            </div>
            {visible.map((r) => (
              <div key={keyOf(r)} className="border-t border-hairline">
                <div role="row" className={`${GRID} items-center px-3 py-1.5 ${marked.has(keyOf(r)) ? 'bg-accent/5' : ''}`}>
                  <span role="cell">
                    <input
                      type="checkbox"
                      checked={marked.has(keyOf(r))}
                      onChange={() => toggle(keyOf(r))}
                      aria-label={`Marcar a ${nameOf(r)}`}
                      className="w-4 h-4 accent-[var(--apple-accent)]"
                    />
                  </span>
                  <span role="cell">
                    <PersonPhotoThumb key={photoOf(r)?.thumb ?? 'sin'} photo={photoOf(r)} name={nameOf(r)} />
                  </span>
                  <span role="cell" className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpen(keyOf(r))}
                      className={`text-ink hover:text-accent hover:underline tabular-nums ${ad.flagged(r, 'cedula') ? 'rounded px-1 -mx-1 bg-warn/15' : ''}`}
                      title="Abrir uno por uno"
                    >
                      {r.cedula}
                    </button>
                    {ad.showLeader && r.leaderName && (
                      <span className="block text-[11px] text-ink-2 truncate" title={`Líder ${titleCaseName(r.leaderName)}`}>
                        Líder {titleCaseName(r.leaderName)}
                      </span>
                    )}
                    {r.corrected && <span className="block text-[11px] text-accent">{ad.correctedLabel}</span>}
                    {r.review && <span className="block text-[11px] text-warn">pide revisarla otra vez</span>}
                    {skipped.has(keyOf(r)) && <span className="block text-[11px] text-ink-2">saltado</span>}
                  </span>
                  {COLUMNS.map(([field, label]) => (
                    <Cell
                      key={field}
                      row={r}
                      rowKey={keyOf(r)}
                      flagged={ad.flagged(r, field)}
                      field={field}
                      label={label}
                      editing={editing}
                      setEditing={setEditing}
                      onSave={saveCell}
                      onUnfix={unfix}
                      busy={busy}
                    />
                  ))}
                  <span role="cell">
                    <AlertChips row={r} ad={ad} onGroup={onGroup} />
                  </span>
                  <span role="cell">
                    <RowButtons row={r} keyOf={keyOf} busy={busy} onOk={approveOne} onAction={setAction} />
                  </span>
                </div>
                <RowForm
                  row={r}
                  ad={ad}
                  action={action}
                  busy={busy}
                  onCancel={() => setAction(null)}
                  reject={reject}
                  giveBack={giveBack}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-2">
        {!phone && (
          <span className="flex-1 min-w-[200px]">{ad.fixHint}</span>
        )}
        {list.length > shown && (
          <button
            type="button"
            onClick={() => setShown((s) => s + STEP)}
            className="ml-auto min-h-10 px-4 rounded-full border border-accent/40 text-accent text-[14px] font-semibold"
          >
            Ver {n(Math.min(STEP, list.length - shown))} más
          </button>
        )}
      </div>
    </section>
  )
}

// Un dato de la fila: se toca para corregirlo; corregido, en verde con «Deshacer»
function Cell({ row, rowKey, flagged, field, label, editing, setEditing, onSave, onUnfix, busy }) {
  const isEditing = editing?.key === rowKey && editing.field === field
  const fixed = row.fixed && field in row.fixed
  const alert = flagged
  if (isEditing)
    return (
      <span role="cell" className="min-w-0">
        <input
          autoFocus
          value={editing.value}
          disabled={busy}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onSave(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(null)
            }
          }}
          onBlur={() => onSave(false)}
          aria-label={`${label} de ${nameOf(row)}`}
          className="w-full h-8 rounded-md border-2 border-accent bg-surface px-1.5 text-[13px] text-ink"
        />
        <span className="block text-[11px] text-ink-2 mt-0.5">Enter guarda y baja · Esc cancela</span>
      </span>
    )
  return (
    <span role="cell" className="min-w-0">
      <button
        type="button"
        onClick={() => setEditing({ key: rowKey, field, value: row[field] ?? '' })}
        aria-label={`Corregir ${label.toLowerCase()} de ${nameOf(row)}`}
        title={row[field] || undefined}
        className={`w-full text-left line-clamp-2 break-words rounded px-1 -mx-1 py-0.5 hover:bg-field ${fixed ? 'bg-ok/10 text-ink' : alert ? 'bg-warn/15 text-ink' : 'text-ink'}`}
      >
        {row[field] || <span className="text-ink-2">—</span>}
      </button>
      {fixed && (
        <span className="block text-[11px] text-ok">
          corregido ·{' '}
          <button type="button" onClick={() => onUnfix(row, field)} disabled={busy} className="underline">
            Deshacer
          </button>
        </span>
      )}
    </span>
  )
}

function AlertChips({ row, ad, onGroup, big = false }) {
  const groups = ad.groupAlerts(row.alerts)
  const others = (row.alerts ?? []).filter((a) => !groups.includes(a))
  if (!row.alerts?.length) return <span className="text-ink-2">—</span>
  const size = big ? 'text-[12px] px-2.5 py-1.5' : 'text-[12px] px-2 py-0.5'
  return (
    <span className="flex flex-wrap gap-1">
      {groups.map((a) => (
        <button
          key={a.kind}
          type="button"
          onClick={() => onGroup({ key: ad.keyOf(row), kind: a.kind })}
          className={`rounded-full border ${size} ${ALERT_TONES[a.tone] ?? ALERT_TONES.warn} hover:underline`}
        >
          {ad.alertChip(a)} ×{n(a.count)}
          {big ? ' · Ver' : ''}
        </button>
      ))}
      {others.map((a) => (
        <span key={a.kind} title={a.text} className={`rounded-full border ${size} ${ALERT_TONES[a.tone] ?? ALERT_TONES.info}`}>
          {ad.alertShort(a)}
        </span>
      ))}
    </span>
  )
}

// ✓ ⚠ ✗ ↩, en el mismo orden que «Uno por uno»; en el celular, en dos filas de dos
function RowButtons({ row, keyOf, busy, onOk, onAction, big = false }) {
  const size = big ? 'min-h-11 text-[14px]' : 'w-10 h-9 text-[15px]'
  return (
    <span className={big ? 'grid grid-cols-2 gap-1.5' : 'flex gap-1'}>
      <button
        type="button"
        disabled={busy}
        onClick={() => onOk(row, 'ok')}
        aria-label={`Correcto: ${nameOf(row)}`}
        title="Correcto"
        className={`${size} rounded-lg border border-ok/40 bg-ok/10 text-ok font-bold disabled:opacity-50`}
      >
        {big ? '✓ Correcto' : '✓'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onOk(row, 'unlisted')}
        aria-label={`No aparece en ningún sistema: ${nameOf(row)}`}
        title="No aparece en ningún sistema (entra, para verificarla después)"
        className={`${size} rounded-lg border border-warn/50 bg-warn/10 text-ink font-bold disabled:opacity-50`}
      >
        {big ? '⚠ No aparece' : '⚠'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onAction({ kind: 'reject', key: keyOf(row) })}
        aria-label={`No entra: ${nameOf(row)}`}
        title="No entra"
        className={`${size} rounded-lg border border-bad/40 bg-bad/10 text-bad font-bold disabled:opacity-50`}
      >
        {big ? '✗ No entra' : '✗'}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onAction({ kind: 'return', key: keyOf(row) })}
        aria-label={`Devolver: ${nameOf(row)}`}
        title="Devolver para corregir"
        className={`${size} rounded-lg border border-accent/40 bg-accent/10 text-accent font-bold disabled:opacity-50`}
      >
        {big ? '↩ Devolver' : '↩'}
      </button>
    </span>
  )
}

// El ✗ o el ↩ de una sola fila, debajo de ella
function RowForm({ row, ad, action, busy, onCancel, reject, giveBack }) {
  const key = ad.keyOf(row)
  if (!action || action.many || action.key !== key) return null
  return (
    <div className="px-3 pb-3">
      {action.kind === 'reject' ? (
        <RejectForm busy={busy} options={ad.rejectOptions} onCancel={onCancel} onSubmit={(form) => reject([key], form)} />
      ) : (
        <ReturnForm
          busy={busy}
          options={ad.returnOptions}
          title={`¿Qué tiene que corregir ${nameOf(row)}?`}
          to={ad.to}
          intro={ad.returnIntro(false)}
          onCancel={onCancel}
          onSubmit={(form) => giveBack([key], form)}
        />
      )}
    </div>
  )
}

export default CampaignWorkTable
