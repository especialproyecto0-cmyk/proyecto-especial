// Listas largas al servidor de a partes, con avance (docs/contexto.md, punto 58). Generar o
// restablecer credenciales de miles de una vez tardaba minutos en un solo pedido y, si se
// cortaba la señal a mitad, se perdían todas las contraseñas. De a 100, cada parte tarda unos
// segundos, la pantalla dice cuántas van y, si algo falla, lo que ya salió se ve igual.
export const ACCOUNTS_PART = 100

// Parte la lista sin separar lo que va junto: keyOf da la llave (la misma cédula con dos roles
// va en la misma parte, porque el servidor le da una sola cuenta)
export function partsOf(items, size = ACCOUNTS_PART, keyOf = null) {
  const groups = new Map()
  items.forEach((item, i) => {
    const key = keyOf ? keyOf(item) : i
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  })
  const parts = []
  let current = []
  for (const group of groups.values()) {
    if (current.length > 0 && current.length + group.length > size) {
      parts.push(current)
      current = []
    }
    current.push(...group)
  }
  if (current.length > 0) parts.push(current)
  return parts
}

// Manda cada parte, una después de otra: send(parte, { n, of }) devuelve las filas de esa parte
// (con una sola parte, sin { n, of }). onProgress(van, total) después de cada una. Si una falla,
// para ahí: el error lleva lo que ya salió (error.done) y cuántas se mandaron (error.sent).
export async function sendInParts(parts, send, onProgress = () => {}) {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const rows = []
  let sent = 0
  onProgress(0, total)
  for (let i = 0; i < parts.length; i++) {
    try {
      const data = await send(parts[i], parts.length > 1 ? { n: i + 1, of: parts.length } : undefined)
      rows.push(...(Array.isArray(data) ? data : []))
    } catch (err) {
      if (err && typeof err === 'object') Object.assign(err, { done: rows, sent, total })
      throw err
    }
    sent += parts[i].length
    onProgress(sent, total)
  }
  return rows
}
