import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import useVisibleInterval from '../hooks/useVisibleInterval.js'
import { control } from './assignmentsUi.jsx'
import {
  ACCESS_FILTERS,
  accessCounts,
  accountEndsFirst,
  digitState,
  digitText,
  downloadNotIn,
  filterAccess,
  lacksPhotos,
  lacksVerifier,
  mergePresence,
  noVerifierWarning,
  notInFilename,
  photosText,
  presenceSummary,
  presenceText,
  verifierLoadText,
} from '../utils/coordinatorDigit.js'
import { PLAZO_OPTIONS, bogotaDateInput, deadlineFor, deadlineProblem, untilPhrase } from '../utils/accessDeadline.js'
import { initials } from '../utils/digitizers.js'
import AlertBadge from './AlertBadge.jsx'
import CoordinatorActivity from './CoordinatorActivity.jsx'
import CoordinatorHelpersSheet from './CoordinatorHelpersSheet.jsx'
import CoordinatorAlertSettings from './CoordinatorAlertSettings.jsx'
import OwnFieldsSheet from './OwnFieldsSheet.jsx'
import { hasOwn, ownSavedNotice, ownShort } from '../utils/requiredFields.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Cargas › Digitadores › Coordinadores: qué ve cada coordinador con su cuenta
// (todo empieza apagado), uno por uno o a varios a la vez: digitar los
// afiliados de sus líderes (con plazo), ver lo que no entró y por qué, ver
// «Mis Líderes», y quién le verifica lo que digita. También quién está en
// línea (se pone al día sola cada 30 s), lo de hoy, y si le faltan fotos
// (la suya o la de sus líderes) con «Foto obligatoria para digitar».
// Ver backend-eve/src/digitizers/coordinator-digit.service.ts.
// Punto 92: «Campos obligatorios…» a la medida de los marcados (vale también para sus ayudantes) y, al
// apagarle digitar a un coordinador, el aviso de que sus líderes que digitan siguen pudiendo.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'
const primary = 'h-11 px-4 rounded-card-sm bg-accent text-white text-[15px] font-semibold disabled:opacity-50'
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const people = (count) => (count === 1 ? '1 coordinador' : `${n(count)} coordinadores`)
// Al apagarle digitar: sus líderes que digitan su propia gente siguen (se manejan en su pestaña)
const leadersKeepText = (count) =>
  count > 0
    ? `${count === 1 ? 'Su líder que digita sigue' : `Sus ${n(count)} líderes que digitan siguen`} pudiendo; se manejan en «Líderes que digitan».`
    : ''

function Switch({ on, label, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      disabled={disabled}
      className={`shrink-0 w-11 h-6 rounded-full transition-colors relative disabled:opacity-50 ${on ? 'bg-accent' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`}
      />
    </button>
  )
}

function DigitizerCoordinatorsTab({ onVerify }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null) // { kind: 'digit' | 'verifier' | 'rejected' | 'leaders', cedulas, current? }
  const [activityOf, setActivityOf] = useState(null) // { cedula, name }: su calendario de actividad
  const [helpersOf, setHelpersOf] = useState(null) // { cedula, name }: sus ayudantes (ver CoordinatorHelpersSheet)
  const [presence, setPresence] = useState(null)
  // Los campos obligatorios de la columna de coordinadores (para «Como todos» al ponerlos a su medida)
  const [required, setRequired] = useState(null)
  useEffect(() => {
    api
      .get('/digitizers/required-fields')
      .then((res) => setRequired(res.data))
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await api.get('/coordinator-access')
      setData(res.data)
      setPresence(null)
      setError('')
    } catch {
      setError('No se pudo cargar la lista de coordinadores. Revisa tu conexión e inténtalo de nuevo.')
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])
  // Quién está en línea y lo de hoy: liviano, cada 30 s mientras se ve la pestaña
  const loadPresence = useCallback(() => {
    api
      .get('/coordinator-access/presence')
      .then((res) => setPresence(res.data))
      .catch(() => {})
  }, [])
  useVisibleInterval(loadPresence, 30_000)

  const rows = useMemo(() => mergePresence(data?.coordinators ?? [], presence), [data, presence])
  const shown = useMemo(() => filterAccess(rows, filter, query), [rows, filter, query])
  const counts = useMemo(() => accessCounts(rows), [rows])
  const summary = useMemo(() => presenceSummary(rows), [rows])
  const warning = useMemo(() => noVerifierWarning(rows), [rows])
  const photoRequired = data?.settings?.photoRequired ?? true
  // «Alertas de datos raros»: la ventana con los números (ver CoordinatorAlertSettings)
  const [alertSettingsOpen, setAlertSettingsOpen] = useState(false)
  const verifiers = data?.verifiers ?? []
  const marked = rows.filter((r) => selected.has(r.cedula))
  const allShownMarked = shown.length > 0 && shown.every((r) => selected.has(r.cedula))

  async function change(cedulas, set, okText, extra = {}) {
    setBusy(true)
    try {
      await api.patch('/coordinator-access', { cedulas, set, ...extra })
      setNotice(okText)
      setDialog(null)
      await load()
      return true
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
      return false
    } finally {
      setBusy(false)
    }
  }

  function toggleOne(cedula) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }
  function toggleShown() {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of shown) {
        if (allShownMarked) next.delete(r.cedula)
        else next.add(r.cedula)
      }
      return next
    })
  }

  async function setPhotoRequired(on) {
    setBusy(true)
    try {
      await api.patch('/coordinator-access/settings', { photoRequired: on })
      setNotice(
        on
          ? 'Foto obligatoria: antes de digitar, cada coordinador pone su foto y la de cada líder.'
          : 'La foto ya no es obligatoria para digitar.',
      )
      await load()
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function downloadOne(row) {
    try {
      const res = await api.get('/coordinator-access/not-in', { params: { coordinator: row.cedula } })
      await downloadNotIn(res.data, notInFilename(row.name))
    } catch {
      setNotice('No se pudo bajar el Excel. Revisa tu conexión e inténtalo de nuevo.')
    }
  }

  if (error) return <p className="text-sm text-bad bg-red-50 rounded-card-sm px-4 py-3">{error}</p>
  if (!data) return <p className="text-sm text-ink-2">Cargando…</p>

  const markedCedulas = marked.map((r) => r.cedula)
  return (
    <div className="space-y-3">
      <section className={card} aria-labelledby="coordinadores-titulo">
        <h3 id="coordinadores-titulo" className="text-[17px] font-semibold text-ink">
          Coordinadores
        </h3>
        <p className="text-[13px] text-ink-2 mt-0.5">
          Cada coordinador entra con su cuenta de coordinador (la de Credenciales). Aquí decides qué ve: <b>digitar</b> los afiliados de sus
          líderes (con plazo, si quieres), <b>lo que no entró</b> y por qué, y <b>Mis Líderes</b>. Todo empieza apagado. Lo que
          digitan pasa por un verificador antes de que lo puedas integrar.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[14px] text-ink flex items-center gap-2" role="status" aria-label="Quién está en línea">
            <span className={`w-2 h-2 rounded-full ${summary.online ? 'bg-green-600' : 'bg-gray-300'}`} aria-hidden="true" />
            <b>{summary.online === 1 ? '1 en línea ahora' : `${n(summary.online)} en línea ahora`}</b>
            <span className="text-ink-2">·</span>
            <span>{summary.today === 1 ? '1 registro hoy' : `${n(summary.today)} registros hoy`}</span>
          </p>
          <label className="flex items-center gap-2.5 text-[14px] text-ink">
            <Switch on={photoRequired} label="Foto obligatoria para digitar" disabled={busy} onChange={setPhotoRequired} />
            <span>
              <b>Foto obligatoria para digitar</b> <span className="text-ink-2">· la suya y la de cada líder</span>
            </span>
          </label>
          <button
            type="button"
            onClick={() => setAlertSettingsOpen(true)}
            className="min-h-9 text-[14px] font-medium text-accent hover:underline"
          >
            ⚠ Alertas de datos raros…
          </button>
        </div>
        {alertSettingsOpen && (
          <CoordinatorAlertSettings
            settings={data.settings?.alerts}
            onClose={() => setAlertSettingsOpen(false)}
            onSaved={async () => {
              setAlertSettingsOpen(false)
              setNotice('Listo: las alertas avisan con los números nuevos.')
              await load()
            }}
          />
        )}
        {verifiers.length === 0 && (
          <p className="mt-3 text-[13px] rounded-card-sm bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
            Todavía no tienes verificadores: en «Equipo», dale «Editar» a un digitador y marca «Verificar lo que llenan los coordinadores».
          </p>
        )}
        {warning && (
          <div role="note" className="mt-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5">
            <p className="text-[14px] font-semibold text-amber-900">⚠ {warning.title}</p>
            <p className="text-[13px] text-amber-900 mt-0.5">{warning.text}</p>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
              {warning.waiting > 0 && onVerify && (
                <button type="button" onClick={onVerify} className="min-h-9 text-[13px] font-semibold text-accent">
                  Verificarlos tú ›
                </button>
              )}
              {filter !== 'noVerifier' && (
                <button type="button" onClick={() => setFilter('noVerifier')} className="min-h-9 text-[13px] font-semibold text-accent">
                  Ver cuáles ›
                </button>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Filtrar coordinadores">
          {ACCESS_FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`h-9 px-3 rounded-full text-[13px] font-medium border ${
                filter === id ? 'bg-accent text-white border-accent' : 'border-hairline text-ink hover:bg-field'
              }`}
            >
              {label} <span className={filter === id ? 'opacity-80' : 'text-ink-2'}>{n(counts[id])}</span>
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre, grupo o cédula"
          aria-label="Buscar coordinador"
          className={`${control} w-full mt-3`}
        />
      </section>

      {notice && (
        <p role="status" className="text-[14px] rounded-card-sm bg-field text-ink px-4 py-2.5 flex items-center gap-3">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-ink-2 text-lg leading-none">
            ×
          </button>
        </p>
      )}

      {rows.length === 0 ? (
        <p className={`${card} text-[14px] text-ink-2`}>Todavía no hay coordinadores en la campaña.</p>
      ) : shown.length === 0 ? (
        <p className={`${card} text-[14px] text-ink-2`}>Ningún coordinador con ese filtro.</p>
      ) : (
        <section className="bg-surface rounded-card shadow-card-sm" aria-label="Lista de coordinadores">
          <div className="hidden lg:grid grid-cols-[28px_1.5fr_1.25fr_0.75fr_0.75fr_1.3fr_1fr] gap-3 px-4 py-2.5 border-b border-hairline text-[12px] font-semibold text-ink-2 items-center">
            <input
              type="checkbox"
              checked={allShownMarked}
              onChange={toggleShown}
              aria-label="Marcar todos los que se ven"
              className="w-5 h-5 accent-[var(--color-accent)]"
            />
            <span>Coordinador</span>
            <span>Digitar</span>
            <span>Ve lo que no entró</span>
            <span>Mis Líderes</span>
            <span>Verificador</span>
            <span>Registros</span>
          </div>
          <label className="lg:hidden flex items-center gap-3 px-4 py-3 border-b border-hairline text-[14px] text-ink">
            <input type="checkbox" checked={allShownMarked} onChange={toggleShown} className="w-5 h-5 accent-[var(--color-accent)]" />
            Marcar {shown.length === rows.length ? 'todos' : `los ${n(shown.length)} que se ven`}
          </label>
          <ul>
            {shown.map((row) => (
              <CoordinatorRow
                key={row.cedula}
                row={row}
                verifiers={verifiers}
                marked={selected.has(row.cedula)}
                busy={busy}
                onMark={() => toggleOne(row.cedula)}
                onChange={(set, okText) => change([row.cedula], set, okText)}
                onFields={() => setDialog({ kind: 'fields', cedulas: [row.cedula] })}
                onDigit={() => setDialog({ kind: 'digit', cedulas: [row.cedula], current: row })}
                onDownload={() => downloadOne(row)}
                onActivity={() => setActivityOf({ cedula: row.cedula, name: row.name })}
                onHelpers={() => setHelpersOf({ cedula: row.cedula, name: row.name })}
              />
            ))}
          </ul>
        </section>
      )}

      {marked.length > 0 && (
        // Pegada abajo mientras se ve la lista (dentro del panel: no la tapa el menú)
        <div className="sticky bottom-0 z-30 rounded-card bg-surface/95 backdrop-blur border border-hairline shadow-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[14px] text-ink mr-auto">
              <b>{marked.length === 1 ? '1 marcado' : `${n(marked.length)} marcados`}</b>{' '}
              <button type="button" onClick={() => setSelected(new Set())} className="ml-2 text-accent font-medium">
                Desmarcar
              </button>
            </p>
            <button
              type="button"
              className={`${small} bg-accent text-white border-accent hover:bg-accent`}
              onClick={() => setDialog({ kind: 'verifier', cedulas: markedCedulas })}
            >
              Asignar verificador ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'digit', cedulas: markedCedulas })}>
              Digitar ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'rejected', cedulas: markedCedulas })}>
              Lo que no entró ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'leaders', cedulas: markedCedulas })}>
              Mis Líderes ▾
            </button>
            <button type="button" className={small} onClick={() => setDialog({ kind: 'fields', cedulas: markedCedulas })}>
              Campos obligatorios…
            </button>
          </div>
        </div>
      )}

      {activityOf && <CoordinatorActivity cedula={activityOf.cedula} name={activityOf.name} onClose={() => setActivityOf(null)} />}
      {helpersOf && <CoordinatorHelpersSheet cedula={helpersOf.cedula} name={helpersOf.name} onClose={() => setHelpersOf(null)} onChanged={load} />}
      {dialog?.kind === 'digit' && (
        <DigitSheet dialog={dialog} rows={markedRows(rows, dialog.cedulas)} busy={busy} onClose={() => setDialog(null)} onSave={change} />
      )}
      {dialog?.kind === 'fields' && (
        <OwnFieldsSheet
          group="coordinator"
          cedulas={dialog.cedulas}
          names={markedRows(rows, dialog.cedulas).map((r) => r.name)}
          groupList={required?.coordinator ?? []}
          current={dialog.cedulas.length === 1 ? (markedRows(rows, dialog.cedulas)[0]?.own ?? null) : null}
          onClose={() => setDialog(null)}
          onSaved={async (res) => {
            setDialog(null)
            setNotice(ownSavedNotice('coordinator', res))
            if (dialog.cedulas.length > 1) setSelected(new Set())
            await load()
          }}
        />
      )}
      {dialog?.kind === 'verifier' && (
        <ChoiceSheet
          title={`¿Quién les verifica? · ${people(dialog.cedulas.length)}`}
          subtitle="Lo que ya se verificó se queda; lo que falta pasa al que escojas."
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            ...verifiers.map((v) => ({
              key: v.username,
              label: v.name,
              detail: verifierLoadText(v),
              pick: () => change(dialog.cedulas, { verifier: v.username }, `${titleCaseName(v.name)} verifica a ${people(dialog.cedulas.length)}`),
            })),
            {
              key: '-',
              label: 'Quitar verificador',
              danger: true,
              detail: 'Lo que digiten lo verificas tú (en «Verificar»), hasta que les asignes uno.',
              pick: () => change(dialog.cedulas, { verifier: null }, `${people(dialog.cedulas.length)}: lo verificas tú`),
            },
          ]}
          empty="Todavía no tienes verificadores: en «Equipo», dale «Editar» a un digitador y marca «Verificar lo que llenan los coordinadores»."
        />
      )}
      {dialog?.kind === 'rejected' && (
        <ChoiceSheet
          title={`Lo que no entró · ${people(dialog.cedulas.length)}`}
          subtitle="El motivo se guarda siempre: esto solo decide si ellos lo ven."
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            {
              key: 'on',
              label: 'Que lo vean',
              detail: 'Ven cada registro que no entró, con el motivo y la fecha, para volverlo a digitar bien.',
              pick: () => change(dialog.cedulas, { showRejected: true }, `${people(dialog.cedulas.length)} ya ven lo que no entró`),
            },
            {
              key: 'off',
              label: 'Que no lo vean',
              detail: 'Lo ya revisado les sale solo como «Revisado».',
              pick: () => change(dialog.cedulas, { showRejected: false }, `${people(dialog.cedulas.length)} ya no ven lo que no entró`),
            },
          ]}
        />
      )}
      {dialog?.kind === 'leaders' && (
        <ChoiceSheet
          title={`Mis Líderes · ${people(dialog.cedulas.length)}`}
          subtitle="Su pantalla de siempre: sus líderes, cuántos afiliados llevan, el mapa…"
          busy={busy}
          onClose={() => setDialog(null)}
          options={[
            {
              key: 'on',
              label: 'Mostrar',
              pick: () => change(dialog.cedulas, { showLeaders: true }, `${people(dialog.cedulas.length)} ya ven «Mis Líderes»`),
            },
            {
              key: 'off',
              label: 'Ocultar',
              detail: 'Con la cuenta solo ven lo de digitar (si lo tienen).',
              pick: () => change(dialog.cedulas, { showLeaders: false }, `${people(dialog.cedulas.length)} ya no ven «Mis Líderes»`),
            },
          ]}
        />
      )}
    </div>
  )
}

function CoordinatorRow({ row, verifiers, marked, busy, onMark, onChange, onFields, onDigit, onDownload, onActivity, onHelpers }) {
  const state = digitState(row)
  const noVerifier = state !== 'off' && lacksVerifier(row)
  const presence = presenceText(row)
  const photos = lacksPhotos(row) ? photosText(row) : ''
  const verifierValue = row.verifier && row.verifierName ? row.verifier : ''
  return (
    <li
      className={`grid grid-cols-[28px_1fr] lg:grid-cols-[28px_1.5fr_1.25fr_0.75fr_0.75fr_1.3fr_1fr] gap-x-3 gap-y-2.5 px-4 py-3.5 border-b border-hairline last:border-b-0 lg:items-center ${marked ? 'bg-accent/5' : ''}`}
    >
      <input
        type="checkbox"
        checked={marked}
        onChange={onMark}
        aria-label={`Marcar a ${row.name}`}
        className="w-5 h-5 mt-0.5 lg:mt-0 accent-[var(--color-accent)]"
      />
      <div className="min-w-0 flex items-start gap-2.5">
        <Avatar row={row} />
        <div className="min-w-0">
          <button type="button" onClick={onActivity} className="text-left text-[15px] font-semibold text-ink break-words hover:text-accent hover:underline">
            {titleCaseName(row.name)}
          </button>
          {presence && <p className={`text-[12px] ${presence.online ? 'text-green-700 font-medium' : 'text-ink-2'}`}>{presence.text}</p>}
          <p className="text-[12px] text-ink-2">
            {row.groupName ?? 'Sin grupo'}
            {!row.hasAccount && (
              <span className="ml-1.5 rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[11px] font-semibold">Sin cuenta</span>
            )}
          </p>
          {photos && <p className="text-[12px] text-amber-900">{photos}</p>}
          <button type="button" onClick={onHelpers} className="mt-0.5 text-[12px] font-medium text-accent hover:underline">
            {row.helpers > 0 ? `${row.helpers === 1 ? '1 ayudante' : `${n(row.helpers)} ayudantes`} ›` : '+ Ayudantes'}
          </button>
          {hasOwn(row.own) && (
            <button
              type="button"
              onClick={onFields}
              aria-label={`Campos obligatorios a su medida: ${ownShort(row.own)}. Cambiar`}
              className="mt-1 flex flex-wrap items-center gap-1.5 text-left text-[12px]"
            >
              <span className="rounded-full bg-accent/10 text-accent px-2 py-0.5 font-semibold">A su medida</span>
              <span className="text-ink-2">{ownShort(row.own)}</span>
            </button>
          )}
        </div>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.digitEnabled}
          label={`Digitar · ${row.name}`}
          disabled={busy}
          onChange={(on) =>
            onChange(
              { digitEnabled: on },
              on ? `${titleCaseName(row.name)} ya puede digitar` : `${titleCaseName(row.name)} ya no puede digitar. ${leadersKeepText(row.leadersDigit)}`.trim(),
            )
          }
        />
        <span className="lg:hidden text-[13px] text-ink-2 w-24 shrink-0">Digitar</span>
        <button
          type="button"
          onClick={onDigit}
          className={`text-[13px] text-left ${state === 'closed' ? 'text-bad' : 'text-ink-2'} hover:text-accent`}
        >
          {digitText(row)} <span aria-hidden="true">✎</span>
        </button>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.showRejected}
          label={`Ve lo que no entró · ${row.name}`}
          disabled={busy}
          onChange={(on) =>
            onChange({ showRejected: on }, on ? `${titleCaseName(row.name)} ya ve lo que no entró` : `${titleCaseName(row.name)} ya no ve lo que no entró`)
          }
        />
        <span className="lg:hidden text-[13px] text-ink-2">Ve lo que no entró</span>
      </div>

      <div className="col-start-2 lg:col-start-auto flex items-center gap-2.5">
        <Switch
          on={row.showLeaders}
          label={`Mis Líderes · ${row.name}`}
          disabled={busy}
          onChange={(on) => onChange({ showLeaders: on }, on ? `${titleCaseName(row.name)} ya ve «Mis Líderes»` : `${titleCaseName(row.name)} ya no ve «Mis Líderes»`)}
        />
        <span className="lg:hidden text-[13px] text-ink-2">Mis Líderes</span>
      </div>

      <div className="col-start-2 lg:col-start-auto">
        <select
          value={verifierValue}
          disabled={busy}
          aria-label={`Verificador de ${row.name}`}
          onChange={(e) => {
            const v = verifiers.find((x) => x.username === e.target.value)
            onChange({ verifier: v ? v.username : null }, v ? `${titleCaseName(v.name)} verifica a ${titleCaseName(row.name)}` : `Lo de ${titleCaseName(row.name)} lo verificas tú`)
          }}
          className={`h-10 w-full rounded-card-sm border px-2 text-[14px] ${noVerifier ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-hairline bg-field text-ink'}`}
        >
          <option value="">{noVerifier ? '⚠ Lo verificas tú' : 'Lo verificas tú'}</option>
          {verifiers.map((v) => (
            <option key={v.username} value={v.username}>
              {titleCaseName(v.name)}
            </option>
          ))}
        </select>
      </div>

      <div className="col-start-2 lg:col-start-auto text-[13px] text-ink-2">
        {row.sent === 0 && !row.today ? (
          <div className="flex items-center gap-2">
            Sin registros
            <ActivityButton name={row.name} onClick={onActivity} />
          </div>
        ) : (
          <>
            <p>
              <b className="text-ink">{n(row.today)} hoy</b>
              {row.helpersToday > 0 && ` (${n(row.helpersToday)} de sus ayudantes)`} · {n(row.toVerify)} por verificar · {n(row.sent)} enviados
            </p>
            <div className="my-1 flex items-center gap-2">
              <ActivityButton name={row.name} onClick={onActivity} />
              {row.alerts?.withAlerts > 0 && <AlertBadge alerts={row.alerts} name={row.name} />}
            </div>
            {row.returned > 0 && (
              <p className="text-amber-800 font-medium">
                ↩ {n(row.returned)} {row.returned === 1 ? 'devuelto' : 'devueltos'} sin corregir
              </p>
            )}
            {row.notIn > 0 && (
              <button type="button" onClick={onDownload} className="text-bad font-medium hover:underline">
                ⬇ No entraron ({n(row.notIn)})
              </button>
            )}
          </>
        )}
      </div>
    </li>
  )
}

// 📅 El calendario de actividad del coordinador (ver CoordinatorActivity)
function ActivityButton({ name, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ver la actividad de ${name}`}
      title="Ver su actividad"
      className="h-7 w-7 rounded-full border border-hairline text-accent hover:bg-field inline-flex items-center justify-center shrink-0"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    </button>
  )
}

// Los de la lista que van en la ventana (pueden ser miles marcados)
function markedRows(rows, cedulas) {
  const wanted = new Set(cedulas)
  return rows.filter((r) => wanted.has(r.cedula))
}

// Su foto, o sus iniciales (si no tiene, o sin señal)
function Avatar({ row }) {
  const [broken, setBroken] = useState(false)
  if (row.photo && !broken)
    return <img src={row.photo} alt="" onError={() => setBroken(true)} className="w-10 h-10 rounded-full object-cover shrink-0 bg-field" />
  return (
    <span
      className="w-10 h-10 rounded-full bg-accent/10 text-accent font-bold text-[13px] flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      {initials(row.name)}
    </span>
  )
}

// Los atajos de Credenciales, más «Sin fecha límite»
const DIGIT_OPTIONS = [...PLAZO_OPTIONS, ['none', 'Sin fecha límite']]

// Digitar: prender (con plazo o sin fecha límite) o apagar, a uno o a varios.
// Si su cuenta (Credenciales) se vence antes, avisa y ofrece alargarla también.
function DigitSheet({ dialog, rows, busy, onClose, onSave }) {
  const current = dialog.current
  const [on, setOn] = useState(true)
  const [option, setOption] = useState('1w')
  const [customDate, setCustomDate] = useState(() => bogotaDateInput())
  const [customTime, setCustomTime] = useState('18:00')
  const [extend, setExtend] = useState(true)
  const now = new Date()
  const many = dialog.cedulas.length > 1
  const who = current ? current.name : people(dialog.cedulas.length)
  const until = option === 'none' ? null : deadlineFor(option, now, { date: customDate, time: customTime })
  const problem = on && option !== 'none' ? deadlineProblem(until, now) : ''
  const shortAccount = on ? rows.filter((r) => accountEndsFirst(r, until)) : []
  const nowText = current && digitState(current, now) === 'open' ? digitText(current, now) : ''
  const leadersKeep = leadersKeepText(rows.reduce((sum, r) => sum + (r.leadersDigit ?? 0), 0))

  function save(e) {
    e.preventDefault()
    if (!on) return onSave(dialog.cedulas, { digitEnabled: false }, `${who}: digitar apagado. ${leadersKeep}`.trim())
    if (problem) return
    const okText = until ? `${who}: digitar ${untilPhrase(until, now)}` : `${who}: digitar sin fecha límite`
    return onSave(
      dialog.cedulas,
      { digitEnabled: true, digitUntil: until ? until.toISOString() : null },
      okText,
      shortAccount.length > 0 && extend ? { extendAccount: true } : {},
    )
  }

  return (
    <Sheet title={`Digitar · ${who}`} subtitle="Los afiliados de sus propios líderes, en su planilla. Pasado el plazo, se cierra solo." onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <fieldset className="space-y-1">
          <legend className="sr-only">¿Puede digitar?</legend>
          <label className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
            <input type="radio" name="digit" checked={on} onChange={() => setOn(true)} className="w-5 h-5 accent-[var(--color-accent)]" />
            {many ? 'Pueden digitar' : 'Puede digitar'}
          </label>
          <label className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
            <input type="radio" name="digit" checked={!on} onChange={() => setOn(false)} className="w-5 h-5 accent-[var(--color-accent)]" />
            Apagado
          </label>
        </fieldset>
        {!on && leadersKeep && (
          <p role="note" className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2.5">
            {leadersKeep}
          </p>
        )}
        {on && (
          <>
            {nowText && <p className="text-[12px] text-ink-2">Ahora: {nowText.charAt(0).toLowerCase() + nowText.slice(1)}</p>}
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Hasta cuándo">
              {DIGIT_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={option === id}
                  onClick={() => setOption(id)}
                  className={`h-11 rounded-card-sm text-[14px] ${id === 'none' ? 'col-span-2' : ''} ${
                    option === id ? 'border-2 border-accent bg-accent/10 text-accent font-semibold' : 'border border-hairline text-ink bg-surface'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {option === 'custom' && (
              <div className="flex gap-2">
                <input
                  type="date"
                  value={customDate}
                  min={bogotaDateInput()}
                  onChange={(e) => setCustomDate(e.target.value)}
                  aria-label="Fecha"
                  className={`${control} flex-1 min-w-0`}
                />
                <input
                  type="time"
                  value={customTime}
                  onChange={(e) => setCustomTime(e.target.value)}
                  aria-label="Hora"
                  className={`${control} flex-1 min-w-0`}
                />
              </div>
            )}
            {problem ? (
              <p className="text-[13px] text-bad bg-red-50 border border-red-200 rounded-card-sm px-3 py-2">{problem}</p>
            ) : (
              <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2.5">
                {many ? 'Pueden' : 'Puede'} digitar <b>{until ? untilPhrase(until, now) : 'sin fecha límite'}</b>
                {until ? '' : '.'} Lo que ya envió sigue su camino.
              </p>
            )}
            {!problem && shortAccount.length > 0 && (
              <div role="note" className="rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-2.5 space-y-2">
                <p className="text-[13px] text-amber-900">
                  <b>
                    ⚠{' '}
                    {many
                      ? `${shortAccount.length === 1 ? '1 tiene' : `${n(shortAccount.length)} tienen`} la cuenta con un plazo más corto.`
                      : `Su cuenta vence antes: ${untilPhrase(new Date(shortAccount[0].accessUntil), now).replace(/^hasta /, '')}`}
                  </b>{' '}
                  Desde ese momento no {many ? 'pueden' : 'puede'} entrar a nada, aunque el plazo de digitar siga abierto.
                </p>
                <label className="flex items-start gap-2.5 text-[13px] text-amber-900">
                  <input
                    type="checkbox"
                    checked={extend}
                    onChange={(e) => setExtend(e.target.checked)}
                    className="w-5 h-5 mt-px shrink-0 accent-[var(--color-accent)]"
                  />
                  <span>
                    {until
                      ? `Alargar también ${many ? 'sus cuentas' : 'su cuenta'} ${untilPhrase(until, now)}`
                      : `Quitar también el plazo de ${many ? 'sus cuentas' : 'su cuenta'}`}
                  </span>
                </label>
              </div>
            )}
          </>
        )}
        <button type="submit" disabled={busy || Boolean(problem)} className={`${primary} w-full`}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      </form>
    </Sheet>
  )
}

// Una lista de opciones grandes (cómodas en el celular)
function ChoiceSheet({ title, subtitle, options, busy, onClose, empty }) {
  const real = options.filter((o) => !o.danger)
  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose}>
      {real.length === 0 && empty && <p className="text-[14px] text-ink-2 mb-3">{empty}</p>}
      <ul className="space-y-2">
        {(real.length === 0 && empty ? options.filter((o) => !o.danger) : options).map((o) => (
          <li key={o.key}>
            <button
              type="button"
              disabled={busy}
              onClick={o.pick}
              className={`w-full text-left rounded-card-sm border px-4 py-3 hover:bg-field disabled:opacity-50 ${o.danger ? 'border-red-200 text-bad' : 'border-hairline text-ink'}`}
            >
              <span className="block text-[15px] font-semibold">{o.label}</span>
              {o.detail && <span className={`block text-[13px] mt-0.5 ${o.danger ? 'text-bad/80' : 'text-ink-2'}`}>{o.detail}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

export default DigitizerCoordinatorsTab
