import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import {
  buildIndex,
  withAffiliates,
  toggle,
  setSelected,
  selectionSummary,
  selectionCountText,
  selectionDetailText,
  placementBlocker,
  integrateBody,
  nodeKey,
} from '../utils/integrateSelection.js'
import IntegrateTreeStep from './IntegrateTreeStep.jsx'
import IntegratePlaceStep from './IntegratePlaceStep.jsx'
import IntegrateReviewStep from './IntegrateReviewStep.jsx'
import { BottomBar } from './platformShared.jsx'

const STEPS = ['A quién llevas', 'Dónde entra cada uno', 'Revisar y confirmar']

// Integrar específico ("Llevar gente a otra campaña"), en 3 pasos:
// 1. marcar en el árbol del origen a quién se lleva (una coordinadora se
//    lleva a toda su gente; se puede desmarcar a quien no),
// 2. decir dónde entra cada uno en el destino (sin preguntar el papel: entra
//    con el que tiene),
// 3. revisar (quien ya está con otro se decide uno por uno) y confirmar.
// La lógica de marcar está en utils/integrateSelection.js; las reglas del
// servidor, en backend-eve/src/platform/selected-integration.ts.
function PlatformIntegrateSelected({ source, destination, onIntegrated }) {
  const [tree, setTree] = useState(null)
  const [index, setIndex] = useState(null)
  const [structure, setStructure] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [explicit, setExplicit] = useState(() => new Map())
  const [expanded, setExpanded] = useState(() => new Set())
  const [loadingLeaders, setLoadingLeaders] = useState(() => new Set())
  const [focusKey, setFocusKey] = useState(null)
  const [targets, setTargets] = useState(() => new Map())
  const [bring, setBring] = useState(() => new Set())
  const [step, setStep] = useState(1)
  const [round, setRound] = useState(0) // "Llevar más gente": todo de nuevo, con los datos al día

  useEffect(() => {
    let alive = true
    api
      .get(`/platform/campaigns/${source.id}/tree`)
      .then((res) => {
        if (!alive) return
        setTree(res.data)
        setIndex(buildIndex(res.data))
        setExpanded(new Set(res.data.groups.map((g) => `g:${g.code}`)))
      })
      .catch(() => alive && setLoadError(`No se pudo cargar la gente de «${source.name}». Recarga la página.`))
    return () => {
      alive = false
    }
  }, [source.id, source.name, round])

  useEffect(() => {
    let alive = true
    api
      .get(`/platform/campaigns/${destination.id}/structure`)
      .then((res) => alive && setStructure(res.data))
      .catch(() => alive && setLoadError(`No se pudo cargar la estructura de «${destination.name}». Recarga la página.`))
    return () => {
      alive = false
    }
  }, [destination.id, destination.name, round])

  const summary = useMemo(() => (index ? selectionSummary(index, explicit) : null), [index, explicit])
  const newGroupCode = `INT-${source.id}`
  // Por defecto, cada coordinador entra en el grupo nuevo con el nombre del origen
  const effectiveTargets = useMemo(() => {
    const map = new Map(targets)
    for (const n of summary?.roots.coordinators ?? []) if (!map.has(n.key)) map.set(n.key, newGroupCode)
    return map
  }, [targets, summary, newGroupCode])

  async function loadAffiliates(leaderCedula) {
    const node = index?.nodes.get(nodeKey('leader', leaderCedula))
    if (!node || node.loaded || loadingLeaders.has(leaderCedula)) return
    setLoadingLeaders((prev) => new Set(prev).add(leaderCedula))
    try {
      const res = await api.get(`/platform/campaigns/${source.id}/leaders/${encodeURIComponent(leaderCedula)}/affiliates`)
      setIndex((idx) => withAffiliates(idx, leaderCedula, res.data))
    } catch {
      setLoadError('No se pudieron cargar los afiliados de ese líder. Intenta de nuevo.')
    } finally {
      setLoadingLeaders((prev) => {
        const next = new Set(prev)
        next.delete(leaderCedula)
        return next
      })
    }
  }

  function toggleExpand(key) {
    const opening = !expanded.has(key)
    setExpanded((prev) => {
      const next = new Set(prev)
      if (opening) next.add(key)
      else next.delete(key)
      return next
    })
    if (opening && key.startsWith('l:')) loadAffiliates(key.slice(2))
  }

  // Abrir el árbol en una persona del buscador
  function reveal(person) {
    const keys = []
    const coordinator = index.nodes.get(nodeKey('coordinator', person.coordinatorCedula))
    if (coordinator) keys.push(`g:${coordinator.group}`, coordinator.key)
    if (person.role === 'affiliate' && person.leaderCedula) {
      keys.push(nodeKey('leader', person.leaderCedula))
      loadAffiliates(person.leaderCedula)
    }
    setExpanded((prev) => new Set([...prev, ...keys]))
    setFocusKey(nodeKey(person.role, person.cedula))
  }

  // Cédulas pegadas, ya ubicadas por el servidor: quedan marcadas
  function markLocated(found) {
    let idx = index
    const byLeader = new Map()
    for (const f of found) {
      if (f.role !== 'affiliate') continue
      byLeader.set(f.leaderCedula, [...(byLeader.get(f.leaderCedula) ?? []), { cedula: f.cedula, name: f.name }])
    }
    for (const [leader, list] of byLeader) idx = withAffiliates(idx, leader, list, { complete: false })
    let sel = explicit
    let marked = 0
    for (const f of found) {
      const k = nodeKey(f.role, f.cedula)
      if (!idx.nodes.has(k)) continue
      sel = setSelected(idx, sel, k, true)
      marked++
    }
    setIndex(idx)
    setExplicit(sel)
    return marked
  }

  function startOver() {
    setExplicit(new Map())
    setTargets(new Map())
    setBring(new Set())
    setFocusKey(null)
    setStep(1)
    setTree(null)
    setIndex(null)
    setRound((r) => r + 1)
  }

  if (loadError && !index) return <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{loadError}</p>
  if (!tree || !index || !summary) return <p className="text-sm text-gray-500">Cargando la gente de «{source.name}»...</p>

  const blocker = placementBlocker(summary, effectiveTargets)
  const body = integrateBody({ sourceId: source.id, destinationId: destination.id, summary, targets: effectiveTargets, bring })

  return (
    <div className="space-y-4">
      <Stepper step={step} onGo={(n) => n < step && setStep(n)} />
      {loadError && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{loadError}</p>}

      {step === 1 && (
        <>
          <IntegrateTreeStep
            source={source}
            tree={tree}
            index={index}
            explicit={explicit}
            summary={summary}
            expanded={expanded}
            loadingLeaders={loadingLeaders}
            focusKey={focusKey}
            onToggle={(key) => {
              setExplicit((sel) => toggle(index, sel, key))
              setFocusKey(null)
            }}
            onToggleExpand={toggleExpand}
            onReveal={reveal}
            onMarkLocated={markLocated}
          />
          <BottomBar>
            <div className="min-w-0">
              <p className="font-semibold">{summary.empty ? 'Todavía no has marcado a nadie' : `Llevas ${selectionCountText(summary)}`}</p>
              {!summary.empty && <p className="text-xs text-gray-300 mt-0.5">{selectionDetailText(summary)}</p>}
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={summary.empty}
              className="bg-purple-600 text-white text-sm font-semibold px-4 py-2.5 rounded-lg hover:bg-purple-700 disabled:opacity-50 shrink-0"
            >
              Siguiente: dónde entra cada uno →
            </button>
          </BottomBar>
        </>
      )}

      {step === 2 && (
        <>
          <IntegratePlaceStep
            source={source}
            destination={destination}
            index={index}
            summary={summary}
            structure={structure}
            targets={effectiveTargets}
            newGroupCode={newGroupCode}
            onTarget={(keys, value) =>
              setTargets((prev) => {
                const next = new Map(prev)
                for (const k of keys) next.set(k, value)
                return next
              })
            }
          />
          <BottomBar>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="border border-gray-500 text-white text-sm px-4 py-2.5 rounded-lg hover:bg-gray-700 shrink-0"
            >
              ← Atrás
            </button>
            <p className="text-xs text-gray-300 basis-full sm:basis-auto sm:flex-1 min-w-0 order-first sm:order-none">
              {blocker ?? 'Todos tienen dónde entrar. Todavía no se ha cambiado nada.'}
            </p>
            <button
              type="button"
              onClick={() => setStep(3)}
              disabled={blocker !== null}
              className="bg-purple-600 text-white text-sm font-semibold px-4 py-2.5 rounded-lg hover:bg-purple-700 disabled:opacity-50 shrink-0"
            >
              Ver qué pasaría →
            </button>
          </BottomBar>
        </>
      )}

      {step === 3 && (
        <IntegrateReviewStep
          source={source}
          destination={destination}
          body={body}
          bring={bring}
          onBring={setBring}
          onBack={() => setStep(2)}
          onIntegrated={onIntegrated}
          onStartOver={startOver}
        />
      )}
    </div>
  )
}

function Stepper({ step, onGo }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Pasos">
      {STEPS.map((label, i) => {
        const n = i + 1
        const done = n < step
        const current = n === step
        return (
          <li key={label}>
            <button
              type="button"
              onClick={() => onGo(n)}
              disabled={!done}
              aria-current={current ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-full pl-1.5 pr-3.5 py-1.5 text-sm ${
                current ? 'bg-purple-600 text-white font-semibold' : 'bg-white border border-gray-200 text-gray-600'
              } ${done ? 'hover:border-purple-300' : ''}`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                  current ? 'bg-white text-purple-700' : done ? 'bg-green-100 text-green-700' : 'bg-gray-100'
                }`}
              >
                {done ? '✓' : n}
              </span>
              {label}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

export default PlatformIntegrateSelected
