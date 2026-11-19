import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError, showInfo } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { whatsappLink } from '../utils/coordinatorHelpers.js'
import { campaignIsDiscreet, shareAddress } from '../utils/look.js'
import { auxDidText, auxShareText } from '../utils/visorAux.js'

// Credenciales › «Auxiliares del Visor» (docs/contexto.md, punto 60; ADR 0014): cada Visor con los
// auxiliares que le ayudan con su libreta. El Admin los crea, les cambia la contraseña, los suspende y
// los quita; el Visor los ve en su libreta para pasarles la cuenta. Ver backend notebook/visor-aux.service.ts.
export default function VisorAuxCard() {
  const [data, setData] = useState(null)
  const [creating, setCreating] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, confirmDialog] = useConfirm()

  const load = useCallback(() => {
    api
      .get('/visor-aux')
      .then((res) => setData(res.data))
      .catch(() => setData({ visors: [] }))
  }, [])
  useEffect(load, [load])

  async function run(request, done) {
    setBusy(true)
    try {
      const res = await request()
      setData(res.data)
      if (done) showInfo(done)
    } catch (err) {
      showError(err.serverMessage ?? 'No se pudo. Intenta de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function create(visor, name) {
    await run(() => api.post('/visor-aux', { visor: visor.id, name }), null)
    setCreating(null)
  }

  async function newPassword(aux) {
    const ok = await confirm({
      title: `¿Contraseña nueva para ${titleCaseName(aux.name)}?`,
      message: 'La de ahora deja de servir y se le cierra la sesión. Después pásale la nueva.',
      confirmLabel: 'Cambiar contraseña',
    })
    if (ok) await run(() => api.post(`/visor-aux/${aux.id}/password`), 'Listo: ya tiene contraseña nueva.')
  }

  async function suspend(aux) {
    const ok = await confirm({
      title: `¿Suspender a ${titleCaseName(aux.name)}?`,
      message: 'No podrá entrar hasta que lo reactives. Lo que hizo se queda en la libreta.',
      confirmLabel: 'Suspender',
    })
    if (ok) await run(() => api.post(`/visor-aux/${aux.id}/suspend`), null)
  }

  async function remove(aux) {
    const ok = await confirm({
      title: `¿Quitar a ${titleCaseName(aux.name)}?`,
      message:
        'Se le cierra la sesión y ya no puede entrar. Lo que hizo se queda en la libreta del Visor, con su nombre. La cuenta queda en «Eliminados» por si la necesitas otra vez.',
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (ok) await run(() => api.delete(`/visor-aux/${aux.id}`), null)
  }

  if (!data || data.visors.length === 0) return null
  return (
    <section aria-labelledby="auxiliares-visor" className="mb-6 border border-gray-200 rounded-lg p-4 space-y-3">
      <div>
        <h3 id="auxiliares-visor" className="text-md font-bold text-gray-800">
          Auxiliares del Visor
        </h3>
        <p className="text-sm text-gray-500">
          Le ayudan a un Visor con su libreta: crean reuniones, pasan lista, anotan y agregan contactos. Ven solo las notas que escriben
          ellos, borran solo lo suyo y no ven nada más de la campaña ni descargan.
        </p>
      </div>
      {data.visors.map((v) => (
        <div key={v.id} className="border-t border-gray-100 pt-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="flex-1 min-w-[180px] text-sm">
              <span className="font-semibold text-gray-800">{titleCaseName(v.name)}</span>
              <span className="text-gray-500">
                {' '}
                · Visor ·{' '}
                {v.auxiliaries.length === 0
                  ? 'sin auxiliares'
                  : `${v.auxiliaries.length} ${v.auxiliaries.length === 1 ? 'auxiliar' : 'auxiliares'}`}
              </span>
            </p>
            <button
              type="button"
              onClick={() => setCreating({ visor: v, name: '' })}
              disabled={busy}
              className="min-h-10 px-4 rounded border border-purple-600 text-purple-700 text-sm font-semibold hover:bg-purple-50 disabled:opacity-50"
            >
              + Crear auxiliar
            </button>
          </div>
          {creating?.visor.id === v.id && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                create(v, creating.name)
              }}
              className="bg-gray-50 rounded p-3 space-y-2"
            >
              <label className="block text-sm">
                <span className="block font-medium text-gray-700 mb-1">
                  Nombre del auxiliar <span className="font-normal text-gray-500">(opcional)</span>
                </span>
                <input
                  value={creating.name}
                  onChange={(e) => setCreating({ ...creating, name: e.target.value })}
                  autoFocus
                  placeholder={`Si lo dejas vacío: «Auxiliar ${v.auxiliaries.length + 1} de ${titleCaseName(v.name)}»`}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </label>
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setCreating(null)}
                  className="min-h-10 px-4 rounded border border-gray-300 text-sm text-gray-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-10 px-4 rounded bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50"
                >
                  {busy ? 'Creando…' : 'Crear auxiliar'}
                </button>
              </div>
            </form>
          )}
          {v.auxiliaries.length > 0 && (
            <ul className="space-y-2">
              {v.auxiliaries.map((a) => (
                <AuxRow
                  key={a.id}
                  aux={a}
                  visorName={v.name}
                  busy={busy}
                  onPassword={() => newPassword(a)}
                  onSuspend={() => suspend(a)}
                  onReactivate={() => run(() => api.post(`/visor-aux/${a.id}/reactivate`), null)}
                  onRemove={() => remove(a)}
                />
              ))}
            </ul>
          )}
        </div>
      ))}
      {confirmDialog}
    </section>
  )
}

function AuxRow({ aux, visorName, busy, onPassword, onSuspend, onReactivate, onRemove }) {
  const [copied, setCopied] = useState(false)
  const text = auxShareText(aux, shareAddress(), { discreet: campaignIsDiscreet(), visorName })
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <li className="bg-white border border-gray-200 rounded p-3 space-y-2">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-semibold text-sm text-gray-800">{titleCaseName(aux.name)}</span>
        <span className={`text-xs font-semibold ${aux.suspended ? 'text-orange-700' : 'text-green-700'}`}>
          {aux.suspended ? '⏸ Suspendido' : 'Activo'}
        </span>
        <span className="text-xs text-gray-500">{auxDidText(aux)}</span>
      </div>
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <span className="font-mono bg-gray-100 rounded px-2 py-1">{aux.username}</span>
        <span data-secret className="font-mono bg-gray-100 rounded px-2 py-1">
          {aux.password ?? 'Cámbiale la contraseña para verla'}
        </span>
        {aux.password && !aux.suspended && (
          <>
            <button type="button" onClick={copy} className="min-h-9 px-3 rounded border border-gray-300 text-gray-700 hover:bg-gray-50">
              {copied ? '✓ Copiado' : 'Copiar'}
            </button>
            <a
              href={whatsappLink(text)}
              target="_blank"
              rel="noreferrer"
              className="min-h-9 px-3 inline-flex items-center rounded bg-green-700 text-white font-semibold hover:bg-green-800"
            >
              WhatsApp
            </a>
          </>
        )}
      </div>
      <div className="flex gap-2 flex-wrap justify-end text-sm">
        {aux.suspended ? (
          <button
            type="button"
            onClick={onReactivate}
            disabled={busy}
            className="min-h-9 px-3 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Reactivar
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onPassword}
              disabled={busy}
              className="min-h-9 px-3 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Cambiar contraseña
            </button>
            <button
              type="button"
              onClick={onSuspend}
              disabled={busy}
              className="min-h-9 px-3 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Suspender
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          className="min-h-9 px-3 rounded border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          Quitar
        </button>
      </div>
    </li>
  )
}
