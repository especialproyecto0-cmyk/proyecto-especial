import { SearchPick } from './platformShared.jsx'
import { coordinatorItems, leaderItems, groupItems } from '../utils/platformItems.js'
import { nodeKey } from '../utils/integrateSelection.js'

const fmt = (n) => n.toLocaleString('es-CO')

// Paso 2 de Integrar específico: dónde entra cada uno en el destino. No se
// pregunta el papel: cada uno entra con el que tiene en el origen y su gente
// lo sigue. Se puede elegir un coordinador o un líder que entra en esta
// misma integración (ej. un líder suelto debajo de la coordinadora que se trae).
function IntegratePlaceStep({ source, destination, index, summary, structure, targets, newGroupCode, onTarget }) {
  if (!structure) return <p className="text-sm text-gray-500">Cargando la estructura de «{destination.name}»...</p>

  const { roots } = summary
  const groupOptions = [
    ...(structure.groups.some((g) => g.code === newGroupCode)
      ? []
      : [{ value: newGroupCode, label: `Grupo nuevo «${source.name}»`, sub: 'Se crea al integrar' }]),
    ...groupItems(structure),
  ]
  const inDestination = new Set(structure.coordinators.map((c) => c.cedula))
  const coordinatorOptions = [
    ...roots.coordinators
      .filter((n) => !inDestination.has(n.cedula))
      .map((n) => ({ value: n.cedula, label: n.name, sub: 'Entra en esta integración' })),
    ...coordinatorItems(structure),
  ]
  const leadersInDestination = new Set(structure.leaders.map((l) => l.cedula))
  const incomingLeaders = [...summary.perLeader]
    .filter(([, v]) => v.selected)
    .map(([k]) => index.nodes.get(k))
    .filter((n) => !leadersInDestination.has(n.cedula))
  const leaderOptions = [
    ...incomingLeaders.map((n) => ({ value: n.cedula, label: n.name, sub: 'Entra en esta integración' })),
    ...leaderItems(structure),
  ]
  const nameOf = (key) => index.nodes.get(key)?.name ?? ''

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg shadow p-4">
        <p className="font-medium text-gray-800">¿Dónde entra cada uno en «{destination.name}»?</p>
        <p className="text-xs text-gray-500 mt-0.5">
          No tienes que decir si es líder o afiliado: cada uno entra con el papel que ya tiene en «{source.name}», y su gente lo sigue.
        </p>
      </div>

      {roots.coordinators.length > 0 && (
        <Section title={`Coordinadores (${roots.coordinators.length}) · ¿en qué grupo?`}>
          {roots.coordinators.length > 1 && (
            <ApplyAll label={`Poner a los ${roots.coordinators.length} en el grupo`}>
              <select
                aria-label="Grupo para todos los coordinadores"
                value=""
                onChange={(e) =>
                  e.target.value &&
                  onTarget(
                    roots.coordinators.map((n) => n.key),
                    e.target.value,
                  )
                }
                className="w-full border border-purple-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="">Elegir un grupo para todos…</option>
                {groupOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </ApplyAll>
          )}
          {roots.coordinators.map((n) => {
            const pc = summary.perCoordinator.get(n.key) ?? { leaders: 0, affiliates: 0 }
            const leadsOwn = summary.perLeader.get(nodeKey('leader', n.cedula))?.selected
            return (
              <Item
                key={n.key}
                name={n.name}
                detail={`Con ${fmt(pc.leaders)} ${pc.leaders === 1 ? 'líder' : 'líderes'}${leadsOwn ? ' (también es líder de su grupo)' : ''} y ${fmt(pc.affiliates)} afiliados. Sus líderes quedan con él, como en el origen.`}
              >
                <label className="block text-xs text-gray-600">
                  Entra en el grupo
                  <select
                    value={targets.get(n.key) ?? ''}
                    onChange={(e) => onTarget([n.key], e.target.value)}
                    className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    {groupOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </Item>
            )
          })}
        </Section>
      )}

      {roots.leaders.length > 0 && (
        <Section title={`Líderes que llevas sin su coordinador (${roots.leaders.length}) · ¿con qué coordinador?`}>
          {roots.leaders.length > 1 && (
            <ApplyAll label={`Poner a los ${roots.leaders.length} con el coordinador`}>
              <SearchPick
                onlyWhenTyping
                items={coordinatorOptions}
                value=""
                onChange={(v) =>
                  v &&
                  onTarget(
                    roots.leaders.map((n) => n.key),
                    v,
                  )
                }
                placeholder={`Buscar el coordinador de ${destination.name}...`}
                ariaLabel="Coordinador para todos los líderes"
              />
            </ApplyAll>
          )}
          {roots.leaders.map((n) => {
            const pl = summary.perLeader.get(n.key)
            return (
              <Item
                key={n.key}
                name={n.name}
                detail={`Con ${fmt(pl?.affiliates ?? 0)} afiliados. En «${source.name}» es líder de ${nameOf(n.parent)}.`}
              >
                <p className="text-xs text-gray-600 mb-1">Debajo del coordinador</p>
                <SearchPick
                  onlyWhenTyping
                  items={coordinatorOptions}
                  value={targets.get(n.key) ?? ''}
                  onChange={(v) => onTarget([n.key], v)}
                  placeholder={`Buscar el coordinador de ${destination.name}...`}
                  ariaLabel={`Coordinador de ${n.name}`}
                />
              </Item>
            )
          })}
        </Section>
      )}

      {roots.affiliates.length > 0 && (
        <Section title={`Afiliados sueltos (${roots.affiliates.length}) · ¿con qué líder?`}>
          {roots.affiliates.length > 1 && (
            <ApplyAll label={`Poner a los ${roots.affiliates.length} con el líder`}>
              <SearchPick
                onlyWhenTyping
                items={leaderOptions}
                value=""
                onChange={(v) =>
                  v &&
                  onTarget(
                    roots.affiliates.filter((n) => n.cedula !== v).map((n) => n.key),
                    v,
                  )
                }
                placeholder={`Buscar el líder de ${destination.name}...`}
                ariaLabel="Líder para todos los afiliados"
              />
            </ApplyAll>
          )}
          {roots.affiliates.map((n) => (
            <Item key={n.key} name={n.name} detail={`En «${source.name}» es afiliado de ${nameOf(n.parent)}.`}>
              <p className="text-xs text-gray-600 mb-1">Con el líder</p>
              <SearchPick
                onlyWhenTyping
                items={leaderOptions.filter((o) => o.value !== n.cedula)}
                value={targets.get(n.key) ?? ''}
                onChange={(v) => onTarget([n.key], v)}
                placeholder={`Buscar el líder de ${destination.name}...`}
                ariaLabel={`Líder de ${n.name}`}
              />
            </Item>
          ))}
        </Section>
      )}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="bg-white rounded-lg shadow overflow-hidden">
      <h3 className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase tracking-wide">
        {title}
      </h3>
      <div className="divide-y divide-gray-100">{children}</div>
    </section>
  )
}

function ApplyAll({ label, children }) {
  return (
    <div className="px-4 py-3 bg-purple-50 flex flex-col sm:flex-row sm:items-start gap-2">
      <p className="text-sm font-semibold text-purple-900 sm:w-56 sm:pt-2 shrink-0">{label}</p>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

function Item({ name, detail, children }) {
  return (
    <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-800">{name}</p>
        <p className="text-xs text-gray-600 mt-0.5">{detail}</p>
      </div>
      <div className="sm:w-80 shrink-0">{children}</div>
    </div>
  )
}

export default IntegratePlaceStep
