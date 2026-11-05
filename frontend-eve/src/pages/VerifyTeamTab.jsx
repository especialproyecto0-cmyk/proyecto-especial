import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import VerifyTeamPanel from './VerifyTeamPanel.jsx'
import { control } from './assignmentsUi.jsx'

// Validación › «Verificar «X»» (admin de la campaña destino; su propia opción del menú, ver StaffDashboard): otra campaña se está verificando para entrar a la
// suya (lo prendió el Super Admin). Aquí escoge su equipo y cómo se reparte, y ve cómo va (ver VerifyTeamPanel).

function VerifyTeamTab({ sources, onGoTeam }) {
  const [sourceId, setSourceId] = useState(sources[0]?.sourceId ?? null)
  const source = sources.find((s) => s.sourceId === sourceId) ?? sources[0]
  if (!source) return null
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-[20px] font-semibold text-ink">Verificar «{source.name}»</h3>
        <p className="text-[14px] text-ink-2 max-w-3xl">
          El Super Admin prendió «Verificar antes de integrar»: de «{source.name}» solo entra a tu campaña lo que tu equipo apruebe.{' '}
          <strong className="text-ink">Tú repartes el trabajo</strong>; el Super Admin decide cuándo integrar.
        </p>
      </div>
      {sources.length > 1 && (
        <label className="block text-[13px] font-semibold text-ink max-w-md">
          Campaña que se verifica
          <select
            value={source.sourceId}
            onChange={(e) => setSourceId(Number(e.target.value))}
            className={`${control} mt-1.5 w-full font-normal`}
          >
            {sources.map((s) => (
              <option key={s.sourceId} value={s.sourceId}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <SourceTeam key={source.sourceId} source={source} onGoTeam={onGoTeam} />
    </div>
  )
}

// Cómo va y el reparto de una campaña de origen (se vuelve a armar al escoger otra)
function SourceTeam({ source, onGoTeam }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const base = `/campaign-verify-team/${source.sourceId}`

  const load = useCallback(
    () =>
      api
        .get(base)
        .then((res) => {
          setData(res.data)
          setError('')
        })
        .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar cómo va la verificación. Revisa la conexión.')),
    [base],
  )
  useEffect(() => {
    load()
  }, [load])

  const endpoints = {
    team: (usernames, member) => api.patch(`${base}/team`, { usernames, member }),
    settings: (body) => api.patch(`${base}/settings`, body),
    assign: (coordinators, verifierUsername) => api.patch(`${base}/assignments`, { coordinators, verifierUsername }),
    release: (username) => api.post(`${base}/release`, { username }),
  }
  return (
    <>
      {error && (
        <p role="alert" className="text-[14px] text-bad bg-bad/10 rounded-card-sm px-3 py-2">
          {error}
        </p>
      )}
      {!data && !error && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {data && !data.enabled && <p className="text-[14px] text-ink-2">El Super Admin apagó la verificación de esta campaña.</p>}
      {data?.enabled && (
        <VerifyTeamPanel
          data={data}
          onReload={load}
          endpoints={endpoints}
          sourceName={source.name}
          destinationName={data.destination.name}
          onGoTeam={onGoTeam}
        />
      )}
    </>
  )
}

export default VerifyTeamTab
