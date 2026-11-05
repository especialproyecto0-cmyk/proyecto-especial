import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import ReturnForm from './ReturnForm.jsx'
import RejectForm from './RejectForm.jsx'
import { PersonPhotoThumb } from './PersonPhotoThumb.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { whenText } from '../utils/digitizers.js'
import { REJECT_OPTIONS } from '../utils/coordinatorDigit.js'
import { CAMPAIGN_RETURN_OPTIONS, groupStatusText } from '../utils/campaignVerify.js'

// «Ver los N» (verificar otra campaña): las personas de la campaña de origen con el mismo celular o la misma dirección que
// una, con cómo va cada una y quién la decidió. Se marcan las que siguen por verificar (aunque estén en el paquete de
// otro) y se devuelven, se dejan por fuera o se dan por correctas de una vez: se está mirando justo ese aviso.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const REJECT_LABELS = Object.fromEntries(REJECT_OPTIONS)
// Persona · Líder · Celular · Dirección · Cómo va
const GROUP_GRID = 'sm:grid-cols-[minmax(0,1.8fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)]'

function VerifyGroupSheet({ base, sourceName, cedula, kind, onClose, onChanged, onOpen }) {
  const [data, setData] = useState(null)
  const [marked, setMarked] = useState(() => new Set())
  const [action, setAction] = useState(null) // 'return' | 'reject'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(
    () =>
      api
        .get(`${base}/group`, { params: { cedula, kind } })
        .then((res) => {
          setData(res.data)
          setMarked(new Set(res.data.rows.filter((r) => r.status === 'pending').map((r) => r.cedula)))
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar el grupo. Revisa la conexión.')),
    [base, cedula, kind],
  )
  useEffect(() => {
    load()
  }, [load])

  const pending = data?.rows.filter((r) => r.status === 'pending') ?? []
  const chosen = pending.filter((r) => marked.has(r.cedula)).map((r) => r.cedula)
  const toggle = (c) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (next.has(c)) next.delete(c)
      else next.add(c)
      return next
    })

  async function act(fn, done) {
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      setAction(null)
      setNotice(done(res.data))
      await load()
      onChanged?.()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.')
    } finally {
      setBusy(false)
    }
  }
  // ✓ o ⚠ (los dos entran a la campaña; ⚠ queda para verificarlo después)
  const approve = (decision = 'ok') =>
    act(
      () => api.post(`${base}/decide`, { cedulas: chosen, decision }),
      (d) =>
        decision === 'ok'
          ? d.decided === 1
            ? '✓ 1 quedó correcto.'
            : `✓ ${n(d.decided)} quedaron correctos.`
          : d.decided === 1
            ? '⚠ 1 quedó como «No aparece en ningún sistema».'
            : `⚠ ${n(d.decided)} quedaron como «No aparece en ningún sistema».`,
    )
  const reject = (form) =>
    act(
      () => api.post(`${base}/decide`, { cedulas: chosen, decision: 'rejected', ...form }),
      (d) => (d.decided === 1 ? '✗ 1 quedó por fuera.' : `✗ ${n(d.decided)} quedaron por fuera.`),
    )
  const giveBack = (form) =>
    act(
      () => api.post(`${base}/return`, { cedulas: chosen, ...form }),
      (d) => `↩ Devolviste ${n(d.returned)} a «${sourceName}» para corregir.`,
    )

  const what = kind === 'phone' ? 'El mismo celular' : 'La misma dirección'
  const title = data ? `${what}: ${data.value}` : what
  const subtitle = data
    ? `${n(data.total)} personas de «${sourceName}» lo tienen${data.leaders > 1 ? `, de ${n(data.leaders)} líderes` : ''}. Mira si es una familia${kind === 'address' ? ' o un edificio' : ''}, o si se ve inventado.`
    : 'Cargando…'

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose} xwide>
      <div className="space-y-3 mt-3">
        {error && (
          <p role="alert" className="text-[14px] text-bad bg-bad/10 rounded-card-sm px-3 py-2">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
            {notice}
          </p>
        )}
        {data && (
          <>
            <ul
              className="divide-y divide-hairline border border-hairline rounded-card-sm overflow-hidden"
              aria-label="Las personas del grupo"
            >
              {/* Los títulos de las columnas (en el celular, cada dato dice qué es) */}
              <li aria-hidden="true" className="hidden sm:flex gap-3 px-3 py-2 bg-field text-[12px] font-semibold text-ink-2">
                <span className="w-5 shrink-0" />
                <span className="w-10 shrink-0">Foto</span>
                <span className={`flex-1 min-w-0 grid gap-x-4 ${GROUP_GRID}`}>
                  <span>Persona</span>
                  <span>Líder</span>
                  <span className={kind === 'phone' ? 'text-ink' : ''}>Celular</span>
                  <span className={kind === 'address' ? 'text-ink' : ''}>Dirección</span>
                  <span>Cómo va</span>
                </span>
              </li>
              {data.rows.map((r) => {
                const isPending = r.status === 'pending'
                const name = titleCaseName(`${r.firstName ?? ''} ${r.lastName ?? ''}`)
                return (
                  <li key={r.cedula} className={`flex gap-3 items-start px-3 py-2.5 ${r.cedula === cedula ? 'bg-accent/5' : ''}`}>
                    <input
                      type="checkbox"
                      checked={isPending && marked.has(r.cedula)}
                      disabled={!isPending || busy}
                      onChange={() => toggle(r.cedula)}
                      aria-label={isPending ? `Marcar a ${name}` : `${name}, ya decidido`}
                      className="w-5 h-5 mt-0.5 accent-[var(--apple-accent)]"
                    />
                    <PersonPhotoThumb photo={r.photo} name={name} />
                    <div className={`flex-1 min-w-0 grid gap-x-4 gap-y-0.5 ${GROUP_GRID}`}>
                      <span className="min-w-0">
                        <span className="block text-[14px] font-semibold text-ink truncate">{name}</span>
                        <span className="block text-[12px] text-ink-2">
                          {r.cedula}
                          {r.cedula === cedula ? ' · la que estás viendo' : ''}
                          {isPending && onOpen && r.cedula !== cedula && (
                            <>
                              {' · '}
                              <button type="button" onClick={() => onOpen(r.cedula)} className="text-accent font-medium hover:underline">
                                Abrir
                              </button>
                            </>
                          )}
                        </span>
                      </span>
                      <span className="text-[13px] text-ink-2">
                        {r.leaderName ? `Líder ${titleCaseName(r.leaderName)}` : <span className="capitalize">{r.role}</span>}
                      </span>
                      {/* El celular y la dirección, cada uno en su columna; el repetido (el de este grupo), resaltado */}
                      <span className="text-[13px] text-ink min-w-0 break-words">
                        <span className="sm:hidden text-ink-2">Celular: </span>
                        <span className={kind === 'phone' ? 'rounded px-1 -mx-1 bg-warn/15' : ''}>{r.phone || '—'}</span>
                      </span>
                      <span className="text-[13px] text-ink min-w-0 break-words">
                        <span className="sm:hidden text-ink-2">Dirección: </span>
                        <span className={kind === 'address' ? 'rounded px-1 -mx-1 bg-warn/15' : ''}>{r.address || '—'}</span>
                      </span>
                      <span className="text-[13px]">
                        <span
                          className={`block font-semibold ${
                            r.status === 'ok' || r.status === 'unlisted'
                              ? 'text-ok'
                              : r.status === 'rejected'
                                ? 'text-bad'
                                : r.status === 'returned'
                                  ? 'text-accent'
                                  : 'text-ink-2 font-normal'
                          }`}
                        >
                          {groupStatusText(r, REJECT_LABELS)}
                        </span>
                        {r.decidedByName && (
                          <span className="block text-[12px] text-ink-2">
                            {r.mine ? 'Tú' : titleCaseName(r.decidedByName)}, {whenText(r.decidedAt)}
                          </span>
                        )}
                        {r.heldByName && (
                          <span className="block text-[12px] text-ink-2">en el paquete de {titleCaseName(r.heldByName)}</span>
                        )}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
            {data.truncated && <p className="text-[13px] text-ink-2">Se ven los primeros {n(data.rows.length)}.</p>}
            <p className="text-[13px] text-ink-2">
              Puedes decidir los que siguen por verificar, aunque estén en el paquete de otro. Los ya decididos solo se ven: quien los
              decidió puede deshacerlos.
            </p>
            {action === 'return' ? (
              <ReturnForm
                count={chosen.length}
                busy={busy}
                options={CAMPAIGN_RETURN_OPTIONS}
                title="¿Qué tienen que corregir?"
                to={`«${sourceName}»`}
                intro={`Les llegan a «${sourceName}» en «Por corregir», con lo que marques. Cuando los arregle, vuelven solos a verificarse.`}
                onCancel={() => setAction(null)}
                onSubmit={giveBack}
              />
            ) : action === 'reject' ? (
              <RejectForm count={chosen.length} busy={busy} onCancel={() => setAction(null)} onSubmit={reject} />
            ) : (
              pending.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 bg-field rounded-card-sm px-3 py-2.5">
                  <span className="flex-1 min-w-[120px] text-[14px] font-semibold text-ink">
                    {chosen.length === 1 ? '1 marcada' : `${n(chosen.length)} marcadas`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMarked(new Set())}
                    disabled={chosen.length === 0}
                    className="min-h-10 px-2 text-[14px] text-ink-2 disabled:opacity-40"
                  >
                    Quitar marcas
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('return')}
                    disabled={chosen.length === 0 || busy}
                    className="min-h-10 px-4 rounded-full border border-accent/40 bg-surface text-accent text-[14px] font-semibold disabled:opacity-40"
                  >
                    ↩ Devolver…
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('reject')}
                    disabled={chosen.length === 0 || busy}
                    className="min-h-10 px-4 rounded-full border border-bad/40 bg-surface text-bad text-[14px] font-semibold disabled:opacity-40"
                  >
                    ✗ No entra…
                  </button>
                  <button
                    type="button"
                    onClick={() => approve('unlisted')}
                    disabled={chosen.length === 0 || busy}
                    className="min-h-10 px-4 rounded-full border border-warn/50 bg-warn/10 text-ink text-[14px] font-semibold disabled:opacity-40"
                  >
                    ⚠ No aparecen
                  </button>
                  <button
                    type="button"
                    onClick={() => approve('ok')}
                    disabled={chosen.length === 0 || busy}
                    className="min-h-10 px-4 rounded-full bg-ok text-white text-[14px] font-semibold disabled:opacity-40"
                  >
                    ✓ Correctos
                  </button>
                </div>
              )
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

export default VerifyGroupSheet
