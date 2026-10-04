import { useState, useEffect } from 'react'
import api from '../api/axios.js'

const fmt = (n) => n.toLocaleString('es-CO')

// Super Admin: copiar la estructura de una campaña (ej. un Edil) dentro de
// otra (ej. su Concejal). Primero una vista previa — no escribe nada — y
// luego, si se confirma, la integración de verdad. Es una copia: el origen
// sigue igual y se puede repetir más adelante (solo entra lo nuevo).
function PlatformIntegrate({ onIntegrated }) {
  const [campaigns, setCampaigns] = useState([])
  const [sourceId, setSourceId] = useState('')
  const [destinationId, setDestinationId] = useState('')
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get('/platform/campaigns')
      .then((res) => setCampaigns(res.data))
      .catch(() => setError('No se pudieron cargar las campañas'))
  }, [])

  function choose(setter) {
    return (e) => {
      setter(e.target.value)
      setPreview(null)
      setDone(null)
    }
  }

  async function handlePreview() {
    setBusy(true)
    setError('')
    setDone(null)
    try {
      const res = await api.post('/platform/integrate/preview', { sourceId: Number(sourceId), destinationId: Number(destinationId) })
      setPreview(res.data)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo calcular la vista previa')
    } finally {
      setBusy(false)
    }
  }

  async function handleIntegrate() {
    if (
      !window.confirm(
        `¿Integrar «${preview.source.name}» dentro de «${preview.destination.name}»? Se agrega a la base de «${preview.destination.name}»; «${preview.source.name}» no cambia.`,
      )
    )
      return
    setBusy(true)
    setError('')
    try {
      const res = await api.post('/platform/integrate', { sourceId: Number(sourceId), destinationId: Number(destinationId) })
      setDone(res.data)
      setPreview(null)
      onIntegrated?.()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo integrar')
    } finally {
      setBusy(false)
    }
  }

  const selectClass =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  const summary = preview ?? done

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Integrar una campaña en otra</p>
        <p className="text-xs text-gray-500 mb-3">
          Copia los coordinadores, líderes y afiliados del origen dentro del destino, como un Grupo nuevo con el nombre del origen. Lo que
          el destino ya tiene no se mueve: si un afiliado ya es de otro líder, gana quien lo tenía primero y queda en el reporte de Cruces.
          De las personas que ya existen solo se rellenan los datos vacíos. Fotos, pedagogía, llamadas y usuarios no se copian.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-center mb-3">
          <select value={sourceId} onChange={choose(setSourceId)} className={selectClass} aria-label="Origen">
            <option value="">Origen (de dónde sale)...</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({fmt(c.affiliates)} afiliados)
              </option>
            ))}
          </select>
          <span className="text-sm text-gray-400 text-center">dentro de</span>
          <select value={destinationId} onChange={choose(setDestinationId)} className={selectClass} aria-label="Destino">
            <option value="">Destino (a dónde entra)...</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({fmt(c.affiliates)} afiliados)
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={handlePreview}
          disabled={!sourceId || !destinationId || sourceId === destinationId || busy}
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
          </ul>
          {preview && (
            <button
              onClick={handleIntegrate}
              disabled={busy}
              className="bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700 disabled:opacity-50"
            >
              {busy ? 'Integrando...' : 'Integrar'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default PlatformIntegrate
