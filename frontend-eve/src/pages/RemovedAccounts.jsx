import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import useIsPhone from '../hooks/useIsPhone.js'
import { PLAZO_OPTIONS, bogotaDateInput, deadlineFor, deadlineProblem, untilPhrase } from '../utils/accessDeadline.js'
import { credentialsText } from '../utils/digitizers.js'
import { campaignIsDiscreet, neutralAddress } from '../utils/look.js'
import { removedDate, removedSummary } from '../utils/removedAccounts.js'
import Sheet from './Sheet.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// «Eliminados» (punto 49, ver docs/adr/0013): las cuentas de staff que se eliminaron, con
// «Recuperar» (mismo usuario, su historial y lo que tenía asignado, y una contraseña nueva).
// Lo usan Credenciales (base 'users': revisor, pedagogos, supervisor, visor, llamador) y
// Cargas › Digitadores (base 'digitizers': digitadores y ayudantes).

const PAGE = 50
const primary = 'h-11 px-4 rounded-card-sm bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-50'
const secondary = 'h-11 px-4 rounded-card-sm bg-surface text-accent border border-accent/40 text-[15px] font-semibold disabled:opacity-50'
const quiet = 'h-11 px-4 rounded-card-sm border border-hairline text-ink text-[15px] disabled:opacity-50'
const control = 'h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink'

// La lista: tabla en el computador, tarjetas en el celular. search y role vienen de los filtros de la pantalla.
export function RemovedAccountsList({ base, search = '', role = '', onRecovered }) {
  const isPhone = useIsPhone()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [recovering, setRecovering] = useState(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      api
        .get(`/${base}/removed`, { params: { limit: PAGE, offset: 0, search: search.trim() || undefined, role: role || undefined } })
        .then((res) => {
          if (!alive) return
          setRows(res.data.rows)
          setTotal(res.data.total)
          setError('')
        })
        .catch(() => alive && setError('No se pudo cargar la lista. Revisa tu conexión e inténtalo de nuevo.'))
        .finally(() => alive && setLoading(false))
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [base, search, role, reload])

  async function loadMore() {
    setMore(true)
    try {
      const res = await api.get(`/${base}/removed`, {
        params: { limit: PAGE, offset: rows.length, search: search.trim() || undefined, role: role || undefined },
      })
      setRows((prev) => [...prev, ...res.data.rows])
      setTotal(res.data.total)
    } catch {
      setError('No se pudo cargar el resto. Inténtalo de nuevo.')
    } finally {
      setMore(false)
    }
  }

  const intro = (
    <p className="rounded-card-sm border border-blue-200 bg-blue-50 px-3 py-2.5 text-[14px] leading-snug text-blue-950">
      Estas cuentas <b>no pueden entrar</b>. Si alguien vuelve, <b>recupérala</b>: tiene su mismo usuario, su historial y lo que tenía
      asignado.
      {base === 'users' && ' Solo salen las de staff (los líderes y coordinadores vuelven con «Generar credenciales»).'}
    </p>
  )

  if (loading) return <p className="text-sm text-ink-2 py-4">Cargando…</p>
  return (
    <div className="space-y-3">
      {intro}
      {error && (
        <p role="alert" className="text-[14px] text-bad">
          {error}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-[14px] text-ink-2 py-3">
          {search.trim() || role ? 'Ninguna cuenta eliminada coincide con la búsqueda.' : 'No hay cuentas eliminadas.'}
        </p>
      ) : isPhone ? (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.id} className="rounded-card-sm border border-hairline bg-surface p-3.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <b className="text-[16px] text-ink">{titleCaseName(r.name)}</b>
                <span className="text-[13px] text-ink-2 shrink-0">{removedDate(r.removedAt)}</span>
              </div>
              <p className="text-[14px] text-ink-2">
                {r.roleLabel} · <span className="font-mono">{r.username}</span>
              </p>
              {removedSummary(r) && <p className="text-[14px] text-ink-2">{removedSummary(r)}</p>}
              <button type="button" className={`${primary} w-full`} onClick={() => setRecovering(r)}>
                Recuperar
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-card-sm border border-hairline bg-surface">
          <table className="w-full min-w-[820px] text-[14px]">
            <thead>
              <tr className="text-left text-ink-2 border-b border-hairline">
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Nombre
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Usuario
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Rol
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Eliminada
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Lo que hizo y tenía
                </th>
                <th scope="col" className="px-3 py-2.5">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-hairline last:border-0">
                  <td className="px-3 py-3 font-semibold text-ink">{titleCaseName(r.name)}</td>
                  <td className="px-3 py-3 font-mono text-ink-2">{r.username}</td>
                  <td className="px-3 py-3 text-ink">
                    {r.roleLabel}
                    {r.coordinatorName && <span className="block text-[12px] text-ink-2">De {titleCaseName(r.coordinatorName)}</span>}
                  </td>
                  <td className="px-3 py-3 text-ink-2">
                    {removedDate(r.removedAt)}
                    <span className="block text-[12px]">
                      {r.via === 'todas' ? 'Con «Borrar TODAS»' : r.removedByName ? `Por ${r.removedByName}` : ''}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-ink-2">{removedSummary(r) || '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      className="h-10 px-4 rounded-card-sm border border-accent text-accent text-[14px] font-semibold hover:bg-accent hover:text-white whitespace-nowrap"
                      onClick={() => setRecovering(r)}
                    >
                      Recuperar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-2">
          <span>
            Mostrando {rows.length.toLocaleString('es-CO')} de {total.toLocaleString('es-CO')}
          </span>
          {rows.length < total && (
            <button type="button" className={quiet} onClick={loadMore} disabled={more}>
              {more ? 'Cargando…' : `Ver ${Math.min(PAGE, total - rows.length)} más`}
            </button>
          )}
        </div>
      )}
      {recovering && (
        <RecoverFlow
          base={base}
          account={recovering}
          onClose={() => setRecovering(null)}
          onRecovered={(result) => {
            setReload((n) => n + 1)
            onRecovered?.(result)
          }}
        />
      )}
    </div>
  )
}

// Recuperar: primero qué vuelve con ella (y si algo lo impide); después, su usuario y su contraseña nueva
export function RecoverFlow({ base, account, onClose, onRecovered }) {
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(null)
  const [copied, setCopied] = useState(false)
  const [plazo, setPlazo] = useState('')
  const [customDate, setCustomDate] = useState(() => bogotaDateInput())
  const [customTime, setCustomTime] = useState('18:00')
  // El Visor vuelve con el código de seguridad: con su contraseña nueva se leen sus notas, que son privadas
  const [code, setCode] = useState('')
  const needsCode = !!preview?.needsCode
  const until = plazo ? deadlineFor(plazo, new Date(), { date: customDate, time: customTime }) : null
  const plazoProblem = plazo ? deadlineProblem(until) : ''

  useEffect(() => {
    let alive = true
    api
      .get(`/${base}/removed/${account.id}`)
      .then((res) => alive && setPreview(res.data))
      .catch((err) => alive && setError(err.response?.data?.message || 'No se pudo revisar esta cuenta. Inténtalo de nuevo.'))
    return () => {
      alive = false
    }
  }, [base, account.id])

  async function recover() {
    if (saving || plazoProblem || (needsCode && !code.trim())) return
    setSaving(true)
    setError('')
    try {
      const body = { ...(until ? { accessUntil: until.toISOString() } : {}), ...(needsCode ? { specialCode: code.trim() } : {}) }
      const res = await api.post(`/${base}/removed/${account.id}/recover`, body)
      setDone(res.data)
      onRecovered?.(res.data)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo recuperar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  if (done)
    return (
      <Sheet title={`Listo: ${titleCaseName(done.name)} ya puede entrar`} subtitle={recoveredSubtitle(done)} onClose={onClose}>
        <dl className="mt-1 rounded-card-sm bg-field p-4 text-[15px] space-y-1.5">
          <div className="flex gap-2">
            <dt className="text-ink-2 w-36 shrink-0">Usuario</dt>
            <dd className="font-mono font-semibold text-ink break-all">{done.username}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-ink-2 w-36 shrink-0">Contraseña nueva</dt>
            <dd className="font-mono font-semibold text-ink break-all">{done.password}</dd>
          </div>
        </dl>
        <p className="text-[13px] text-ink-2 mt-2">La contraseña no se vuelve a mostrar. Si se pierde, dale una nueva desde su fila.</p>
        <div className="flex flex-col-reverse sm:flex-row gap-2 mt-4">
          <button
            type="button"
            className={`${secondary} sm:flex-[2]`}
            onClick={async () =>
              setCopied(await copyText(credentialsText(done, { discreet: campaignIsDiscreet(), address: neutralAddress() })))
            }
          >
            {copied ? '✓ Copiado' : 'Copiar usuario y contraseña'}
          </button>
          <button type="button" className={`${primary} sm:flex-1`} onClick={onClose}>
            Listo
          </button>
        </div>
      </Sheet>
    )

  return (
    <Sheet title={`¿Recuperar a ${titleCaseName(account.name)}?`} subtitle={`Vuelve como ${account.roleLabel}, con:`} onClose={onClose}>
      {!preview && !error && <p className="text-[14px] text-ink-2 py-3">Revisando…</p>}
      {preview && (
        <ul className="mt-1 space-y-2.5 text-[14px] leading-snug text-ink">
          <Check>
            Su mismo usuario: <b className="font-mono">{preview.username}</b>
          </Check>
          <Check>{preview.did.length ? `Su historial: ${preview.did.join(' y ')}.` : 'Su historial, como si nunca se hubiera ido.'}</Check>
          {preview.back.length > 0 && (
            <Check>
              {preview.role === 'ayudante' ? `${preview.back.join(', ')}.` : `Lo que tenía asignado: ${preview.back.join(' y ')}.`}
            </Check>
          )}
          {preview.notBack.map((text) => (
            <li key={text} className="flex gap-2.5 rounded-card-sm border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
              <Warn />
              <span>{text}: eso no vuelve.</span>
            </li>
          ))}
          <li className="flex gap-2.5">
            <Lock />
            <span>
              Una <b>contraseña nueva</b>, que se muestra una sola vez. La de antes ya no sirve.
            </span>
          </li>
        </ul>
      )}
      {preview?.blocked && (
        <p role="alert" className="mt-3 rounded-card-sm border border-red-200 bg-red-50 px-3 py-2.5 text-[14px] text-red-900">
          {preview.blocked}
        </p>
      )}
      {preview && !preview.blocked && (
        <div className="mt-4">
          <label className="block text-[13px] text-ink-2">
            Acceso hasta
            <select value={plazo} onChange={(e) => setPlazo(e.target.value)} className={`${control} mt-1 w-full`}>
              <option value="">Sin plazo</option>
              {PLAZO_OPTIONS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {plazo === 'custom' && (
            <div className="flex gap-2 mt-2">
              <input
                type="date"
                value={customDate}
                min={bogotaDateInput()}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Fecha del plazo"
                className={`${control} flex-1`}
              />
              <input
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                aria-label="Hora del plazo"
                className={control}
              />
            </div>
          )}
          {plazo && (
            <p className={`text-[13px] mt-1.5 ${plazoProblem ? 'text-bad' : 'text-ink-2'}`}>
              {plazoProblem || `Podrá entrar ${untilPhrase(until)}`}
            </p>
          )}
          {needsCode && (
            <label className="block mt-3 text-[13px] text-ink-2">
              Código de seguridad de la campaña
              <input
                type="password"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value)
                  setError('')
                }}
                autoComplete="off"
                disabled={saving}
                aria-invalid={!!error}
                className={`${control} mt-1 w-full tracking-widest`}
              />
              <span className="block mt-1">Lo pide porque con su contraseña nueva se leen sus notas, que son privadas.</span>
            </label>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[14px] text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse sm:flex-row gap-2 mt-5">
        <button type="button" className={`${quiet} sm:flex-1`} onClick={onClose} disabled={saving}>
          {preview?.blocked ? 'Cerrar' : 'Cancelar'}
        </button>
        {preview && !preview.blocked && (
          <button
            type="button"
            className={`${primary} sm:flex-[2]`}
            onClick={recover}
            disabled={saving || !!plazoProblem || (needsCode && !code.trim())}
          >
            {saving ? 'Recuperando…' : 'Recuperar y darle contraseña'}
          </button>
        )}
      </div>
    </Sheet>
  )
}

// «Ya existió MARÍA GÓMEZ como Pedagogo de Líderes»: antes de crear una cuenta igual
export function ExistedBeforeSheet({ base, match, onCreateNew, onClose, onRecovered }) {
  const [recovering, setRecovering] = useState(false)
  if (recovering) return <RecoverFlow base={base} account={match} onClose={onClose} onRecovered={onRecovered} />
  return (
    <Sheet title={`Ya existió ${titleCaseName(match.name)} como ${match.roleLabel}`} onClose={onClose}>
      <p className="text-[14px] leading-relaxed text-ink">
        La eliminaste el {removedDate(match.removedAt, { long: true })}. Si es la misma persona, <b>recupérala</b>: vuelve con su usuario{' '}
        <b className="font-mono">{match.username}</b>
        {match.did.length ? `, ${match.did.join(' y ')}` : ''} y lo que tenía asignado.
      </p>
      <div className="flex flex-col gap-2 mt-5">
        <button type="button" className={primary} onClick={() => setRecovering(true)}>
          Recuperarla
        </button>
        <button type="button" className={quiet} onClick={onCreateNew}>
          Es otra persona: crear una cuenta nueva
        </button>
        <button type="button" className="h-11 text-[15px] text-ink-2" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </Sheet>
  )
}

function recoveredSubtitle(done) {
  const back = done.back?.length ? `Volvió con su historial y ${done.back.join(' y ')}.` : 'Volvió con su historial.'
  return `${back} Dale estos datos:`
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function Check({ children }) {
  return (
    <li className="flex gap-2.5">
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#15803d"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 mt-px"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      <span>{children}</span>
    </li>
  )
}

function Warn() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#b45309"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 mt-px"
    >
      <path d="M12 3l9.5 17h-19z" />
      <path d="M12 10v4" />
      <path d="M12 17.5h.01" />
    </svg>
  )
}

function Lock() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 mt-px text-accent"
    >
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </svg>
  )
}
