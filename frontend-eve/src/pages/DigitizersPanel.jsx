import { useCallback, useEffect, useState } from 'react'
import { campaignIsDiscreet, neutralAddress } from '../utils/look.js'
import api from '../api/axios.js'
import { parseHash } from '../utils/hashRoute.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { isOnline } from '../utils/accountStatus.js'
import {
  quotaText,
  scopeList,
  SCOPE_KEYS,
  SCOPE_LABELS,
  credentialsText,
  initials,
  teamStatus,
  whenText,
  alertText,
} from '../utils/digitizers.js'
import Sheet from './Sheet.jsx'
import DigitizerRequestSheet from './DigitizerRequestSheet.jsx'
import DigitizerSheetsPanel from './DigitizerSheetsPanel.jsx'
import DigitizerAssignmentsTab from './DigitizerAssignmentsTab.jsx'
import DigitizerCoordinatorsTab from './DigitizerCoordinatorsTab.jsx'
import LeaderDigitTab from './LeaderDigitTab.jsx'
import CoordinatorVerify from './CoordinatorVerify.jsx'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { verifyingText } from '../utils/coordinatorDigit.js'
import OfflineExcelPanel from './OfflineExcelPanel.jsx'
import DigitizerActivity from './DigitizerActivity.jsx'
import RequiredFieldsCard from './RequiredFieldsCard.jsx'
import OwnFieldsSheet from './OwnFieldsSheet.jsx'
import { hasOwn, ownSavedNotice, ownShort } from '../utils/requiredFields.js'
import { holdingSummary } from '../utils/digitizerAssignments.js'
import { control, Segmented } from './assignmentsUi.jsx'
import { ExistedBeforeSheet, RemovedAccountsList } from './RemovedAccounts.jsx'
import { findExisted } from '../api/removedAccounts.js'
import useRemovedTotal from '../hooks/useRemovedTotal.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Cargas › Digitadores (Admin de la campaña, Edil o Concejal): su equipo de
// digitación. Pide cupo al Super Admin, crea a cada digitador (qué puede
// digitar y hasta cuándo) y ve cuánto lleva cada uno (Equipo); le asigna
// coordinadores completos o líderes sueltos (Asignaciones, como Pedagogía) y
// revisa las planillas (Planillas, si el Super Admin lo habilitó). En
// «Coordinadores» decide qué ve cada coordinador con su cuenta (digitar sus
// afiliados, lo que no entró, Mis Líderes) y quién le verifica. En
// «Verificar» el admin verifica él mismo lo de cualquier coordinador (la
// misma pantalla del verificador, ver CoordinatorVerify).
// En Equipo se marcan digitadores para ponerles «Campos obligatorios…» a su medida (punto 92).
// Ver backend-eve/src/digitizers.

const card = 'bg-surface rounded-card shadow-card-sm p-4'
const primary = 'h-10 px-4 rounded-card-sm bg-accent text-white text-[14px] font-semibold disabled:opacity-50'
const secondary = 'h-10 px-4 rounded-card-sm bg-surface text-accent border border-accent/30 text-[14px] font-semibold disabled:opacity-50'
const small = 'h-9 px-3 rounded-full text-[13px] font-medium border border-hairline text-ink hover:bg-field disabled:opacity-50'

// "2026-11-30" → fin de ese día en Colombia
const endOfDay = (date) => (date ? `${date}T23:59:00-05:00` : null)
const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) : '')
const dayLabel = (iso) =>
  iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }) : ''

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

// onVerifyCount: lo que solo el admin puede verificar (el número del menú)
// Se puede abrir directo en una pestaña: #/digitadores?pestana=lideres
const TAB_LINKS = { coordinadores: 'coordinators', lideres: 'leaders', verificar: 'verify' }

function DigitizersPanel({ onVerifyCount }) {
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [sheet, setSheet] = useState(null) // { kind: 'request'|'create'|'edit'|'credentials'|'remove'|'activity', digitizer?, credentials? }
  const [notice, setNotice] = useState('')
  // (verificar otra campaña ya no es una pestaña: es su propia opción del menú, ver VerifyTeamTab)
  const [tab, setTab] = useState(() => TAB_LINKS[parseHash(window.location.hash).query.pestana] ?? 'team') // 'team' | 'assign' | 'coordinators' | 'leaders' | 'verify' | 'offline' (sin internet) | 'sheets' (modo planilla)
  const [toVerify, setToVerify] = useState(0) // lo que espera verificación, de todos los coordinadores
  const [assignFor, setAssignFor] = useState('') // «Ver y asignar» desde la tarjeta: ese digitador ya elegido
  const [confirm, confirmDialog] = useConfirm()
  // Los coordinadores entran con su cuenta: solo donde hay Credenciales (no en Edil)
  const withCoordinators = useCampaignHas('credentials')
  // «Eliminados»: digitadores y ayudantes que se quitaron, para recuperarlos (punto 49).
  // Los ayudantes se quitan en la pestaña Coordinadores: al volver, se cuenta otra vez.
  const [removedKey, setRemovedKey] = useState(0)
  const [showRemoved, setShowRemoved] = useState(false)
  const removedTotal = useRemovedTotal('digitizers', `${removedKey}|${tab}`)
  // Los marcados en Equipo (para «Campos obligatorios…») y lo que se le pide a la columna de digitadores
  const [selected, setSelected] = useState(() => new Set())
  const [required, setRequired] = useState(null)
  const [ownChanged, setOwnChanged] = useState(0)
  useEffect(() => {
    api
      .get('/digitizers/required-fields')
      .then((res) => setRequired(res.data))
      .catch(() => {})
  }, [ownChanged])

  const load = useCallback(async () => {
    try {
      const res = await api.get('/digitizers')
      setOverview(res.data)
      setError('')
    } catch {
      setError('No se pudo cargar tu equipo. Revisa tu conexión e inténtalo de nuevo.')
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  const loadVerifyCount = useCallback(() => {
    if (!withCoordinators) return
    api
      .get('/coordinator-verify/count')
      .then((res) => {
        setToVerify(res.data.total)
        onVerifyCount?.(res.data.alone)
      })
      .catch(() => {})
  }, [withCoordinators, onVerifyCount])
  useEffect(() => {
    loadVerifyCount()
  }, [loadVerifyCount])

  const close = () => setSheet(null)
  const done = (text) => {
    setSheet(null)
    setNotice(text)
    load()
    setRemovedKey((n) => n + 1)
  }

  async function act(fn, okText) {
    try {
      const result = await fn()
      if (okText) setNotice(okText)
      await load()
      return result
    } catch (err) {
      setNotice(err.response?.data?.message ?? 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      return null
    }
  }

  async function resetPassword(d) {
    const ok = await confirm({
      title: `¿Contraseña nueva para ${titleCaseName(d.name)}?`,
      message: 'La de ahora deja de servir y, si estaba adentro, sale.',
      confirmLabel: 'Generar',
    })
    if (!ok) return
    const res = await act(() => api.post(`/digitizers/${d.personCedula}/reset-password`))
    if (res) setSheet({ kind: 'credentials', credentials: { ...res.data, name: d.name }, title: 'Contraseña nueva' })
  }

  async function toggleSuspend(d) {
    if (d.suspended) {
      await act(() => api.post(`/digitizers/${d.personCedula}/reactivate`), `${titleCaseName(d.name)} puede entrar otra vez`)
      return
    }
    const ok = await confirm({
      title: `¿Suspender a ${titleCaseName(d.name)}?`,
      message: 'No podrá entrar hasta que lo reactives. Lo que digitó se queda.',
      confirmLabel: 'Suspender',
      danger: true,
    })
    if (ok) await act(() => api.post(`/digitizers/${d.personCedula}/suspend`), `${titleCaseName(d.name)} quedó suspendido`)
  }

  if (error) return <p className="text-sm text-bad bg-red-50 rounded-card-sm px-4 py-3">{error}</p>
  if (!overview) return <p className="text-sm text-ink-2">Cargando…</p>

  const status = teamStatus(overview)
  const left = Math.max(0, overview.quota - overview.used)
  const canRequest = overview.requestsEnabled !== false
  // Modo planilla: habilitado por el Super Admin, o con planillas pendientes de antes
  const sheets = overview.sheets
  // (también las de los coordinadores que digitan: siempre van a planillas)
  const showSheets = !!sheets && (sheets.enabled || sheets.open > 0 || sheets.fromCoordinators > 0)
  const showAssign = overview.digitizers.some((d) => holdingSummary(d) !== null)
  const offlineDigitizers = overview.digitizers.filter((d) => d.scope.affiliates)
  const tabs = [
    ['team', 'Equipo'],
    ...(showAssign ? [['assign', 'Asignaciones']] : []),
    ...(withCoordinators ? [['coordinators', 'Coordinadores']] : []),
    // Los líderes que digitan su propia gente (punto 91)
    ...(withCoordinators ? [['leaders', 'Líderes que digitan']] : []),
    ...(withCoordinators ? [['verify', toVerify ? `Verificar (${toVerify.toLocaleString('es-CO')})` : 'Verificar']] : []),
    ...(offlineDigitizers.length ? [['offline', 'Sin internet']] : []),
    ...(showSheets ? [['sheets', sheets.open ? `Planillas (${sheets.open})` : 'Planillas']] : []),
  ]
  const shown = tabs.some(([id]) => id === tab) ? tab : 'team'
  const team = overview.digitizers
  const marked = team.filter((d) => selected.has(d.personCedula))
  const allMarked = team.length > 0 && marked.length === team.length
  function toggleMark(cedula) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })
  }
  function openAssign(d) {
    setAssignFor(d?.personCedula ?? '')
    setTab('assign')
    window.scrollTo?.({ top: 0 })
  }
  return (
    <div className="space-y-4 max-w-5xl">
      {tabs.length > 1 && (
        <Segmented
          label="Digitadores"
          value={shown}
          onChange={(next) => {
            if (next === 'assign') setAssignFor('')
            setTab(next)
          }}
          options={tabs}
        />
      )}
      {shown === 'sheets' ? (
        <DigitizerSheetsPanel settings={sheets} onChanged={load} />
      ) : shown === 'coordinators' ? (
        <DigitizerCoordinatorsTab onVerify={() => setTab('verify')} />
      ) : shown === 'leaders' ? (
        <LeaderDigitTab />
      ) : shown === 'verify' ? (
        <CoordinatorVerify onChanged={loadVerifyCount} />
      ) : shown === 'assign' ? (
        <DigitizerAssignmentsTab key={assignFor} digitizers={overview.digitizers} initialDigitizer={assignFor} onChanged={load} />
      ) : shown === 'offline' ? (
        <OfflineTab digitizers={offlineDigitizers} />
      ) : (
        <>
          <section className={card} aria-labelledby="equipo-titulo">
            <h3 id="equipo-titulo" className="text-[17px] font-semibold text-ink">
              Tu equipo de digitación
            </h3>
            {overview.quota > 0 ? (
              <>
                <p className="text-[13px] text-ink-2 mt-0.5">{quotaText(overview.quota, overview.used)}</p>
                <div className="flex gap-1.5 mt-3" aria-hidden="true">
                  {Array.from({ length: Math.min(overview.quota, 30) }, (_, i) => (
                    <span key={i} className={`h-2 flex-1 rounded-full ${i < overview.used ? 'bg-accent' : 'bg-field'}`} />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-ink-2 mt-0.5">
                {canRequest
                  ? 'Usuarios para que tu equipo digite contigo, cada uno desde su celular o computador: entra con su usuario, ve solo los líderes que le asignes y digita sus afiliados. Primero se solicitan al Super Admin.'
                  : 'Por ahora esta opción no está habilitada para tu campaña.'}
              </p>
            )}
            {status?.kind === 'pending' && (
              <p className="mt-3 text-[13px] rounded-card-sm bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                ⏳ Solicitaste {status.count === 1 ? '1 usuario más' : `${status.count} usuarios más`}: esperando respuesta del Super Admin.
              </p>
            )}
            {(status?.kind === 'rejected' || status?.rejectedNote) && (
              <p className="mt-3 text-[13px] rounded-card-sm bg-red-50 border border-red-200 text-red-900 px-3 py-2">
                Tu última solicitud no se aprobó{(status.note ?? status.rejectedNote) ? `: «${status.note ?? status.rejectedNote}»` : '.'}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-4">
              {overview.quota > 0 && (
                <button type="button" className={primary} disabled={left === 0} onClick={() => setSheet({ kind: 'create' })}>
                  + Crear digitador
                </button>
              )}
              {canRequest && status?.kind !== 'pending' && (
                <button type="button" className={overview.quota > 0 ? secondary : primary} onClick={() => setSheet({ kind: 'request' })}>
                  {overview.quota > 0 ? 'Solicitar más' : 'Solicitar usuarios'}
                </button>
              )}
            </div>
            {overview.quota > 0 && left === 0 && (
              <p className="text-[12px] text-ink-2 mt-2">
                Ya usaste tu cupo: para crear otro, {canRequest ? 'solicita más o quita a alguien' : 'quita a alguien'}.
              </p>
            )}
          </section>

          {/* Plegada en una línea; para cambiarla pide el código de seguridad (punto 86) */}
          <RequiredFieldsCard withCoordinators={withCoordinators} changed={ownChanged} onChanged={load} />

          {notice && (
            <p role="status" className="text-[14px] rounded-card-sm bg-field text-ink px-4 py-2.5 flex items-center gap-3">
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="text-ink-2 text-lg leading-none">
                ×
              </button>
            </p>
          )}

          {team.length > 1 && (
            <label className="flex items-center gap-2.5 min-h-10 text-[14px] text-ink">
              <input
                type="checkbox"
                checked={allMarked}
                onChange={() => setSelected(allMarked ? new Set() : new Set(team.map((d) => d.personCedula)))}
                className="w-5 h-5 accent-[var(--color-accent)]"
              />
              Marcar a los {team.length.toLocaleString('es-CO')}
            </label>
          )}
          {team.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 md:items-start">
              {team.map((d) => (
                <DigitizerCard
                  key={d.personCedula}
                  digitizer={d}
                  marked={selected.has(d.personCedula)}
                  onMark={() => toggleMark(d.personCedula)}
                  onFields={() => setSheet({ kind: 'fields', cedulas: [d.personCedula] })}
                  onAssign={() => openAssign(d)}
                  onEdit={() => setSheet({ kind: 'edit', digitizer: d })}
                  onResetPassword={() => resetPassword(d)}
                  onToggleSuspend={() => toggleSuspend(d)}
                  onRemove={() => setSheet({ kind: 'remove', digitizer: d })}
                  onActivity={() => setSheet({ kind: 'activity', digitizer: d })}
                />
              ))}
            </div>
          )}

          {(removedTotal > 0 || showRemoved) && (
            <section className={card} aria-labelledby="eliminados-titulo">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 id="eliminados-titulo" className="text-[17px] font-semibold text-ink">
                    Eliminados ({removedTotal.toLocaleString('es-CO')})
                  </h3>
                  <p className="text-[13px] text-ink-2 mt-0.5">Digitadores y ayudantes que quitaste.</p>
                </div>
                <button type="button" className={small} aria-expanded={showRemoved} onClick={() => setShowRemoved((v) => !v)}>
                  {showRemoved ? 'Ocultar' : 'Ver'}
                </button>
              </div>
              {showRemoved && (
                <div className="mt-3">
                  <RemovedAccountsList
                    base="digitizers"
                    onRecovered={() => {
                      load()
                      setRemovedKey((n) => n + 1)
                    }}
                  />
                </div>
              )}
            </section>
          )}

          {marked.length > 0 && (
            <div
              role="region"
              aria-label="Con los marcados"
              className="sticky bottom-0 z-30 flex flex-wrap items-center gap-2 rounded-card bg-surface/95 backdrop-blur border border-hairline shadow-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <p className="text-[14px] text-ink mr-auto">
                <b>{marked.length === 1 ? '1 marcado' : `${marked.length.toLocaleString('es-CO')} marcados`}</b>{' '}
                <button type="button" onClick={() => setSelected(new Set())} className="ml-2 text-accent font-medium">
                  Desmarcar
                </button>
              </p>
              <button
                type="button"
                className={`${small} bg-accent text-white border-accent hover:bg-accent`}
                onClick={() => setSheet({ kind: 'fields', cedulas: marked.map((d) => d.personCedula) })}
              >
                Campos obligatorios…
              </button>
            </div>
          )}
        </>
      )}

      {sheet?.kind === 'request' && (
        <DigitizerRequestSheet hasTeam={overview.quota > 0} onClose={close} onSent={() => done('Solicitud enviada al Super Admin.')} />
      )}
      {sheet?.kind === 'create' && (
        <DigitizerFormSheet
          canVerify={withCoordinators}
          onClose={close}
          onCreated={(credentials) => {
            load()
            setSheet({ kind: 'credentials', credentials, title: 'Digitador creado' })
          }}
          onRecovered={() => {
            load()
            setRemovedKey((n) => n + 1)
          }}
        />
      )}
      {sheet?.kind === 'edit' && (
        <DigitizerFormSheet digitizer={sheet.digitizer} canVerify={withCoordinators} onClose={close} onSaved={() => done('Cambios guardados')} />
      )}
      {sheet?.kind === 'credentials' && <CredentialsSheet title={sheet.title} credentials={sheet.credentials} onClose={close} />}
      {sheet?.kind === 'remove' && <RemoveSheet digitizer={sheet.digitizer} onClose={close} onRemoved={done} />}
      {sheet?.kind === 'activity' && <DigitizerActivity cedula={sheet.digitizer.personCedula} name={sheet.digitizer.name} onClose={close} />}
      {sheet?.kind === 'fields' && (
        <OwnFieldsSheet
          group="digitizer"
          cedulas={sheet.cedulas}
          names={team.filter((d) => sheet.cedulas.includes(d.personCedula)).map((d) => d.name)}
          groupList={required?.digitizer ?? []}
          current={sheet.cedulas.length === 1 ? (team.find((d) => d.personCedula === sheet.cedulas[0])?.own ?? null) : null}
          onClose={close}
          onSaved={(res) => {
            if (sheet.cedulas.length > 1) setSelected(new Set())
            setOwnChanged((k) => k + 1)
            done(ownSavedNotice('digitizer', res))
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}

// Digitar sin internet, a nombre de un digitador: bajarle la plantilla o subir
// su Excel (queda «Digitado por» él). Ver OfflineExcelPanel.
function OfflineTab({ digitizers }) {
  const [cedula, setCedula] = useState(digitizers[0]?.personCedula ?? '')
  const current = digitizers.find((d) => d.personCedula === cedula) ?? digitizers[0]
  return (
    <div className="space-y-3">
      <section className={card} aria-labelledby="sin-internet-titulo">
        <h3 id="sin-internet-titulo" className="text-[17px] font-semibold text-ink">
          Digitar sin internet
        </h3>
        <p className="text-[13px] text-ink-2 mt-0.5">
          Si se va el internet, los digitadores digitan en una plantilla de Excel y la suben cuando vuelve (en su pantalla, pestaña «Sin
          internet»). Si un digitador no puede, bájale la plantilla o sube su Excel aquí, a su nombre.
        </p>
        <label htmlFor="sin-internet-digitador" className="block text-[13px] text-ink-2 mt-3">
          Digitador
        </label>
        <select
          id="sin-internet-digitador"
          value={current?.personCedula ?? ''}
          onChange={(e) => setCedula(e.target.value)}
          className={`${control} w-full mt-1 sm:w-80`}
        >
          {digitizers.map((d) => (
            <option key={d.personCedula} value={d.personCedula}>
              {titleCaseName(d.name)}
              {d.suspended ? ' (suspendido)' : ''}
            </option>
          ))}
        </select>
      </section>
      {current && <OfflineExcelPanel key={current.personCedula} digitizer={current} name={current.name} />}
    </div>
  )
}

function DigitizerCard({ digitizer: d, marked = false, onMark, onFields, onAssign, onEdit, onResetPassword, onToggleSuspend, onRemove, onActivity }) {
  const online = isOnline(d)
  const summary = holdingSummary(d)
  const digits = scopeList(d.scope).length > 0
  const verifying = d.verifying ?? { coordinators: [], toVerify: 0, today: 0 }
  const state = d.suspended
    ? 'Suspendido'
    : online
      ? '● En línea'
      : d.lastSeenAt
        ? `Entró ${whenText(d.lastSeenAt)}`
        : 'Todavía no ha entrado'
  return (
    <article className={`${card} ${d.suspended ? 'opacity-75' : ''} ${marked ? 'ring-2 ring-accent/40' : ''}`} aria-label={d.name}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={marked}
          onChange={onMark}
          aria-label={`Marcar a ${d.name}`}
          className="w-5 h-5 mt-3 shrink-0 accent-[var(--color-accent)]"
        />
        <span className="w-11 h-11 rounded-full bg-green-100 text-green-800 font-bold text-[14px] flex items-center justify-center shrink-0">
          {initials(d.name)}
        </span>
        <div className="flex-1 min-w-0">
          <button type="button" onClick={onActivity} className="text-left text-[15px] font-semibold text-ink break-words hover:text-accent hover:underline">
            {titleCaseName(d.name)}
          </button>
          <p className="text-[12px] text-ink-2">
            <span className="font-mono">{d.username}</span> ·{' '}
            <span className={online && !d.suspended ? 'text-green-700' : d.suspended ? 'text-bad' : ''}>{state}</span>
            {d.accessUntil ? ` · entra hasta el ${dayLabel(d.accessUntil)}` : ''}
          </p>
        </div>
        {/* 📅 Su calendario de actividad (ver DigitizerActivity) */}
        <button
          type="button"
          onClick={onActivity}
          aria-label={`Ver la actividad de ${d.name}`}
          title="Ver su actividad"
          className="w-9 h-9 rounded-full border border-hairline text-accent hover:bg-field inline-flex items-center justify-center shrink-0"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3">
        {digits ? (
          <>
            <div className="rounded-card-sm bg-field px-3 py-2">
              <p className="text-[19px] font-semibold text-ink leading-tight">{d.today.toLocaleString('es-CO')}</p>
              <p className="text-[12px] text-ink-2">digitados hoy</p>
            </div>
            <div className="rounded-card-sm bg-field px-3 py-2">
              <p className="text-[19px] font-semibold text-ink leading-tight">{d.total.toLocaleString('es-CO')}</p>
              <p className="text-[12px] text-ink-2">en total</p>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-card-sm bg-field px-3 py-2">
              <p className="text-[19px] font-semibold text-ink leading-tight">{verifying.today.toLocaleString('es-CO')}</p>
              <p className="text-[12px] text-ink-2">verificados hoy</p>
            </div>
            <div className="rounded-card-sm bg-field px-3 py-2">
              <p className="text-[19px] font-semibold text-ink leading-tight">{verifying.toVerify.toLocaleString('es-CO')}</p>
              <p className="text-[12px] text-ink-2">por verificar</p>
            </div>
          </>
        )}
      </div>

      {digits && (
        <p className="text-[12px] text-ink-2 mt-3">
          Digita: <span className="text-ink">{scopeList(d.scope).join(', ')}</span>
        </p>
      )}
      {d.scope.affiliates && (
        <p className="text-[12px] text-ink-2 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          Campos obligatorios:{' '}
          {hasOwn(d.own) ? (
            <>
              <span className="rounded-full bg-accent/10 text-accent px-2 py-0.5 font-semibold">A su medida</span>
              <span className="text-ink">{ownShort(d.own)}</span>
            </>
          ) : (
            <span className="text-ink">como todos</span>
          )}
          <button type="button" onClick={onFields} aria-label={`Cambiar los campos obligatorios de ${d.name}`} className="font-semibold text-accent">
            Cambiar
          </button>
        </p>
      )}
      {d.scope.verify && (
        <p className="text-[12px] text-ink-2 mt-1">
          Verifica: <span className="text-ink">{verifyingText(verifying)}</span>
          {digits && verifying.coordinators.length > 0 && ` · ${verifying.toVerify.toLocaleString('es-CO')} por verificar, ${verifying.today.toLocaleString('es-CO')} hoy`}
        </p>
      )}

      {/* El freno lo paró: consultó cédulas más rápido de lo humano (ver alertText) */}
      {d.alerts?.count > 0 && (
        <div role="note" className="mt-3 rounded-card-sm border border-bad/40 bg-bad/10 px-3.5 py-2.5">
          <p className="text-[13px] font-semibold text-ink">⚠ Consultó cédulas más rápido de lo normal</p>
          <p className="text-[13px] text-ink-2 mt-0.5">{alertText(d.alerts)}</p>
          <p className="text-[13px] text-ink-2">Si no es lo esperado, habla con esa persona o suspéndela.</p>
        </div>
      )}

      {summary === null ? (
        d.scope.coordinators && <p className="text-[13px] text-ink-2 mt-2">Digita coordinadores en cualquier grupo: no necesita asignaciones.</p>
      ) : summary.empty ? (
        <div className="mt-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3.5 py-3">
          <p className="text-[11px] font-semibold tracking-wide uppercase text-amber-800">Le toca</p>
          <p className="text-[14px] text-amber-900 mt-1">Todavía no tiene líderes: si entra, no ve nada para digitar.</p>
          <button
            type="button"
            onClick={onAssign}
            className="mt-2.5 w-full h-11 rounded-card-sm bg-accent text-white text-[14px] font-semibold hover:bg-accent-hover"
          >
            Asignar líderes ›
          </button>
        </div>
      ) : (
        <div className="mt-3 rounded-card-sm border border-hairline px-3.5 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] font-semibold tracking-wide uppercase text-ink-2">Le toca</p>
            {summary.started && <p className="text-[12px] text-ink-2">{summary.started}</p>}
          </div>
          <p className="text-[17px] font-semibold text-ink mt-1">{summary.title}</p>
          {summary.detail && <p className="text-[13px] text-ink-2 break-words">{summary.detail}</p>}
          {summary.started && (
            <div aria-hidden="true" className="h-1.5 rounded-full bg-hairline overflow-hidden mt-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${summary.percent}%` }} />
            </div>
          )}
          <button
            type="button"
            onClick={onAssign}
            className="mt-3 w-full h-11 rounded-card-sm bg-purple-50 text-purple-700 text-[14px] font-semibold hover:bg-purple-100"
          >
            Ver y asignar ›
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-hairline">
        <button type="button" className={small} onClick={onEdit}>
          Editar
        </button>
        <button type="button" className={small} onClick={onResetPassword}>
          Contraseña nueva
        </button>
        <button type="button" className={small} onClick={onToggleSuspend}>
          {d.suspended ? 'Reactivar' : 'Suspender'}
        </button>
        <button type="button" className={`${small} text-bad`} onClick={onRemove}>
          Quitar
        </button>
      </div>
    </article>
  )
}

// Crear (sin digitizer) o editar a un digitador
function DigitizerFormSheet({ digitizer, canVerify, onClose, onCreated, onSaved, onRecovered }) {
  const editing = Boolean(digitizer)
  const [firstName, setFirstName] = useState(digitizer?.firstName ?? '')
  const [lastName, setLastName] = useState(digitizer?.lastName ?? '')
  const [scope, setScope] = useState(digitizer?.scope ?? { affiliates: true, leaders: false, coordinators: false, verify: false })
  const [until, setUntil] = useState(dayOf(digitizer?.accessUntil))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // «Ya existió»: un digitador eliminado con el mismo nombre (punto 49). Si se recupera, esta
  // ventana se cierra cuando se cierra la de su usuario y contraseña (no antes: se perderían)
  const [existed, setExisted] = useState(null)
  const [recovered, setRecovered] = useState(false)
  const today = new Date().toLocaleDateString('en-CA')

  async function submit(e, { checked = false } = {}) {
    e?.preventDefault()
    setSaving(true)
    setError('')
    const body = { firstName: firstName.trim(), lastName: lastName.trim(), scope, accessUntil: endOfDay(until) }
    if (!editing && !checked) {
      const [match] = await findExisted('digitizers', { role: 'digitador', firstName: body.firstName, lastName: body.lastName })
      if (match) {
        setSaving(false)
        setExisted(match)
        return
      }
    }
    try {
      if (editing) {
        await api.patch(`/digitizers/${digitizer.personCedula}`, body)
        onSaved()
      } else {
        const res = await api.post('/digitizers', body)
        onCreated({ ...res.data, name: `${res.data.firstName} ${res.data.lastName}` })
      }
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }

  const anyScope = SCOPE_KEYS.some((k) => scope[k]) || (canVerify && scope.verify)
  return (
    <Sheet title={editing ? `Editar a ${titleCaseName(digitizer.name)}` : 'Crear digitador'} onClose={onClose}>
      {existed && (
        <ExistedBeforeSheet
          base="digitizers"
          match={existed}
          onClose={() => {
            setExisted(null)
            if (recovered) onClose()
          }}
          onCreateNew={() => {
            setExisted(null)
            submit(null, { checked: true })
          }}
          onRecovered={() => {
            setRecovered(true)
            onRecovered?.()
          }}
        />
      )}
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-[13px] text-ink-2">
            Nombres
            <input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className={`${control} w-full mt-1.5`}
              autoFocus={!editing}
            />
          </label>
          <label className="block text-[13px] text-ink-2">
            Apellidos
            <input value={lastName} onChange={(e) => setLastName(e.target.value)} className={`${control} w-full mt-1.5`} />
          </label>
        </div>
        <fieldset>
          <legend className="text-[13px] text-ink-2 mb-1">Puede digitar</legend>
          {SCOPE_KEYS.map((k) => (
            <label key={k} className="flex items-center gap-3 py-1.5 text-[15px] text-ink">
              <input
                type="checkbox"
                checked={!!scope[k]}
                onChange={(e) => setScope((s) => ({ ...s, [k]: e.target.checked }))}
                className="w-5 h-5 accent-[var(--color-accent)]"
              />
              {SCOPE_LABELS[k]}
              {k === 'affiliates' && <span className="text-[12px] text-ink-2">(lo de casi siempre)</span>}
            </label>
          ))}
        </fieldset>
        {canVerify && (
          <fieldset>
            <legend className="text-[13px] text-ink-2 mb-1">También</legend>
            <label className="flex items-start gap-3 py-1.5 text-[15px] text-ink">
              <input
                type="checkbox"
                checked={!!scope.verify}
                onChange={(e) => setScope((s) => ({ ...s, verify: e.target.checked }))}
                className="w-5 h-5 mt-0.5 accent-[var(--color-accent)]"
              />
              <span>
                Verificar lo que llenan los coordinadores
                <span className="block text-[12px] text-ink-2">
                  Revisa uno por uno lo que digitan, completa los nombres y decide si entra. Sus coordinadores se los asignas en la pestaña
                  «Coordinadores».
                </span>
              </span>
            </label>
          </fieldset>
        )}
        <label className="block text-[13px] text-ink-2">
          Entra hasta (opcional)
          <div className="flex gap-2 mt-1.5">
            <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className={`${control} flex-1`} />
            {until && (
              <button type="button" onClick={() => setUntil('')} className={small}>
                Sin fecha
              </button>
            )}
          </div>
          <span className="block text-[12px] mt-1">Ese día, al terminar, deja de poder entrar solo.</span>
        </label>
        {error && (
          <p className="text-[13px] text-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving || !firstName.trim() || !lastName.trim() || !anyScope} className={`${primary} w-full h-11`}>
          {saving ? 'Guardando…' : editing ? 'Guardar' : 'Crear digitador'}
        </button>
      </form>
    </Sheet>
  )
}

// Usuario y contraseña, para entregárselos (la contraseña solo se ve esta vez)
function CredentialsSheet({ title, credentials, onClose }) {
  const [copied, setCopied] = useState(false)
  return (
    <Sheet title={title} subtitle={credentials.name} onClose={onClose}>
      <dl className="rounded-card-sm bg-field p-4 text-[15px] space-y-1.5">
        <div className="flex gap-2">
          <dt className="text-ink-2 w-24">Usuario</dt>
          <dd className="font-mono font-semibold text-ink break-all">{credentials.username}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-2 w-24">Contraseña</dt>
          <dd className="font-mono font-semibold text-ink break-all">{credentials.password}</dd>
        </div>
      </dl>
      <p className="text-[13px] text-ink-2 mt-2">Cópialos ahora: la contraseña no se vuelve a mostrar.</p>
      <div className="flex gap-2 mt-4">
        <button
          type="button"
          className={`${primary} flex-1 h-11`}
          onClick={async () => setCopied(await copyText(credentialsText(credentials, { discreet: campaignIsDiscreet(), address: neutralAddress() })))}
        >
          {copied ? '✓ Copiado' : 'Copiar usuario y contraseña'}
        </button>
        <button type="button" className={`${secondary} h-11`} onClick={onClose}>
          Listo
        </button>
      </div>
    </Sheet>
  )
}

// Quitar a un digitador: pide el código de seguridad de la campaña (el mismo
// de los borrados; lo revisa el servidor) y avisa si deja planillas sin revisar.
function RemoveSheet({ digitizer: d, onClose, onRemoved }) {
  const [code, setCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = d.pending ?? { sheets: 0, affiliates: 0 }

  async function submit(e) {
    e.preventDefault()
    if (!code.trim() || saving) return
    setSaving(true)
    setError('')
    try {
      await api.delete(`/digitizers/${d.personCedula}`, { data: { specialCode: code.trim() } })
      onRemoved(`Quitaste a ${titleCaseName(d.name)}`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo. Revisa tu conexión e inténtalo de nuevo.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={`¿Quitar a ${titleCaseName(d.name)}?`}
      subtitle="Ya no podrá entrar y se libera su cupo. Lo que digitó se queda, con su nombre. Queda en «Eliminados»: si vuelve, lo recuperas con su mismo usuario y sus asignaciones."
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-2">
        {pending.sheets > 0 && (
          <p className="mb-3 rounded-card-sm border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-900">
            Tiene{' '}
            <b>{pending.sheets === 1 ? '1 planilla sin revisar' : `${pending.sheets.toLocaleString('es-CO')} planillas sin revisar`}</b> (
            {pending.affiliates === 1 ? '1 afiliado' : `${pending.affiliates.toLocaleString('es-CO')} afiliados`}): se{' '}
            {pending.sheets === 1 ? 'queda' : 'quedan'} en «Por revisar» para que{' '}
            {pending.sheets === 1 ? 'la integres o la cierres' : 'las integres o las cierres'}.
          </p>
        )}
        <label className="block text-[13px] text-ink-2">
          Código de seguridad de la campaña
          <input
            type="password"
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setError('')
            }}
            autoComplete="off"
            autoFocus
            aria-invalid={!!error}
            className={`${control} mt-1 w-full tracking-widest`}
          />
        </label>
        {error && (
          <p role="alert" className="mt-2 text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full border border-hairline text-[15px] font-medium text-ink"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!code.trim() || saving}
            className="flex-1 h-11 rounded-full bg-red-600 hover:bg-red-700 text-white text-[15px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Quitando…' : 'Quitar'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

export default DigitizersPanel
