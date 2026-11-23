// Los afiliados de cada líder, agrupados una sola vez (punto 68). Antes varios informes buscaban, por
// cada líder, entre TODOS los afiliados: con la base grande, 3.000 líderes × 266 mil afiliados (unos
// 800 millones de pasos, y la pantalla pegada 15 s). Así es una pasada. Cada lista va en el mismo orden
// en que venían los afiliados, igual que con filter; no se cambian (las comparte quien las pida).
const EMPTY = Object.freeze([])

export function affiliatesByLeader(affiliates) {
  const byLeader = new Map()
  for (const a of affiliates) {
    const list = byLeader.get(a.leaderCedula)
    if (list) list.push(a)
    else byLeader.set(a.leaderCedula, [a])
  }
  return byLeader
}

export const affiliatesOf = (byLeader, leaderCedula) => byLeader.get(leaderCedula) ?? EMPTY
