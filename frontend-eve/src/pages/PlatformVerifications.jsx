import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import Sheet from './Sheet.jsx'
import PlatformVerify from './PlatformVerify.jsx'
import { campaignOptionLabel } from '../utils/platformItems.js'
import { whenText } from '../utils/digitizers.js'

// Super Admin › Verificación (ver backend campaign-verify): todas las verificaciones en un solo lugar. Una campaña (la de
// origen) la revisa otra (la destino), persona por persona, antes de integrarla; al integrar solo pasa lo aprobado. Aquí
// se ven las que van y cómo va cada una, se prende una nueva, se abre «Ver cómo va» (el reparto, ver PlatformVerify) y se
// salta a Integrar con las dos campañas ya escogidas (onIntegrate).

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const pct = (part, total) => (total > 0 ? Math.max(0, Math.min(100, (part / total) * 100)) : 0)
const card = 'bg-surface rounded-card shadow-card-sm p-4 sm:p-5'
const primary = 'min-h-11 px-5 rounded-full bg-accent text-white text-[15px] font-semibold hover:bg-accent-hover disabled:opacity-50'
const secondary =
  'min-h-11 px-4 rounded-full border border-hairline bg-surface text-[15px] font-semibold text-accent hover:bg-field disabled:opacity-50'

function PlatformVerifications({ onIntegrate }) {
  const [confirm, confirmDialog] = useConfirm()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState(null) // { source, destination }: «Ver cómo va»
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    () =>
      api
        .get('/platform/verify/list')
        .then((res) => {
          setData(res.data)
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudieron cargar las verificaciones. Revisa la conexión.')),
    [],
  )
  useEffect(() => {
    load()
  }, [load])

  async function setEnabled(item, enabled) {
    if (!enabled) {
      const ok = await confirm({
        title: `¿Apagar la verificación de «${item.source.name}»?`,
        message: `Con ella apagada, «Integrar» pasa todo lo de «${item.source.name}», verificado o no. Lo que ya se decidió se guarda: si la vuelves a prender, sigue donde iba.`,
        confirmLabel: 'Apagar',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    try {
      await api.patch('/platform/verify', { sourceId: item.source.id, destinationId: item.destination.id, enabled })
      setNotice(
        enabled ? `Prendiste otra vez la verificación de «${item.source.name}».` : `Apagaste la verificación de «${item.source.name}».`,
      )
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo cambiar. Inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }

  if (open)
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            setOpen(null)
            load()
          }}
          className="min-h-11 text-[15px] font-medium text-accent hover:underline"
        >
          ‹ Todas las verificaciones
        </button>
        <h2 className="text-[20px] font-semibold text-ink">
          «{open.source.name}» <span className="font-normal text-ink-2">la verifica</span> «{open.destination.name}»
        </h2>
        <PlatformVerify source={open.source} destination={open.destination} />
      </div>
    )

  const items = data?.items ?? []
  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-[22px] font-semibold text-ink">Verificación</h2>
          <p className="text-[15px] text-ink-2 max-w-3xl">
            Una campaña revisa a otra, persona por persona, antes de integrarla. Al integrar solo pasa lo aprobado.
          </p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className={primary}>
          + Nueva verificación
        </button>
      </div>
      {notice && (
        <div
          role="status"
          className="rounded-card-sm bg-ok/10 border border-ok/30 px-3.5 py-2.5 text-[14px] text-ink flex items-center gap-3"
        >
          <span className="flex-1 min-w-0">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso" className="shrink-0 w-9 h-9 text-ink-2">
            ×
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-card-sm bg-bad/10 px-3.5 py-2.5 text-[14px] text-bad">
          {error}
        </p>
      )}
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {data && items.length === 0 && (
        <div className={`${card} text-center`}>
          <p className="text-[17px] font-semibold text-ink">Todavía no hay ninguna verificación</p>
          <p className="text-[14px] text-ink-2 mt-1">Con «+ Nueva verificación» escoges qué campaña se revisa y cuál la revisa.</p>
        </div>
      )}
      {items.map((item) =>
        item.enabled ? (
          <VerificationCard
            key={item.source.id}
            item={item}
            busy={busy}
            onOpen={() => setOpen({ source: item.source, destination: item.destination })}
            onIntegrate={() => onIntegrate?.(item.source.id, item.destination.id)}
            onOff={() => setEnabled(item, false)}
          />
        ) : (
          <section
            key={item.source.id}
            aria-label={`«${item.source.name}»: verificación apagada`}
            className={`${card} flex flex-wrap items-center gap-3`}
          >
            <div className="min-w-0 flex-[1_1_320px] space-y-1">
              <h3 className="text-[16px] font-semibold text-ink-2">
                «{item.source.name}» <span className="font-normal">la verificaba</span> «{item.destination.name}»
              </h3>
              <p className="text-[13px] text-ink-2">
                Apagada{item.changedAt ? ` · ${whenText(item.changedAt)}` : ''}. Lo que ya se decidió se guarda: si la prendes otra vez,
                sigue donde iba.
              </p>
            </div>
            <span className="text-[13px] font-semibold text-ink-2 bg-field rounded-full px-3 py-1">Apagada</span>
            <button type="button" onClick={() => setEnabled(item, true)} disabled={busy} className={secondary}>
              Prender otra vez
            </button>
          </section>
        ),
      )}
      {items.length > 0 && (
        <p className="text-[13px] text-ink-2">
          Una campaña la verifica una sola a la vez. El reparto (quiénes verifican y cómo) lo hace el Admin de la campaña que verifica; aquí
          también lo puedes ver y cambiar en «Ver cómo va».
        </p>
      )}
      {creating && (
        <NewVerification
          items={items}
          onClose={() => setCreating(false)}
          onDone={async (text) => {
            setCreating(false)
            setNotice(text)
            await load()
          }}
        />
      )}
    </div>
  )
}

function VerificationCard({ item, busy, onOpen, onIntegrate, onOff }) {
  const t = item.totals
  const approved = t.ok + t.unlisted
  const decided = approved + t.rejected + t.returned
  const tiles = [
    ['Por verificar', t.pending, 'text-ink'],
    [`Por corregir (en «${item.source.name}»)`, t.returned, 'text-warn'],
    ['No entraron', t.rejected, 'text-bad'],
    ['Listos para entrar', t.ready, 'text-ok'],
  ]
  return (
    <section aria-label={`«${item.source.name}» la verifica «${item.destination.name}»`} className={`${card} space-y-3.5`}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="min-w-0 flex-[1_1_320px] text-[17px] font-semibold text-ink">
          «{item.source.name}» <span className="font-normal text-ink-2">la verifica</span> «{item.destination.name}»
        </h3>
        <span className="text-[13px] font-semibold text-ok bg-ok/10 rounded-full px-3 py-1">● Prendida</span>
      </div>
      <p className="text-[15px] text-ink">
        <strong>{n(decided)}</strong> de {n(t.total)} verificados · {Math.round(pct(decided, t.total))} %
      </p>
      <div
        className="flex h-2.5 rounded-full overflow-hidden bg-hairline"
        role="img"
        aria-label={`${n(approved)} aprobados, ${n(t.returned)} por corregir, ${n(t.rejected)} no entraron y ${n(t.pending)} por verificar`}
      >
        <span className="bg-ok" style={{ width: `${pct(approved, t.total)}%` }} />
        <span className="bg-warn" style={{ width: `${pct(t.returned, t.total)}%` }} />
        <span className="bg-bad" style={{ width: `${pct(t.rejected, t.total)}%` }} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {tiles.map(([label, value, tone]) => (
          <div key={label} className="bg-field rounded-card-sm px-3 py-2.5 flex flex-col gap-0.5 min-w-0">
            <span className="text-[12px] text-ink-2 break-words">{label}</span>
            <strong className={`text-[18px] ${tone}`}>{n(value)}</strong>
          </div>
        ))}
      </div>
      <p className="text-[13px] text-ink-2">
        {item.verifiers === 0 ? 'Todavía nadie verifica' : item.verifiers === 1 ? '1 verificador' : `${n(item.verifiers)} verificadores`}
        {item.today > 0 ? ` · ${n(item.today)} hoy` : ''} ·{' '}
        {item.lastIntegratedAt
          ? `Última integración ${whenText(item.lastIntegratedAt)} · ya entraron ${n(t.integrated)}`
          : 'Todavía no se ha integrado'}
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" onClick={onOpen} className={secondary}>
          Ver cómo va
        </button>
        <button type="button" onClick={onIntegrate} disabled={t.ready === 0} className={primary}>
          Integrar lo verificado ({n(t.ready)})
        </button>
        <button
          type="button"
          onClick={onOff}
          disabled={busy}
          className="ml-auto min-h-11 px-2 text-[14px] font-semibold text-bad hover:underline"
        >
          Apagar…
        </button>
      </div>
    </section>
  )
}

// «+ Nueva verificación»: qué campaña se revisa, cuál la revisa y en palabras lo que va a pasar
function NewVerification({ items, onClose, onDone }) {
  const [campaigns, setCampaigns] = useState(null)
  const [sourceId, setSourceId] = useState('')
  const [destinationId, setDestinationId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    api
      .get('/platform/campaigns')
      .then((res) => setCampaigns(res.data))
      .catch(() => setError('No se pudieron cargar las campañas. Revisa la conexión.'))
  }, [])

  const source = campaigns?.find((c) => String(c.id) === sourceId)
  const destination = campaigns?.find((c) => String(c.id) === destinationId)
  const same = source && destination && source.id === destination.id
  const current = source ? items.find((i) => i.source.id === source.id && i.enabled) : null
  const already = current && destination && current.destination.id === destination.id
  const ready = source && destination && !same && !already

  async function save() {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      await api.patch('/platform/verify', { sourceId: source.id, destinationId: destination.id, enabled: true })
      onDone(`Prendiste la verificación: a «${destination.name}» ya le sale «Verificar «${source.name}»» para armar su equipo.`)
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo prender. Inténtalo otra vez.')
      setBusy(false)
    }
  }

  const select = 'mt-1.5 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] font-normal text-ink'
  return (
    <Sheet title="Nueva verificación" subtitle="Una campaña revisa a otra antes de integrarla." onClose={busy ? () => {} : onClose} wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-[13px] font-semibold text-ink">
            1. La campaña que se revisa
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={select}>
              <option value="">Escoge la campaña…</option>
              {(campaigns ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {campaignOptionLabel(c, `${n(c.affiliates)} afiliados`)}
                </option>
              ))}
            </select>
            <span className="block mt-1 font-normal text-ink-2">De aquí sale la gente.</span>
          </label>
          <label className="block text-[13px] font-semibold text-ink">
            2. La campaña que la revisa y la recibe
            <select value={destinationId} onChange={(e) => setDestinationId(e.target.value)} className={select}>
              <option value="">Escoge la campaña…</option>
              {(campaigns ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {campaignOptionLabel(c, `${n(c.affiliates)} afiliados`)}
                </option>
              ))}
            </select>
            <span className="block mt-1 font-normal text-ink-2">Sus verificadores la revisan; aquí entra.</span>
          </label>
        </div>

        {same && <p className="text-[14px] text-bad">Escoge dos campañas distintas.</p>}
        {already && (
          <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
            «{destination.name}» ya está verificando a «{source.name}»: la ves en la lista.
          </p>
        )}
        {current && !already && destination && !same && (
          <p className="text-[14px] text-warn bg-warn/10 border border-warn/30 rounded-card-sm px-3 py-2">
            A «{source.name}» ya la verifica «{current.destination.name}». Una campaña la verifica una sola a la vez: si sigues, pasa a
            verificarla «{destination.name}» y se quitan el equipo, los coordinadores fijos y los paquetes que tenía (lo ya decidido se
            guarda).
          </p>
        )}

        {ready && (
          <div className="rounded-card-sm border border-accent/30 bg-accent/5 px-4 py-3 space-y-2">
            <p className="text-[15px] font-semibold text-ink">Qué va a pasar</p>
            <ul className="space-y-1.5 text-[14px] text-ink list-disc pl-5">
              <li>
                A «{destination.name}» le sale <strong>«Verificar «{source.name}»»</strong> en su menú, para escoger quiénes verifican y
                cómo se reparte.
              </li>
              <li>
                «{source.name}» ve <strong>«Verificación»</strong> en su menú: lo que le devuelven para corregir, lo que no entró y lo que
                entró.
              </li>
              <li>Al integrar solo pasa lo aprobado. Nada se integra solo: lo haces tú, en Integrar, cuando quieras.</li>
            </ul>
            <p className="text-[13px] text-ink-2">
              «{source.name}» tiene {n(source.affiliates)} afiliados, más sus líderes y coordinadores.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-[14px] text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 px-4 rounded-full border border-hairline text-[15px] text-ink"
          >
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={!ready || busy} className={primary}>
            {busy ? 'Prendiendo…' : 'Prender la verificación'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

export default PlatformVerifications
