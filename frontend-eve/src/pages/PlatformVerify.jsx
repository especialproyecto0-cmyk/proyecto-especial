import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { titleCaseName } from '../utils/homeSummary.js'
import { foldText } from '../utils/affiliateSearch.js'

// Super Admin › Integrar › «Verificar antes de integrar» (ver backend
// campaign-verify/verify-rules.ts): prendido, a la campaña destino solo pasa
// lo que ya se verificó, persona por persona. Aquí se prende, se asigna quién
// verifica a cada coordinador del origen (digitadores con «Verificar» del
// destino) y se ve cómo va. Integrar sigue abajo, en «Toda la campaña».

const fmt = (n) => (n ?? 0).toLocaleString('es-CO')
const pct = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0)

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

  async function assign(coordinators, verifierUsername) {
    setError('')
    try {
      await api.patch('/platform/verify/assignments', { sourceId: source.id, coordinators, verifierUsername })
      await load()
      return true
    } catch (err) {
      setError(err.response?.data?.message || 'No se pudo asignar')
      return false
    }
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
          <Progress data={data} source={source} />
          <Coordinators data={data} destination={destination} onAssign={assign} />
          <Verifiers data={data} destination={destination} />
        </>
      )}
    </>
  )
}

function Progress({ data, source }) {
  const t = data.totals
  const decided = t.ok + t.unlisted + t.rejected
  const tiles = [
    ['entran', t.ok, 'bg-green-50 text-green-900'],
    ['entran, verificar después', t.unlisted, 'bg-amber-50 text-amber-900'],
    ['no entran', t.rejected, 'bg-red-50 text-red-900'],
    [`devueltos a «${source.name}» para corregir`, t.returned, 'bg-blue-50 text-blue-900'],
    ['por verificar', t.pending, 'bg-gray-100 text-gray-800'],
  ]
  const levels = data.levels.map(
    (l) => `${l.role === 'líder' ? 'líderes' : l.role === 'afiliado' ? 'afiliados' : 'coordinadores'} ${fmt(l.decided)} de ${fmt(l.total)}`,
  )
  return (
    <section aria-label="Cómo va la verificación" className="bg-white rounded-lg shadow p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-gray-800">Cómo va</p>
        {data.lastIntegratedAt && (
          <p className="text-xs text-gray-500">
            Ya entraron {fmt(t.integrated)} · la última vez el{' '}
            {new Date(data.lastIntegratedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}
          </p>
        )}
      </div>
      <p className="text-2xl font-bold text-gray-900">
        {fmt(decided)} <span className="text-base font-normal text-gray-500">de {fmt(t.total)} verificados</span>
      </p>
      <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden flex" role="img" aria-label={`${pct(decided, t.total)} % verificado`}>
        <span className="bg-green-600" style={{ width: `${pct(t.ok, t.total)}%` }} />
        <span className="bg-amber-500" style={{ width: `${pct(t.unlisted, t.total)}%` }} />
        <span className="bg-red-600" style={{ width: `${pct(t.rejected, t.total)}%` }} />
      </div>
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map(([label, value, tone]) => (
          <div key={label} className={`rounded-lg px-3 py-2 ${tone}`}>
            <p className="text-lg font-bold">{fmt(value)}</p>
            <p className="text-xs">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-gray-600">
        De arriba hacia abajo: {levels.join(' · ')}. Un afiliado no entra antes que su líder, ni un líder antes que su coordinador.
      </p>
      <p className="text-sm text-gray-800 bg-gray-50 rounded px-3 py-2">
        <strong>Listos para entrar ahora: {fmt(t.ready)}.</strong> Intégralos abajo, en «Toda la campaña»: entra solo lo verificado y nuevo,
        sin duplicar. Lo que salió «No entra» no pasa nunca.
      </p>
    </section>
  )
}

function Coordinators({ data, destination, onAssign }) {
  const [query, setQuery] = useState('')
  const [marked, setMarked] = useState(() => new Set())
  const [bulk, setBulk] = useState('')
  const q = foldText(query).trim()
  const list = data.coordinators.filter((c) => !q || foldText(c.name).includes(q) || c.cedula.includes(q))
  const noVerifier = data.coordinators.filter((c) => !c.verifierName).length
  const toggle = (cedula) =>
    setMarked((prev) => {
      const next = new Set(prev)
      if (next.has(cedula)) next.delete(cedula)
      else next.add(cedula)
      return next
    })

  async function assignMarked() {
    if (!bulk || marked.size === 0) return
    if (await onAssign([...marked], bulk === '-' ? null : bulk)) {
      setMarked(new Set())
      setBulk('')
    }
  }

  const options = (
    <>
      <option value="-">Sin verificador</option>
      {data.verifiers.map((v) => (
        <option key={v.username} value={v.username}>
          {titleCaseName(v.name)}
        </option>
      ))}
    </>
  )

  return (
    <section aria-label="Quién verifica a quién" className="bg-white rounded-lg shadow p-4 space-y-3">
      <div>
        <p className="font-medium text-gray-800">Quién verifica a quién</p>
        <p className="text-xs text-gray-500 mt-0.5">
          Cada coordinador de la campaña de origen, con el digitador de «{destination.name}» que lo verifica (a él, sus líderes y sus
          afiliados).
          {noVerifier > 0 && <span className="text-red-700"> {fmt(noVerifier)} todavía sin verificador.</span>}
        </p>
      </div>
      {data.verifiers.length === 0 && (
        <p className="text-sm text-amber-900 bg-amber-50 rounded px-3 py-2">
          En «{destination.name}» no hay digitadores con el permiso «Verificar». Dáselo a alguno en Cargas › Digitadores › Equipo y vuelve
          aquí.
        </p>
      )}
      <div className="flex flex-wrap gap-2 items-center">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar coordinador"
          aria-label="Buscar coordinador"
          className="flex-1 min-w-[180px] border border-gray-300 rounded px-3 py-2 text-sm"
        />
        {marked.size > 0 && (
          <>
            <span className="text-sm text-gray-700">{fmt(marked.size)} marcados:</span>
            <select
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              aria-label="Verificador para los marcados"
              className="border border-gray-300 rounded px-2 py-2 text-sm bg-white"
            >
              <option value="">Escoge…</option>
              {options}
            </select>
            <button
              type="button"
              onClick={assignMarked}
              disabled={!bulk}
              className="bg-purple-600 text-white text-sm px-3 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
            >
              Asignar
            </button>
          </>
        )}
      </div>
      <ul className="divide-y divide-gray-100">
        {list.map((c) => (
          <li key={c.cedula} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            <label className="flex items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="checkbox"
                checked={marked.has(c.cedula)}
                onChange={() => toggle(c.cedula)}
                className="w-4 h-4 accent-purple-600"
                aria-label={`Marcar a ${titleCaseName(c.name)}`}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-800">{titleCaseName(c.name)}</span>
                <span className="block text-xs text-gray-500">{fmt(c.total)} personas</span>
              </span>
            </label>
            <select
              value={c.verifierName ? c.verifier : '-'}
              onChange={(e) => onAssign([c.cedula], e.target.value === '-' ? null : e.target.value)}
              aria-label={`Verificador de ${titleCaseName(c.name)}`}
              className={`border rounded px-2 py-1.5 text-sm bg-white max-w-[220px] ${c.verifierName ? 'border-gray-300 text-gray-800' : 'border-red-300 text-red-700'}`}
            >
              {options}
            </select>
            <div className="w-full sm:w-48">
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-2 bg-green-600" style={{ width: `${pct(c.decided, c.total)}%` }} />
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                {fmt(c.decided)} de {fmt(c.total)}
                {c.returned > 0 && <span className="text-blue-800"> · {fmt(c.returned)} devueltos</span>}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-sm text-gray-500">Ningún coordinador con ese nombre.</p>}
    </section>
  )
}

function Verifiers({ data, destination }) {
  if (data.verifiers.length === 0) return null
  return (
    <section aria-label="Los verificadores" className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800">Los verificadores</p>
      <p className="text-xs text-gray-500 mt-0.5">
        Digitadores de «{destination.name}» con «Verificar»: lo de esta campaña, hoy y en total.
      </p>
      <ul className="mt-2 divide-y divide-gray-100">
        {data.verifiers.map((v) => (
          <li key={v.username} className="flex items-center gap-3 py-2 text-sm">
            <span className="flex-1 min-w-0 truncate text-gray-800">{titleCaseName(v.name)}</span>
            <span className="text-xs text-gray-500">{v.coordinators === 1 ? '1 coordinador' : `${fmt(v.coordinators)} coordinadores`}</span>
            <span className="text-gray-700 w-28 text-right">
              hoy <strong>{fmt(v.today)}</strong> · {fmt(v.total)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default PlatformVerify
