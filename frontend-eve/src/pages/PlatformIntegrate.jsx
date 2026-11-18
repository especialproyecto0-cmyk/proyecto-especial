import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import IntegrationProgress from './IntegrationProgress.jsx'
import useIntegrationJob from '../hooks/useIntegrationJob.js'
import { campaignOptionLabel } from '../utils/platformItems.js'
import PlatformIntegrateSelected from './PlatformIntegrateSelected.jsx'
import useConfirm from '../hooks/useConfirm.jsx'

const fmt = (n) => n.toLocaleString('es-CO')

const MODES = [
  { id: 'all', label: 'Toda la campaña' },
  { id: 'selected', label: 'Personas específicas' },
]

// Super Admin: copiar gente de una campaña (ej. un Edil) dentro de otra (ej.
// su Concejal) — toda su estructura de una vez, o personas puntuales donde tú
// digas. Siempre con vista previa primero, y siempre es una copia: el origen
// sigue igual. preset: { sourceId, destinationId } — llega desde Verificación con las dos ya escogidas.
// La verificación se prende y se mira en su propia pestaña (onOpenVerify); aquí queda una línea.
function PlatformIntegrate({ onIntegrated, preset = null, onOpenVerify }) {
  const [campaigns, setCampaigns] = useState([])
  const [sourceId, setSourceId] = useState(preset ? String(preset.sourceId) : '')
  const [destinationId, setDestinationId] = useState(preset ? String(preset.destinationId) : '')
  const [mode, setMode] = useState('all')
  const [error, setError] = useState('')
  // «Verificar antes de integrar» prendido para este origen y destino (ver PlatformVerify)
  const [verifying, setVerifying] = useState(false)
  const [verifyVersion, setVerifyVersion] = useState(0)

  useEffect(() => {
    api
      .get('/platform/campaigns')
      .then((res) => setCampaigns(res.data))
      .catch(() => setError('No se pudieron cargar las campañas'))
  }, [])

  const source = campaigns.find((c) => String(c.id) === sourceId)
  const destination = campaigns.find((c) => String(c.id) === destinationId)
  const ready = source && destination && source.id !== destination.id
  const selectClass =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'

  function handleIntegrated() {
    setVerifyVersion((v) => v + 1)
    api
      .get('/platform/campaigns')
      .then((res) => setCampaigns(res.data))
      .catch(() => {})
    onIntegrated?.()
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Integrar una campaña en otra</p>
        <p className="text-xs text-gray-500 mb-3">
          Es una copia: el origen no cambia. Lo que el destino ya tiene no se mueve (salvo que tú lo pidas en «Personas específicas»): si un
          afiliado ya es de otro líder, gana quien lo tenía primero y queda en el reporte de Cruces. De las personas que ya existen solo se
          rellenan los datos vacíos; la foto de cada persona pasa a quien aquí no tiene. Pedagogía, llamadas y usuarios no se copian.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-start mb-3">
          <div>
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={selectClass} aria-label="Origen">
              <option value="">Origen (de dónde sale)...</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {campaignOptionLabel(c, `${fmt(c.affiliates)} afiliados`)}
                </option>
              ))}
            </select>
          </div>
          <span className="text-sm text-gray-400 text-center sm:pt-2">dentro de</span>
          <div>
            <select value={destinationId} onChange={(e) => setDestinationId(e.target.value)} className={selectClass} aria-label="Destino">
              <option value="">Destino (a dónde entra)...</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {campaignOptionLabel(c, `${fmt(c.affiliates)} afiliados`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="inline-flex rounded-lg bg-gray-100 p-1" role="radiogroup" aria-label="Qué integrar">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`text-sm px-3 py-1.5 rounded-md ${mode === m.id ? 'bg-white shadow text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {!ready && (
          <p className="text-xs text-gray-500 mt-2">
            {!source
              ? 'Elige el origen: la campaña de donde sale la gente.'
              : !destination
                ? 'Elige el destino: la campaña a donde entra.'
                : 'El origen y el destino tienen que ser campañas distintas.'}
          </p>
        )}
        {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mt-3">{error}</p>}
      </div>

      {ready && (
        <VerifyLine
          key={`${source.id}-${destination.id}-${verifyVersion}`}
          source={source}
          destination={destination}
          onStatus={setVerifying}
          onOpenVerify={onOpenVerify}
        />
      )}
      {ready && mode === 'all' && (
        <IntegrateAll
          key={`${source.id}-${destination.id}-${verifying}`}
          source={source}
          destination={destination}
          verifying={verifying}
          onIntegrated={handleIntegrated}
        />
      )}
      {ready && mode === 'selected' && verifying && (
        <div className="bg-white rounded-lg shadow p-4 text-sm text-gray-700">
          Con «Verificar antes de integrar» prendido no se integran personas sueltas: pasarían sin verificar. Integra lo verificado en «Toda la
          campaña», o apaga la verificación.
        </div>
      )}
      {ready && mode === 'selected' && !verifying && (
        <PlatformIntegrateSelected
          key={`${source.id}-${destination.id}`}
          source={source}
          destination={destination}
          onIntegrated={handleIntegrated}
        />
      )}
    </div>
  )
}

// Toda la estructura del origen, como un Grupo nuevo con su nombre.
function IntegrateAll({ source, destination, verifying, onIntegrated }) {
  // Preguntas en una ventana de la app, no la del navegador
  const [confirm, confirmDialog] = useConfirm()
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Integrar corre en el servidor (ver IntegrationProgress): watching = acaba de arrancar, mirar seguido; hidden = la cerró
  // mientras corre (sigue un aviso aquí)
  const [watching, setWatching] = useState(false)
  const [hidden, setHidden] = useState(false)
  const { job, reload, dismiss } = useIntegrationJob(destination.id, watching)
  const ids = { sourceId: source.id, destinationId: destination.id }

  async function handlePreview() {
    setBusy(true)
    setError('')
    setDone(null)
    try {
      const res = await api.post('/platform/integrate/preview', ids)
      setPreview(res.data)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo calcular la vista previa')
    } finally {
      setBusy(false)
    }
  }

  async function handleIntegrate() {
    const ok = await confirm({
      title: `¿Integrar «${source.name}» dentro de «${destination.name}»?`,
      message: `Se agrega a la base de «${destination.name}»; «${source.name}» no cambia.`,
      confirmLabel: 'Integrar',
    })
    if (!ok) return
    setBusy(true)
    setError('')
    setDone(null)
    try {
      await api.post('/platform/integrate/start', ids)
      setPreview(null)
      setHidden(false)
      setWatching(true)
      await reload()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo integrar')
      await reload()
    } finally {
      setBusy(false)
    }
  }

  // Cerró la pantalla de la integración: si terminó bien, el resumen queda aquí abajo
  function closeJob() {
    if (job?.state === 'running') return setHidden(true)
    if (job?.state === 'done') {
      setDone({ source: job.source, destination: job.destination, ...job.summary })
      onIntegrated?.()
    }
    setWatching(false)
    setHidden(false)
    dismiss()
  }
  function retry() {
    setWatching(false)
    dismiss()
    handleIntegrate()
  }

  const summary = preview ?? done

  return (
    <>
      {confirmDialog}
      {/* Tapa la pantalla solo mientras integra (o si la arrancó aquí y terminó); un resultado de antes, como aviso */}
      {job && ((job.state === 'running' && !hidden) || (watching && job.state !== 'running')) && (
        <IntegrationProgress job={job} onClose={closeJob} onRetry={retry} />
      )}
      {job && job.state !== 'running' && !watching && <IntegrationProgress job={job} onClose={closeJob} onRetry={retry} inline />}
      {job?.state === 'running' && hidden && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-950">
          <span className="flex-1 min-w-0">
            Integrando «{job.source.name}» en «{job.destination.name}»: sigue en el servidor.
          </span>
          <button type="button" onClick={() => setHidden(false)} className="font-semibold text-blue-900 underline">
            Ver cómo va
          </button>
        </div>
      )}
      <div className="bg-white rounded-lg shadow p-4">
        <p className="text-sm text-gray-600 mb-3">
          {verifying ? 'Copia lo ya verificado' : 'Copia todos los coordinadores, líderes y afiliados'} de «{source.name}» dentro de «
          {destination.name}», en un Grupo nuevo llamado «{source.name}». Repetirla más adelante solo agrega lo nuevo.
        </p>
        <button
          onClick={handlePreview}
          disabled={busy || job?.state === 'running'}
          className="bg-purple-600 text-white text-sm px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {busy && !preview ? 'Calculando...' : 'Ver qué pasaría'}
        </button>
        {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mt-3">{error}</p>}
      </div>

      {summary && (
        <div className={`rounded-lg shadow p-4 ${done ? 'bg-green-50 border border-green-200' : 'bg-white'}`}>
          <p className="font-medium text-gray-800 mb-3">
            {done ? 'Listo: ' : 'Vista previa — todavía no se ha cambiado nada: '}«{summary.source.name}» dentro de «
            {summary.destination.name}»
          </p>
          <ul className="text-sm text-gray-700 space-y-1 mb-3">
            <li>
              <strong>{fmt(summary.newAffiliates)}</strong> afiliados {done ? 'entraron' : 'entran'} nuevos
            </li>
            <li>
              <strong>{fmt(summary.conflicts)}</strong> ya eran de otro líder en el destino: no se mueven (quedan como «Cruzado no
              ingresado»)
            </li>
            <li>
              <strong>{fmt(summary.sameLeaderAffiliates)}</strong> ya estaban con el mismo líder
            </li>
            <li>
              <strong>{fmt(summary.newLeaders)}</strong> líderes nuevos · <strong>{fmt(summary.keptLeaders)}</strong> ya existían (se quedan
              con su coordinador)
            </li>
            <li>
              <strong>{fmt(summary.newCoordinators)}</strong> coordinadores nuevos (en el grupo «{summary.source.name}») ·{' '}
              <strong>{fmt(summary.keptCoordinators)}</strong> ya existían (se quedan en su grupo)
            </li>
            <li>
              <strong>{fmt(summary.newPersons)}</strong> personas nuevas · a <strong>{fmt(summary.existingPersons)}</strong> que ya estaban
              solo se les rellenan los datos vacíos
            </li>
            {summary.skipped > 0 && (
              <li className="text-amber-700">
                <strong>{fmt(summary.skipped)}</strong> filas del origen sin su líder o coordinador se saltan
              </li>
            )}
            {summary.verification && (
              <li className="text-blue-900">
                Solo lo verificado. <strong>{fmt(summary.verification.waiting)}</strong> aprobados esperan a que se apruebe su líder o
                coordinador · <strong>{fmt(summary.verification.notVerified)}</strong> no pasan todavía (por verificar, devueltos o «No entra»)
              </li>
            )}
            {done ? (
              done.photos > 0 && (
                <li>
                  📷 Se están copiando <strong>{fmt(done.photos)}</strong> fotos de «{done.source.name}» (de quien aquí no tenía). Toma unos
                  minutos; si alguna no queda, integrar otra vez la completa.
                </li>
              )
            ) : (
              <li>📷 La foto de cada persona pasa también, a quien en el destino no tiene foto (si ya tiene, se deja la suya)</li>
            )}
          </ul>
          {preview && (
            <button
              onClick={handleIntegrate}
              disabled={busy || job?.state === 'running'}
              className="bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50"
            >
              {busy ? 'Empezando…' : 'Integrar'}
            </button>
          )}
        </div>
      )}
    </>
  )
}

// Una línea con la verificación de este origen y destino (se prende y se mira en Verificación)
function VerifyLine({ source, destination, onStatus, onOpenVerify }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let alive = true
    api
      .get('/platform/verify', { params: { source: source.id, destination: destination.id } })
      .then((res) => {
        if (!alive) return
        setData(res.data)
        onStatus?.(!!res.data.enabled)
      })
      .catch(() => alive && setData({ enabled: false, failed: true }))
    return () => {
      alive = false
    }
  }, [source.id, destination.id, onStatus])
  if (!data) return <p className="text-[14px] text-ink-2">Mirando si se está verificando…</p>
  const link = onOpenVerify && (
    <button type="button" onClick={onOpenVerify} className="min-h-9 text-[14px] font-semibold text-accent hover:underline whitespace-nowrap">
      {data.enabled ? 'Ver cómo va ›' : 'Ir a Verificación ›'}
    </button>
  )
  if (data.enabled)
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card-sm border border-ok/30 bg-ok/10 px-4 py-2.5">
        <p className="min-w-0 flex-[1_1_320px] text-[14px] text-ink">
          <strong>✓ Verificación prendida:</strong> pasa solo lo aprobado ({fmt(data.totals.ready)} listos para entrar, de {fmt(data.totals.total)}).
        </p>
        {link}
      </div>
    )
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card-sm border border-hairline bg-surface px-4 py-2.5">
      <p className="min-w-0 flex-[1_1_320px] text-[14px] text-ink-2">
        {data.otherDestination
          ? `«${source.name}» se está verificando para entrar a «${data.otherDestination.name}», no a esta: aquí pasaría todo, sin verificar.`
          : 'Sin verificación: pasa todo, verificado o no. Si quieres que la revisen antes, prende la verificación.'}
      </p>
      {link}
    </div>
  )
}

export default PlatformIntegrate
