import { personName } from './reportSort.js'
import { plural } from './plural.js'

// «No encontrados en censo»: los filtros por Coordinador y Líder, y las filas del
// Excel y del PDF (todo junto o una hoja/página por coordinador, con subtotal por líder).

export const NO_COORDINATOR = 'sin-coordinador'
export const NO_LEADER = 'sin-lider'

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' })

export const coordinatorKey = (a) => a.leader?.coordinatorCedula || a.leader?.coordinator?.personCedula || NO_COORDINATOR
export const leaderKey = (a) => a.leaderCedula || NO_LEADER
const coordinatorName = (a) => personName(a.leader?.coordinator?.person) || 'Sin coordinador'
const leaderName = (a) => personName(a.leader?.person) || 'Sin líder'
const notFoundCount = (n) => plural(n, 'no encontrado', 'no encontrados')

// Agrupa conservando el orden en que aparece cada uno en la lista ya ordenada
function groupBy(affiliates, keyOf) {
  const groups = new Map()
  for (const a of affiliates) {
    const key = keyOf(a)
    const list = groups.get(key)
    if (list) list.push(a)
    else groups.set(key, [a])
  }
  return groups
}

// [{ key, name, count }] de la A a la Z; «Sin coordinador» / «Sin líder» al final
function options(affiliates, keyOf, nameOf, noneKey) {
  return [...groupBy(affiliates, keyOf)]
    .map(([key, list]) => ({ key, name: nameOf(list[0]), count: list.length }))
    .sort((x, y) => (x.key === noneKey) - (y.key === noneKey) || collator.compare(x.name, y.name))
}

export const coordinatorOptions = (affiliates) => options(affiliates, coordinatorKey, coordinatorName, NO_COORDINATOR)
export const leaderOptions = (affiliates) => options(affiliates, leaderKey, leaderName, NO_LEADER)

// El texto de una opción del filtro: «MARÍA GÓMEZ (58)»
export const optionLabel = (o) => `${o.name} (${o.count.toLocaleString('es-CO')})`

// El filtro elegido, o '' si ya no está en la lista (cambió el grupo o el coordinador)
export const keepIfListed = (key, list) => (list.some((o) => o.key === key) ? key : '')

export function filterByPeople(affiliates, coordinator, leader) {
  return affiliates.filter((a) => (!coordinator || coordinatorKey(a) === coordinator) && (!leader || leaderKey(a) === leader))
}

// Las filas del Excel o del PDF, con su TOTAL al final.
// withCoordinator: las columnas del coordinador (sobran en su propia hoja).
// subtotals: los de cada líder juntos (en el orden de la lista) con su subtotal.
export function notFoundRows(
  affiliates,
  { nameHeader, byLastName = false, withCoordinator = true, subtotals = false, totalLabel = 'TOTAL' },
) {
  const blank = {
    '#': '',
    'CC Afiliado': '',
    [nameHeader]: '',
    Teléfono: '',
    'CC Líder': '',
    'Nombre Líder': '',
    ...(withCoordinator ? { 'CC Coordinador': '', 'Nombre Coordinador': '' } : {}),
  }
  const row = (a, n) => ({
    '#': n,
    'CC Afiliado': a.personCedula,
    [nameHeader]: personName(a.person, byLastName),
    Teléfono: a.person?.phone || '',
    'CC Líder': a.leaderCedula || '',
    'Nombre Líder': personName(a.leader?.person),
    ...(withCoordinator
      ? {
          'CC Coordinador': a.leader?.coordinatorCedula || a.leader?.coordinator?.personCedula || '',
          'Nombre Coordinador': personName(a.leader?.coordinator?.person),
        }
      : {}),
  })

  const byLeader = groupBy(affiliates, leaderKey)
  const rows = []
  let n = 0
  if (subtotals) {
    for (const list of byLeader.values()) {
      for (const a of list) rows.push(row(a, ++n))
      rows.push({ ...blank, [nameHeader]: `Subtotal ${leaderName(list[0])}: ${notFoundCount(list.length)}` })
    }
  } else {
    for (const a of affiliates) rows.push(row(a, ++n))
  }
  if (n > 0)
    rows.push({ ...blank, [nameHeader]: `${totalLabel}: ${notFoundCount(n)}`, 'Nombre Líder': plural(byLeader.size, 'líder', 'líderes') })
  return rows
}

// Una hoja de Excel (o una página del PDF) por coordinador, de la A a la Z
export function notFoundGroups(affiliates, rowOptions) {
  const byCoordinator = groupBy(affiliates, coordinatorKey)
  return coordinatorOptions(affiliates).map((o) => {
    const none = o.key === NO_COORDINATOR
    return {
      sheetName: none ? 'Sin coordinador' : `${o.name} ${o.key.slice(-4)}`,
      sectionTitle: none ? 'Sin coordinador' : `Coordinador: ${o.name} (CC ${o.key})`,
      rows: notFoundRows(byCoordinator.get(o.key), { ...rowOptions, withCoordinator: false, totalLabel: `TOTAL ${o.name}` }),
    }
  })
}
