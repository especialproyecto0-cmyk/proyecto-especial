import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import useShowMore from '../hooks/useShowMore.js'
import { ShowMoreButton } from './ListControls.jsx'
import { ResponsibleUser, SearchPick } from './platformShared.jsx'
import { ROLE_LABEL, campaignOptionLabel, compareBlocker, coordinatorItems, leaderItems } from '../utils/platformItems.js'
import PlatformListCross from './PlatformListCross.jsx'

const pct = (part, total) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0)
const fmt = (n) => n.toLocaleString('es-CO')
const EMPTY_SIDE = { campaignId: '', kind: 'campaign', cedula: '' }

// Cómo está una persona en una campaña: "Afiliado · líder X · coord. Y · grupo Z".
function roleText(role, leader, coordinator, group) {
  return [ROLE_LABEL[role] ?? role, leader && `líder ${leader}`, coordinator && `coord. ${coordinator}`, group && `grupo ${group}`]
    .filter(Boolean)
    .join(' · ')
}

function scopeText(side) {
  if (side.scope.kind === 'campaign') return side.name
  return `${side.scope.kind === 'coordinator' ? 'coord.' : 'líder'} ${side.scope.name} (${side.name})`
}

// Super Admin: cuánta gente tienen en común dos campañas (ej. el Edil Carlos
// contra la Edil Luisa) y quiénes son — completas, o por partes: un
// coordinador o un líder de cada lado. Arriba, el traslape de todas contra todas.
// La otra forma de cruzar, «Con una lista de cédulas», está en PlatformListCross.
function PlatformCompare() {
  const [mode, setMode] = useState('campaigns') // 'campaigns' | 'list'
  const [matrix, setMatrix] = useState(null)
  // «Con una lista» solo necesita las campañas (con cuántas personas tiene
  // cada una): no espera la tabla de traslape
  const [campaignList, setCampaignList] = useState(null)
  const [sideA, setSideA] = useState(EMPTY_SIDE)
  const [sideB, setSideB] = useState(EMPTY_SIDE)
  const [structures, setStructures] = useState({})
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  // Cada pestaña carga lo suyo la primera vez que se abre
  useEffect(() => {
    if (mode !== 'campaigns' || matrix) return
    api
      .get('/platform/compare/matrix')
      .then((res) => setMatrix(res.data))
      .catch(() => setError('No se pudo cargar el traslape entre campañas'))
  }, [mode, matrix])

  useEffect(() => {
    if (mode !== 'list' || campaignList || matrix) return
    api
      .get('/platform/compare/campaigns')
      .then((res) => setCampaignList(res.data))
      .catch(() => setError('No se pudieron cargar las campañas'))
  }, [mode, campaignList, matrix])

  // La estructura (coordinadores y líderes) de una campaña, una sola vez.
  function needStructure(campaignId) {
    if (!campaignId || structures[campaignId]) return
    setStructures((s) => ({ ...s, [campaignId]: { loading: true } }))
    api
      .get(`/platform/campaigns/${campaignId}/structure`)
      .then((res) => setStructures((s) => ({ ...s, [campaignId]: res.data })))
      .catch(() => {
        setStructures((s) => ({ ...s, [campaignId]: undefined }))
        setError('No se pudo cargar la estructura de la campaña')
      })
  }

  function updateSide(side, setter) {
    return (patch) => {
      const next = { ...side, ...patch }
      setter(next)
      if (next.kind !== 'campaign') needStructure(next.campaignId)
      setResult(null)
    }
  }

  const scopeParam = (side) => (side.kind === 'campaign' ? undefined : `${side.kind}:${side.cedula}`)
  const blocker = compareBlocker(sideA, sideB)

  async function handleCompare() {
    setLoading(true)
    setError('')
    setResult(null)
    setSearch('')
    try {
      const res = await api.get('/platform/compare', {
        params: { a: sideA.campaignId, b: sideB.campaignId, scopeA: scopeParam(sideA), scopeB: scopeParam(sideB) },
      })
      setResult(res.data)
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo cruzar')
    } finally {
      setLoading(false)
    }
  }

  async function handleExport() {
    const { exportToExcel, todayStamp } = await import('../utils/reportUtils.js')
    const [a, b] = [result.a.name, result.b.name]
    const rows = result.rows.map((r) => ({
      Cédula: r.cedula,
      [`Nombre en ${a}`]: r.nameA ?? '',
      [`Rol en ${a}`]: ROLE_LABEL[r.roleA] ?? '',
      [`Líder en ${a}`]: r.leaderA ?? '',
      [`Coordinador en ${a}`]: r.coordinatorA ?? '',
      [`Grupo en ${a}`]: r.groupA ?? '',
      [`Nombre en ${b}`]: r.nameB ?? '',
      [`Rol en ${b}`]: ROLE_LABEL[r.roleB] ?? '',
      [`Líder en ${b}`]: r.leaderB ?? '',
      [`Coordinador en ${b}`]: r.coordinatorB ?? '',
      [`Grupo en ${b}`]: r.groupB ?? '',
      'Puesto de votación': r.votingPlace ?? '',
      Mesa: r.votingTable ?? '',
    }))
    const part = (side) => (side.scope.kind === 'campaign' ? side.name : `${side.name}_${side.scope.name}`)
    // Sin tildes ni ñ: con "Campaña" en el nombre, el navegador lo bajaba como "download".
    const filename = `cruce_${part(result.a)}_vs_${part(result.b)}_${todayStamp()}.xlsx`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_')
    exportToExcel(rows, 'Coincidencias', filename)
  }

  const q = search.trim().toLowerCase()
  const filtered = !result
    ? []
    : q
      ? result.rows.filter(
          (r) => r.cedula.includes(q) || (r.nameA ?? '').toLowerCase().includes(q) || (r.nameB ?? '').toLowerCase().includes(q),
        )
      : result.rows
  const resultKey = result ? `${result.a.id}|${result.a.scope.cedula}|${result.b.id}|${result.b.scope.cedula}|${q}` : ''
  const { visible, remaining, showMore } = useShowMore(filtered, resultKey, 30)

  const campaigns = matrix?.campaigns ?? []
  const byId = new Map(campaigns.map((c) => [String(c.id), c]))
  const sharedOf = (x, y) => matrix?.pairs.find((p) => (p.a === x && p.b === y) || (p.a === y && p.b === x))?.shared ?? 0

  const modes = (
    <div role="tablist" aria-label="Cómo cruzar" className="inline-flex rounded-full bg-gray-100 p-1">
      {[
        ['campaigns', 'Entre campañas', 'Entre campañas'],
        ['list', 'Con una lista de cédulas', 'Con una lista'],
      ].map(([id, label, short]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={mode === id}
          aria-label={label}
          onClick={() => setMode(id)}
          className={`h-8 px-4 rounded-full text-sm font-medium whitespace-nowrap ${mode === id ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-800'}`}
        >
          <span className="sm:hidden">{short}</span>
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  )

  if (mode === 'list')
    return (
      <div className="space-y-4">
        {modes}
        {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}
        {matrix || campaignList ? (
          <PlatformListCross campaigns={matrix?.campaigns ?? campaignList} />
        ) : (
          !error && <p className="text-sm text-gray-500">Cargando campañas…</p>
        )}
      </div>
    )

  return (
    <div className="space-y-4">
      {modes}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}

      {campaigns.length > 1 && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="font-medium text-gray-800 mb-1">Traslape entre campañas</p>
          <p className="text-xs text-gray-500 mb-3">
            Cuántas personas (coordinadores, líderes y afiliados) tiene cada campaña en común con las demás.
          </p>
          <div className="overflow-x-auto">
            <table className="text-sm min-w-full">
              <thead>
                <tr>
                  <th className="text-left font-medium text-gray-500 px-2 py-1"></th>
                  {campaigns.map((c) => (
                    <th key={c.id} className="font-medium text-gray-600 px-2 py-1 whitespace-nowrap text-right align-bottom">
                      {c.name}
                      <ResponsibleUser campaign={c} className="block" />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {campaigns.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100">
                    <th className="text-left font-medium text-gray-700 px-2 py-1 whitespace-nowrap">
                      {row.name} <span className="text-gray-400 font-normal">({fmt(row.total)})</span>
                      <ResponsibleUser campaign={row} className="block" />
                    </th>
                    {campaigns.map((col) => (
                      <td key={col.id} className="px-2 py-1 text-right tabular-nums">
                        {row.id === col.id ? <span className="text-gray-300">—</span> : fmt(sharedOf(row.id, col.id))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800 mb-1">Cruzar</p>
        <p className="text-xs text-gray-500 mb-3">
          Quiénes están en los dos lados, con su papel en cada campaña. Cada lado puede ser la campaña completa, un coordinador (con sus
          líderes y los afiliados de ellos) o un líder (con sus afiliados). Ninguna campaña ve esto.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-start">
          <SideChooser
            label="Lado A"
            side={sideA}
            onChange={updateSide(sideA, setSideA)}
            campaigns={campaigns}
            structure={structures[sideA.campaignId]}
          />
          <span className="text-sm text-gray-400 text-center md:pt-8">contra</span>
          <SideChooser
            label="Lado B"
            side={sideB}
            onChange={updateSide(sideB, setSideB)}
            campaigns={campaigns}
            structure={structures[sideB.campaignId]}
          />
        </div>
        <button
          onClick={handleCompare}
          disabled={loading || blocker !== null}
          className="mt-3 w-full sm:w-auto bg-purple-600 text-white text-sm px-6 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
        >
          {loading ? 'Cruzando...' : 'Cruzar'}
        </button>
        {blocker && <p className="text-xs text-gray-500 mt-2">{blocker}</p>}
      </div>

      {result && (
        <div className="bg-white rounded-lg shadow p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="rounded-lg border border-gray-100 p-3 text-center">
              <p className="text-2xl font-bold text-purple-700">{fmt(result.shared)}</p>
              <p className="text-xs text-gray-500">en los dos lados</p>
            </div>
            {[result.a, result.b].map((side) => (
              <div key={side.id} className="rounded-lg border border-gray-100 p-3 text-center">
                <p className="text-2xl font-bold text-gray-800">{pct(result.shared, side.total)}%</p>
                <p className="text-xs text-gray-500">
                  de {scopeText(side)} ({fmt(side.total)})
                </p>
                <ResponsibleUser campaign={byId.get(String(side.id))} />
              </div>
            ))}
          </div>

          {result.shared > 0 && (
            <>
              <div className="flex flex-col sm:flex-row gap-2 mb-3">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por cédula o nombre..."
                  className="sm:flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
                <button onClick={handleExport} className="bg-green-600 text-white text-sm px-4 py-2 rounded hover:bg-green-700">
                  Ver Excel
                </button>
              </div>
              <div className="space-y-2">
                {visible.map((r) => (
                  <div key={r.cedula} className="border border-gray-100 rounded p-3 text-sm">
                    <p className="font-medium text-gray-800">
                      {r.nameA ?? r.nameB} <span className="text-gray-400 font-normal">CC {r.cedula}</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 mt-1 text-xs text-gray-600">
                      <p>
                        <span className="text-gray-400">{result.a.name}:</span> {roleText(r.roleA, r.leaderA, r.coordinatorA, r.groupA)}
                      </p>
                      <p>
                        <span className="text-gray-400">{result.b.name}:</span> {roleText(r.roleB, r.leaderB, r.coordinatorB, r.groupB)}
                      </p>
                    </div>
                    {r.votingPlace && (
                      <p className="text-xs text-gray-400 mt-1">
                        {r.votingPlace}
                        {r.votingTable ? `, mesa ${r.votingTable}` : ''}
                      </p>
                    )}
                  </div>
                ))}
                {filtered.length === 0 && <p className="text-sm text-gray-400">Nadie coincide con esa búsqueda.</p>}
              </div>
              <ShowMoreButton remaining={remaining} onClick={showMore} />
            </>
          )}
          {result.shared === 0 && <p className="text-sm text-gray-500">No hay nadie en común entre estos dos lados.</p>}
        </div>
      )}
    </div>
  )
}

// Un lado del cruce: la campaña y qué parte de ella.
function SideChooser({ label, side, onChange, campaigns, structure }) {
  const selectClass =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  const items = side.kind === 'coordinator' ? coordinatorItems(structure) : leaderItems(structure)
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <select
        value={side.campaignId}
        onChange={(e) => onChange({ campaignId: e.target.value, cedula: '' })}
        className={selectClass}
        aria-label={`Campaña del ${label}`}
      >
        <option value="">Campaña...</option>
        {campaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {campaignOptionLabel(c)}
          </option>
        ))}
      </select>
      {side.campaignId && (
        <select
          value={side.kind}
          onChange={(e) => onChange({ kind: e.target.value, cedula: '' })}
          className={selectClass}
          aria-label={`Parte del ${label}`}
        >
          <option value="campaign">Toda la campaña</option>
          <option value="coordinator">Un coordinador (con sus líderes y afiliados)</option>
          <option value="leader">Un líder (con sus afiliados)</option>
        </select>
      )}
      {side.campaignId &&
        side.kind !== 'campaign' &&
        (!structure || structure.loading ? (
          <p className="text-xs text-gray-400">Cargando...</p>
        ) : (
          <SearchPick
            items={items}
            value={side.cedula}
            onChange={(cedula) => onChange({ cedula })}
            placeholder={side.kind === 'coordinator' ? 'Buscar coordinador por nombre o cédula...' : 'Buscar líder por nombre o cédula...'}
            ariaLabel={`${side.kind === 'coordinator' ? 'Coordinador' : 'Líder'} del ${label}`}
          />
        ))}
    </div>
  )
}

export default PlatformCompare
