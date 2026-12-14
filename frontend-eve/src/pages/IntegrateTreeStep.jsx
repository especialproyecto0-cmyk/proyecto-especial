import { useState, useEffect } from 'react'
import api from '../api/axios.js'
import { isSelected, nodeKey } from '../utils/integrateSelection.js'
import { ROLE_LABEL, parseCedulaList } from '../utils/platformItems.js'
import { plural } from '../utils/plural.js'
import { titleCaseName } from '../utils/homeSummary.js'

const fmt = (n) => n.toLocaleString('es-CO')
const AFFILIATES_STEP = 100

// Paso 1 de Integrar específico: el árbol del origen con casillas. Marcar a
// una coordinadora se lleva a toda su gente; al abrirla se puede desmarcar a
// quien no. Los afiliados de un líder se cargan al abrirlo.
function IntegrateTreeStep({
  source,
  tree,
  index,
  explicit,
  summary,
  expanded,
  loadingLeaders,
  focusKey,
  onToggle,
  onToggleExpand,
  onReveal,
  onMarkLocated,
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasted, setPasted] = useState('')
  const [pasteMsg, setPasteMsg] = useState('')
  const [pasting, setPasting] = useState(false)
  const [limits, setLimits] = useState(() => new Map()) // líder -> cuántos afiliados se ven

  // Buscar en el origen mientras se escribe (con una pausa corta)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    const timer = setTimeout(() => {
      api
        .get(`/platform/campaigns/${source.id}/people`, { params: { q } })
        .then((res) => setResults(res.data))
        .catch(() => setResults([]))
    }, 300)
    return () => clearTimeout(timer)
  }, [query, source.id])

  // Llevar la vista a la persona elegida en el buscador (cuando ya se ve)
  useEffect(() => {
    if (!focusKey) return
    const el = document.querySelector(`[data-node="${CSS.escape(focusKey)}"]`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusKey, index])

  async function handlePaste() {
    const cedulas = parseCedulaList(pasted)
    if (cedulas.length === 0) return
    setPasting(true)
    setPasteMsg('')
    try {
      const res = await api.post(`/platform/campaigns/${source.id}/locate`, { cedulas })
      const marked = onMarkLocated(res.data.found)
      const missing = res.data.notFound.length
      setPasteMsg(
        `${fmt(marked)} ${marked === 1 ? 'marcada' : 'marcadas'}${missing ? ` · ${fmt(missing)} no ${missing === 1 ? 'está' : 'están'} en «${source.name}»: ${res.data.notFound.slice(0, 5).join(', ')}${missing > 5 ? '…' : ''}` : ''}`,
      )
      setPasted('')
    } catch {
      setPasteMsg('No se pudieron buscar esas cédulas. Intenta de nuevo.')
    } finally {
      setPasting(false)
    }
  }

  const sel = (k) => isSelected(index, explicit, k)
  const q = query.trim()

  return (
    <div className="bg-white rounded-lg shadow overflow-hidden">
      <div className="p-4 space-y-3 border-b border-gray-200">
        <div>
          <p className="font-medium text-gray-800">¿A quién llevas de «{source.name}»?</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Marca una coordinadora y se lleva a todos sus líderes —ella incluida si también es líder— con sus afiliados. Ábrela para
            desmarcar a quien no quieras.
          </p>
        </div>
        <div className="relative">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value.trim().length < 2) setResults([])
            }}
            placeholder="Buscar por nombre o cédula (abre el árbol en esa persona)"
            aria-label="Buscar en el origen"
            className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          {q.length >= 2 && results.length > 0 && (
            <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-72 overflow-y-auto divide-y divide-gray-100">
              {results.map((p) => (
                <button
                  key={p.cedula}
                  type="button"
                  onClick={() => {
                    onReveal(p)
                    setQuery('')
                    setResults([])
                  }}
                  className="w-full text-left px-3 py-2.5 text-sm hover:bg-purple-50"
                >
                  <span className="text-gray-800">{titleCaseName(p.name)}</span>{' '}
                  <span className="text-xs text-gray-500">
                    CC {p.cedula} · {p.role === 'affiliate' && p.leaderName ? `afiliado de ${titleCaseName(p.leaderName)}` : ROLE_LABEL[p.role]}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <button type="button" onClick={() => setPasteOpen((v) => !v)} className="text-xs text-purple-700 hover:underline">
            {pasteOpen ? '▾' : '▸'} O pegar una lista de cédulas
          </button>
          {pasteOpen && (
            <div className="mt-2 space-y-2">
              <textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={3}
                placeholder={'1234567\n7654321\n...'}
                aria-label="Cédulas pegadas"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
              <button
                type="button"
                onClick={handlePaste}
                disabled={pasting || parseCedulaList(pasted).length === 0}
                className="bg-purple-600 text-white text-sm px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
              >
                {pasting ? 'Buscando...' : 'Marcarlas'}
              </button>
            </div>
          )}
          {pasteMsg && <p className="text-xs text-gray-600 mt-1">{pasteMsg}</p>}
        </div>
      </div>

      {tree.groups.length === 0 && <p className="p-4 text-sm text-gray-500">«{source.name}» no tiene coordinadores todavía.</p>}

      {tree.groups.map((group) => {
        const gk = `g:${group.code}`
        const open = expanded.has(gk)
        const leaders = group.coordinators.reduce((n, c) => n + c.leaders.length, 0)
        return (
          <section key={gk}>
            <button
              type="button"
              onClick={() => onToggleExpand(gk)}
              aria-expanded={open}
              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 bg-gray-50 border-t border-gray-200 text-left"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-gray-600 uppercase tracking-wide">
                <Chevron open={open} />
                {group.name}
              </span>
              <span className="text-xs text-gray-500">
                {group.coordinators.length} {group.coordinators.length === 1 ? 'coordinador' : 'coordinadores'} · {fmt(leaders)}{' '}
                {leaders === 1 ? 'líder' : 'líderes'}
              </span>
            </button>
            {open &&
              group.coordinators.map((c) => {
                const ck = nodeKey('coordinator', c.cedula)
                const cOpen = expanded.has(ck)
                const cOn = sel(ck)
                const pc = summary.perCoordinator.get(ck)
                return (
                  <div key={ck}>
                    <Row
                      nodeId={ck}
                      level={0}
                      open={cOpen}
                      onExpand={c.leaders.length ? () => onToggleExpand(ck) : null}
                      checked={cOn}
                      onCheck={() => onToggle(ck)}
                      name={c.name}
                      badge="Coordinador"
                      strong
                      tinted={cOn}
                      focused={focusKey === ck}
                      info={coordinatorInfo(pc, cOn)}
                    />
                    {cOpen &&
                      c.leaders.map((l) => {
                        const lk = nodeKey('leader', l.cedula)
                        const lNode = index.nodes.get(lk)
                        const lOpen = expanded.has(lk)
                        const lOn = sel(lk)
                        const pl = summary.perLeader.get(lk)
                        const limit = limits.get(lk) ?? AFFILIATES_STEP
                        const children = lNode?.children ?? []
                        const visible = children.slice(0, limit)
                        if (focusKey?.startsWith('a:') && children.includes(focusKey) && !visible.includes(focusKey)) visible.push(focusKey)
                        return (
                          <div key={lk}>
                            <Row
                              nodeId={lk}
                              level={1}
                              open={lOpen}
                              onExpand={l.affiliates ? () => onToggleExpand(lk) : null}
                              checked={lOn}
                              onCheck={() => onToggle(lk)}
                              name={l.name}
                              badge={l.cedula === c.cedula ? 'Líder · es la misma persona' : 'Líder'}
                              focused={focusKey === lk}
                              info={leaderInfo(pl, lOn)}
                            />
                            {lOpen && loadingLeaders.has(l.cedula) && (
                              <p className="pl-24 pr-4 py-2 text-xs text-gray-500">Cargando afiliados...</p>
                            )}
                            {lOpen &&
                              visible.map((ak) => {
                                const a = index.nodes.get(ak)
                                const aOn = sel(ak)
                                return (
                                  <Row
                                    key={ak}
                                    nodeId={ak}
                                    level={2}
                                    checked={aOn}
                                    onCheck={() => onToggle(ak)}
                                    name={a.name}
                                    sub={`CC ${a.cedula}`}
                                    focused={focusKey === ak}
                                    muted={!aOn && lOn}
                                    info={!aOn && lOn ? { text: 'No se lleva' } : null}
                                  />
                                )
                              })}
                            {lOpen && children.length > limit && (
                              <div className="pl-24 pr-4 py-2 border-t border-gray-100">
                                <button
                                  type="button"
                                  onClick={() => setLimits((prev) => new Map(prev).set(lk, limit + AFFILIATES_STEP * 2))}
                                  className="text-sm text-purple-700 hover:underline"
                                >
                                  Ver más ({fmt(children.length - limit)} restantes)
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })}
                  </div>
                )
              })}
          </section>
        )
      })}
    </div>
  )
}

function coordinatorInfo(pc, on) {
  if (!pc) return { text: 'Sin líderes' }
  const leaders = (n) => plural(n, 'líder', 'líderes')
  const affiliates = (n) => plural(n, 'afiliado', 'afiliados')
  const all = `${leaders(pc.totalLeaders)} · ${affiliates(pc.totalAffiliates)}`
  if (on)
    return pc.leaders === pc.totalLeaders && pc.affiliates === pc.totalAffiliates
      ? { text: all }
      : { text: `${fmt(pc.leaders)} de ${leaders(pc.totalLeaders)} · ${fmt(pc.affiliates)} de ${affiliates(pc.totalAffiliates)}` }
  if (pc.leaders)
    return { text: `Llevas ${fmt(pc.leaders)} de sus ${leaders(pc.totalLeaders)}${pc.affiliates ? ` y ${affiliates(pc.affiliates)}` : ''}`, partial: true }
  // Solo afiliados sueltos: «Llevas 1 afiliado y ninguno de sus 3 líderes»
  if (pc.affiliates) return { text: `Llevas ${affiliates(pc.affiliates)} y ninguno de sus ${leaders(pc.totalLeaders)}`, partial: true }
  return { text: all }
}

function leaderInfo(pl, on) {
  if (!pl) return null
  const affiliates = (n) => plural(n, 'afiliado', 'afiliados')
  if (on) return { text: pl.affiliates === pl.total ? affiliates(pl.total) : `${fmt(pl.affiliates)} de ${affiliates(pl.total)}` }
  if (pl.affiliates) return { text: `Llevas ${fmt(pl.affiliates)} de ${affiliates(pl.total)}`, partial: true }
  return { text: affiliates(pl.total) }
}

const INDENT = ['pl-4', 'pl-12', 'pl-24']

function Row({ nodeId, level, open, onExpand, checked, onCheck, name, sub, badge, strong, tinted, focused, muted, info }) {
  const id = `chk-${nodeId}`
  return (
    <div
      data-node={nodeId}
      className={`flex items-center gap-2 pr-4 py-2 min-h-[44px] border-t ${level === 0 ? 'border-gray-200' : 'border-gray-100'} ${INDENT[level]} ${
        focused ? 'bg-yellow-50 ring-2 ring-inset ring-yellow-300' : tinted ? 'bg-purple-50' : muted ? 'bg-gray-50' : ''
      }`}
    >
      {onExpand ? (
        <button
          type="button"
          onClick={onExpand}
          aria-expanded={open}
          aria-label={`${open ? 'Cerrar' : 'Abrir'} a ${name}`}
          className="w-8 h-8 flex items-center justify-center text-gray-500 hover:text-purple-700 shrink-0"
        >
          <Chevron open={open} />
        </button>
      ) : (
        <span className="w-8 shrink-0" aria-hidden="true" />
      )}
      <input id={id} type="checkbox" checked={checked} onChange={onCheck} className="w-5 h-5 accent-purple-600 shrink-0" />
      <label htmlFor={id} className={`flex-1 min-w-0 cursor-pointer ${muted ? 'text-gray-500' : 'text-gray-800'}`}>
        <span className={`${strong ? 'font-semibold' : ''} text-sm`}>{name}</span>
        {badge && (
          <span
            className={`ml-2 text-xs rounded-full px-2 py-0.5 ${strong ? 'bg-purple-100 text-purple-800' : 'bg-gray-100 text-gray-600'}`}
          >
            {badge}
          </span>
        )}
        {sub && <span className="ml-2 text-xs text-gray-500">{sub}</span>}
        {info && (
          <span className={`block sm:hidden text-xs mt-0.5 ${info.partial ? 'text-purple-700' : 'text-gray-500'}`}>{info.text}</span>
        )}
      </label>
      {info && (
        <span className={`hidden sm:block text-xs whitespace-nowrap ${info.partial ? 'text-purple-700' : 'text-gray-500'}`}>
          {info.text}
        </span>
      )}
    </div>
  )
}

function Chevron({ open }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={open ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />
    </svg>
  )
}

export default IntegrateTreeStep
