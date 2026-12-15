// Rutas en la URL (después del #) — sin librería de router: la app ya decide
// qué pantalla pintar con estado propio, esto solo la refleja en la URL para
// que "Atrás" del navegador funcione, recargar no te saque de donde estabas,
// y se pueda mandar el link de una pantalla (o de una ficha) a otra persona.
//
// Forma: #/organizacion/lideres?coordinador=123&ficha=1001,2001
//   path  → ['organizacion', 'lideres']
//   query → { coordinador: '123', ficha: '1001,2001' }

export function parseHash(hash) {
  const raw = (hash || '').replace(/^#/, '')
  const [pathPart, queryPart = ''] = raw.split('?')
  const path = pathPart.split('/').filter(Boolean).map(safeDecode)
  const query = {}
  for (const pair of queryPart.split('&')) {
    if (!pair) continue
    const [key, value = ''] = pair.split('=')
    if (key) query[safeDecode(key)] = safeDecode(value)
  }
  return { path, query }
}

export function formatHash({ path = [], query = {} }) {
  const pathPart = path.filter(Boolean).map(encodeURIComponent).join('/')
  const queryPart = Object.entries(query)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return `#/${pathPart}${queryPart ? `?${queryPart}` : ''}`
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// Las cédulas de la ficha abierta (en cascada) viajan juntas en ?ficha=a,b,c. Cada una es un solo tramo de la
// dirección al servidor: lo que traiga '/', '\\', '?', '#' o sea '.' o '..' no es una cédula y se descarta (un enlace
// armado así hacía pedir otra cosa a nombre de quien lo abría, hallazgo n.º 117).
export function parseFichaStack(value) {
  return (value || '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== '.' && c !== '..' && !/[/\\?#]/.test(c))
}

// Pantallas del menú: id interno ↔ palabra en la URL (en español, la ve el usuario).
export const ITEM_SLUGS = {
  home: 'inicio',
  notebook: 'libreta',
  visorNotebook: 'libreta-visor',
  review: 'fotos',
  organization: 'organizacion',
  search: 'buscar',
  credentials: 'credenciales',
  reports: 'informes',
  graphs: 'graficas',
  census: 'censo',
  externalCross: 'comparar',
  verifyReturns: 'verificacion',
  verifyCampaign: 'verificar-campana',
  affiliateReturns: 'afiliados-eliminados',
  visorContacts: 'del-visor',
  pedagogy: 'pedagogia',
  activities: 'actividades',
  calls: 'llamadas',
  map: 'mapa',
  transport: 'transporte',
  uploads: 'cargas',
  digitizers: 'digitadores',
  settings: 'configuracion',
  history: 'historial',
}

export const SUB_SLUGS = {
  organization: { groups: 'grupos', coordinators: 'coordinadores', leaders: 'lideres', affiliates: 'afiliados' },
  uploads: { excel: 'excel', manual: 'manual', photos: 'fotos', export: 'exportar' },
  pedagogy: { leaders: 'lideres', affiliates: 'afiliados' },
  transport: { points: 'puntos', coordinators: 'por-coordinador', trusted: 'recomendados', day: 'el-dia', distance: 'distancia', places: 'puestos' },
}

// URLs de antes de juntar las dos Pedagogías en una sola opción del menú —
// un link guardado o compartido sigue llevando al mismo lugar.
const LEGACY_PATHS = {
  // «Por corregir» ahora es «Verificación» (con Por corregir adentro)
  'por-corregir': { item: 'verifyReturns' },
  'pedagogia-lideres': { item: 'pedagogy', sub: 'leaders' },
  'pedagogia-afiliados': { item: 'pedagogy', sub: 'affiliates' },
  // Digitadores era una pestaña de Cargas y exportes; ahora es una opción del menú
  'cargas/digitadores': { item: 'digitizers' },
  // «Carros de confianza» ahora es «Carros recomendados» (punto 65)
  'transporte/confianza': { item: 'transport', sub: 'trusted' },
  // «Volvieron a entrar» ahora es «Afiliados eliminados» (punto 77)
  'volvieron-a-entrar': { item: 'affiliateReturns' },
}

const invert = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [v, k]))
const ITEM_BY_SLUG = invert(ITEM_SLUGS)
const SUB_BY_SLUG = Object.fromEntries(Object.entries(SUB_SLUGS).map(([item, subs]) => [item, invert(subs)]))

// De la URL a la pantalla: { item, sub } — null en lo que no se reconozca, y
// el que llama decide la pantalla por defecto (depende del rol).
export function screenFromPath(path) {
  const legacy = LEGACY_PATHS[path.slice(0, 2).join('/')] ?? LEGACY_PATHS[path[0]]
  if (legacy) return legacy
  const item = ITEM_BY_SLUG[path[0]] ?? null
  const sub = item && SUB_BY_SLUG[item] ? (SUB_BY_SLUG[item][path[1]] ?? null) : null
  return { item, sub }
}

export function pathForScreen(item, sub) {
  const path = [ITEM_SLUGS[item] ?? item]
  if (sub && SUB_SLUGS[item]?.[sub]) path.push(SUB_SLUGS[item][sub])
  return path
}

// Pestañas internas de una pantalla en la URL (ej. ?vista=marcados): slugs es
// { idInterno: 'palabra-en-la-url' }. Lo que no se reconozca → la de por defecto.
export function tabFromQuery(value, slugs, defaultId) {
  const found = Object.entries(slugs).find(([, slug]) => slug === value)
  return found ? found[0] : defaultId
}
