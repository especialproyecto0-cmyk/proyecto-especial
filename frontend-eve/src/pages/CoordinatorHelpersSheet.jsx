import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { ExistedBeforeSheet } from './RemovedAccounts.jsx'
import { findExisted } from '../api/removedAccounts.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { showError } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { isUnreachable } from '../utils/offlineQueue.js'
import { helperCountsText, helperStatus } from '../utils/coordinatorHelpers.js'

// Los ayudantes de un coordinador (Cargas › Digitadores › Coordinadores › «Ayudantes»): el
// admin los agrega, les cambia la contraseña, los suspende o los quita. Digitan para sus
// líderes, como él; el coordinador ve el usuario y la contraseña de cada uno en su panel. Ver
// backend coordinator-helpers.service.ts.

const btn = 'min-h-10 rounded-card-sm border px-3 text-[13px] font-medium disabled:opacity-50'

function HelperItem({ helper, busy, onPassword, onSuspend, onRemove }) {
  const status = helperStatus(helper)
  return (
    <li className="rounded-card-sm border border-hairline p-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-[15px] font-semibold text-ink break-words">{titleCaseName(helper.name)}</p>
        <p className="text-[13px] text-ink-2">
          Usuario <b className="text-ink">{helper.username}</b> · Contraseña{' '}
          <b className="text-ink tracking-wide">{helper.password ?? '(dale «Nueva contraseña»)'}</b>
        </p>
        <p className={`text-[12px] ${status.tone === 'online' ? 'text-green-700 font-medium' : 'text-ink-2'}`}>
          {status.text} · {helperCountsText(helper)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onPassword} className={`${btn} border-hairline bg-surface text-ink hover:bg-field`}>
          Nueva contraseña
        </button>
        <button type="button" disabled={busy} onClick={onSuspend} className={`${btn} border-hairline bg-surface text-ink hover:bg-field`}>
          {helper.suspended ? 'Reactivar' : 'Suspender'}
        </button>
        <button type="button" disabled={busy} onClick={onRemove} className={`${btn} border-red-200 bg-surface text-bad hover:bg-red-50`}>
          Quitar
        </button>
      </div>
    </li>
  )
}

export default function CoordinatorHelpersSheet({ cedula, name, onClose, onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newName, setNewName] = useState('')
  // «Ya existió»: un ayudante eliminado de este coordinador con el mismo nombre (punto 49)
  const [existed, setExisted] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const who = titleCaseName(name)
  const first = who.split(' ')[0]

  useEffect(() => {
    api
      .get(`/coordinator-helpers/of/${encodeURIComponent(cedula)}`)
      .then((res) => setData(res.data))
      .catch((err) =>
        setError(isUnreachable(err) ? 'Sin señal: para ver sus ayudantes necesitas internet.' : 'No se pudieron cargar sus ayudantes'),
      )
  }, [cedula])

  // El cambio se ve enseguida en la lista (sin ventana de «Listo»); solo un error se avisa
  async function run(action, errTitle) {
    setBusy(true)
    try {
      const res = await action()
      setData(res.data)
      onChanged?.()
      return true
    } catch (err) {
      showError(errTitle, err)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add(e) {
    e.preventDefault()
    const typed = newName.trim()
    if (typed) {
      const [match] = await findExisted('digitizers', { role: 'ayudante', firstName: typed, helperOf: cedula })
      if (match) return setExisted(match)
    }
    await create(typed)
  }

  async function create(typed) {
    const ok = await run(() => api.post('/coordinator-helpers', { coordinator: cedula, name: typed }), 'No se pudo agregar el ayudante')
    if (ok) setNewName('')
  }

  // Recuperado: vuelve a su lista con su mismo usuario (y la contraseña nueva, que su coordinador ve)
  async function reloadAfterRecover() {
    setNewName('')
    try {
      const res = await api.get(`/coordinator-helpers/of/${encodeURIComponent(cedula)}`)
      setData(res.data)
      onChanged?.()
    } catch {
      // la lista se ve al volver a abrir
    }
  }

  async function newPassword(h) {
    const yes = await confirm({
      title: `¿Contraseña nueva para ${titleCaseName(h.name)}?`,
      message: `La de ahora deja de servir y, si tiene la sesión abierta, se le cierra. ${first} ve la nueva en su panel.`,
      confirmLabel: 'Cambiar la contraseña',
    })
    if (yes) await run(() => api.post(`/coordinator-helpers/${h.id}/password`), 'No se pudo cambiar la contraseña')
  }

  async function suspend(h) {
    if (h.suspended) {
      await run(() => api.post(`/coordinator-helpers/${h.id}/suspend`, { suspended: false }), 'No se pudo reactivar')
      return
    }
    const yes = await confirm({
      title: `¿Suspender a ${titleCaseName(h.name)}?`,
      message: 'No podrá entrar hasta que la reactives, con el mismo usuario y la misma contraseña. Lo que digitó se queda.',
      confirmLabel: 'Suspender',
    })
    if (yes) await run(() => api.post(`/coordinator-helpers/${h.id}/suspend`, { suspended: true }), 'No se pudo suspender')
  }

  async function remove(h) {
    const typed = h.total === 1 ? '1 registro' : `${h.total.toLocaleString('es-CO')} registros`
    const yes = await confirm({
      title: `¿Quitar a ${titleCaseName(h.name)}?`,
      message: `Es ayudante de ${who}. Se le cierra la sesión ahora mismo y ya no puede entrar. Lo que digitó se queda (${typed}), a nombre de ${first}, y a ${first} le desaparece de «Tus ayudantes». Su cuenta queda en Digitadores › «Eliminados»: si vuelve, la recuperas con su mismo usuario. Si es solo por un tiempo, mejor «Suspender».`,
      confirmLabel: 'Quitar',
      danger: true,
    })
    if (yes) await run(() => api.delete(`/coordinator-helpers/${h.id}`), 'No se pudo quitar')
  }

  return (
    <Sheet
      title={`Ayudantes de ${who}`}
      subtitle="Digitan para sus líderes, igual que él. Lo que digitan lo revisa el verificador y queda a su nombre, con quién lo digitó."
      onClose={onClose}
    >
      {confirmDialog}
      {existed && (
        <ExistedBeforeSheet
          base="digitizers"
          match={existed}
          onClose={() => setExisted(null)}
          onCreateNew={() => {
            setExisted(null)
            create(newName.trim())
          }}
          onRecovered={reloadAfterRecover}
        />
      )}
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {error && <p className="text-[14px] text-bad">{error}</p>}
      {data && (
        <div className="space-y-4">
          {data.helpers.length === 0 ? (
            <p className="rounded-card-sm bg-field px-3.5 py-3 text-[14px] text-ink-2">{who} todavía no tiene ayudantes.</p>
          ) : (
            <ul className="space-y-2.5" aria-label={`Ayudantes de ${who}`}>
              {data.helpers.map((h) => (
                <HelperItem
                  key={h.id}
                  helper={h}
                  busy={busy}
                  onPassword={() => newPassword(h)}
                  onSuspend={() => suspend(h)}
                  onRemove={() => remove(h)}
                />
              ))}
            </ul>
          )}
          <form onSubmit={add} className="rounded-card-sm bg-field p-3.5 flex flex-wrap items-end gap-2.5">
            <label className="flex-1 min-w-[220px] text-[13px] text-ink-2">
              Nombre del ayudante (opcional)
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
                placeholder={`Si no lo pones: «Ayudante ${data.helpers.length + 1} de ${first}»`}
                className="mt-1 w-full h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 rounded-card-sm bg-accent px-4 text-[14px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              + Agregar ayudante
            </button>
          </form>
          <p className="text-[13px] text-ink-2">
            {first} ve el usuario y la contraseña de cada uno en su panel, en «Tus ayudantes». Él no puede crearlos ni pedirlos desde la
            app. Si a {first} se le vence el plazo para digitar, a sus ayudantes también.
          </p>
        </div>
      )}
    </Sheet>
  )
}
