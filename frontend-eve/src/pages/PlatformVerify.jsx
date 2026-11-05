import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import VerifyTeamPanel from './VerifyTeamPanel.jsx'

// Super Admin › Integrar › «Verificar antes de integrar» (ver backend
// campaign-verify/verify-rules.ts): prendido, a la campaña destino solo pasa
// lo que ya se verificó, persona por persona. Aquí se prende y se ve cómo va;
// el reparto (quiénes verifican, cómo, coordinadores fijos) lo hace el admin
// del destino desde su panel, y también se puede aquí (ver VerifyTeamPanel).
// Integrar sigue abajo, en «Toda la campaña».

function PlatformVerify({ source, destination, onStatus }) {
  const [confirm, confirmDialog] = useConfirm()
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    return api
      .get('/platform/verify', { params: { source: source.id, destination: destination.id } })
      .then((res) => {
        setData(res.data)
        setError('')
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar cómo va la verificación'))
  }, [source.id, destination.id])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (data) onStatus?.(data.enabled)
  }, [data, onStatus])

  async function toggle(enabled) {
    if (!enabled) {
      const ok = await confirm({
        title: '¿Apagar la verificación?',
        message: `Con ella apagada, «Integrar» pasa todo lo de «${source.name}», verificado o no. Lo que ya se decidió se guarda: si la vuelves a prender, sigue donde iba.`,
        confirmLabel: 'Apagar',
      })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    try {
      await api.patch('/platform/verify', { sourceId: source.id, destinationId: destination.id, enabled })
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo cambiar')
    } finally {
      setBusy(false)
    }
  }

  const endpoints = {
    team: (usernames, member) => api.patch('/platform/verify/team', { sourceId: source.id, usernames, member }),
    settings: (body) => api.patch('/platform/verify/settings', { sourceId: source.id, ...body }),
    assign: (coordinators, verifierUsername) => api.patch('/platform/verify/assignments', { sourceId: source.id, coordinators, verifierUsername }),
    release: (username) => api.post('/platform/verify/release', { sourceId: source.id, username }),
  }

  if (!data)
    return (
      <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-500">
        {error ? <span className="text-red-600">{error}</span> : 'Cargando la verificación…'}
      </div>
    )

  return (
    <>
      {confirmDialog}
      <section aria-label="Verificar antes de integrar" className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-gray-800">Verificar antes de integrar</p>
            <p className="text-xs text-gray-500 mt-1 max-w-2xl">
              Prendido: a «{destination.name}» solo pasa lo que ya se verificó, persona por persona (que la cédula corresponda al nombre),
              igual que lo de un coordinador. Lo verifican digitadores de «{destination.name}» con el permiso «Verificar». Apagado, se
              integra todo como siempre.
            </p>
            {data.otherDestination && (
              <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1 mt-2">
                «{source.name}» ya se está verificando para entrar a «{data.otherDestination.name}». Si la prendes aquí, se quitan los
                verificadores que tenía asignados.
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={data.enabled}
              disabled={busy}
              onChange={(e) => toggle(e.target.checked)}
              className="w-5 h-5 accent-purple-600"
            />
            {data.enabled ? 'Prendido' : 'Apagado'}
          </label>
        </div>
        {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mt-3">{error}</p>}
      </section>

      {data.enabled && (
        <>
          <p className="text-[14px] text-ink bg-field rounded-card-sm px-3 py-2">
            <strong>El trabajo lo reparte el Admin de «{destination.name}»</strong>, desde su panel (Cargas › Digitadores › «Verificar «
            {source.name}»»). Tú también puedes verlo y cambiarlo aquí.
          </p>
          <VerifyTeamPanel
            data={data}
            onReload={load}
            endpoints={endpoints}
            sourceName={source.name}
            destinationName={destination.name}
          />
        </>
      )}
    </>
  )
}

export default PlatformVerify
