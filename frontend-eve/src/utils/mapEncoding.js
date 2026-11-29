// Cómo se traduce un puesto de votación a un círculo en el mapa.
//
// Son funciones puras, separadas de MapPlanner para poder razonarlas de a una.
// Dos canales, dos variables: el TAMAÑO dice cuánta gente vota ahí, y el COLOR
// dice qué tan prioritario es. Cubierto y "ubicación aproximada" van en el borde,
// no en el relleno, para no pelear por el mismo canal.

// --- Tamaño -----------------------------------------------------------------

// Radio en píxeles, con tope. La fórmula anterior era `8 + 3 * sqrt(count)` sin
// límite: con 1.216 afiliados daba un radio de 113 px — 225 px de diámetro, que
// en un mapa de 420 px de alto tapa a los otros 158 puestos. Y como CircleMarker
// mide en píxeles, ese tamaño no cambia al alejar: el desorden era permanente.
export const R_MIN = 7
export const R_MAX = 26

export function radiusFor(count, maxCount) {
  if (!maxCount || maxCount <= 0) return R_MIN
  // Raíz cuadrada para que el ÁREA sea proporcional a la cantidad, que es como
  // el ojo compara círculos; normalizada al mayor visible para que la escala se
  // reajuste sola cuando se filtra por coordinador o líder.
  const t = Math.sqrt(Math.min(count, maxCount) / maxCount)
  return R_MIN + (R_MAX - R_MIN) * t
}

// --- Color por prioridad ----------------------------------------------------

// Escala "de calor": rojo, naranja y amarillo. Antes eran tres morados (oscuro,
// medio, claro) que sobre el mapa casi no se distinguían. Ahora cambian el tono
// Y la claridad, así que se separan aun para quien no distingue bien los
// colores, y lo que pide atención (Alta) es lo que más resalta.
export const TIER = {
  alta:  { color: '#d62828', label: 'Alta',  hint: 'concentran la mitad de los afiliados' },
  media: { color: '#f77f00', label: 'Media', hint: 'hasta el 80 % acumulado' },
  baja:  { color: '#fcbf49', label: 'Baja',  hint: 'el resto' },
}

// Clasifica cada puesto por dónde cae en la concentración acumulada, no por su
// cantidad suelta. Es información que el tamaño no da: un puesto de 300 afiliados
// puede ser prioritario o no según cómo esté repartido el resto.
export function priorityTiers(places) {
  const sorted = [...places].sort((a, b) => b.count - a.count)
  const total = sorted.reduce((sum, p) => sum + p.count, 0)
  const tiers = new Map()
  let acc = 0
  for (const place of sorted) {
    acc += place.count
    const share = total ? acc / total : 1
    tiers.set(place.key, share <= 0.5 ? 'alta' : share <= 0.8 ? 'media' : 'baja')
  }
  return tiers
}

// --- Color por avance de fotos ----------------------------------------------

// Avance (fotos aprobadas o subidas): semáforo, como el resto de la app —
// verde = va bien, ámbar = a medias, rojo = atrasado. El rojo es el que más
// resalta, que es justo el puesto donde hay que meterle.
export const PROGRESS_COLOR = { alta: '#2b9348', media: '#f2a900', baja: '#d62828' }

// Nivel según el porcentaje de fotos aprobadas del puesto.
export function photoTier(place) {
  if (!place.count) return 'baja'
  const share = place.approved / place.count
  if (share >= 0.66) return 'alta'
  if (share >= 0.33) return 'media'
  return 'baja'
}

export const PHOTO_TIER_LABEL = {
  alta:  { label: '66-100 %', hint: 'fotos aprobadas' },
  media: { label: '33-65 %',  hint: 'fotos aprobadas' },
  baja:  { label: '0-32 %',   hint: 'fotos aprobadas' },
}

// --- Color por avance de SUBIDA (distinto de "aprobadas": cuenta también las
// que están por revisar o fueron rechazadas — mide qué tanto han subido los
// líderes, no qué tanto ya se revisó) --------------------------------------
export function uploadedTier(place) {
  if (!place.count) return 'baja'
  const share = place.uploaded / place.count
  if (share >= 0.66) return 'alta'
  if (share >= 0.33) return 'media'
  return 'baja'
}

export const UPLOADED_TIER_LABEL = {
  alta:  { label: '66-100 %', hint: 'fotos ya subidas' },
  media: { label: '33-65 %',  hint: 'fotos ya subidas' },
  baja:  { label: '0-32 %',   hint: 'fotos ya subidas' },
}

// --- Color por actividad reciente --------------------------------------------
// "Caliente" = varias fotos en los últimos 30 min; "tibia" = alguna; "fría" =
// nada. A diferencia de los otros dos (que miden avance acumulado), esto es
// un mapa de calor de lo que está pasando AHORA MISMO.
export const ACTIVITY_TIER = {
  caliente: { color: '#dc2626', label: 'Muy activo',    hint: '5+ fotos en los últimos 30 min' },
  tibia:    { color: '#f59e0b', label: 'Activo',        hint: 'con fotos en los últimos 30 min' },
  fria:     { color: '#d1d5db', label: 'Sin actividad', hint: 'nada en los últimos 30 min' },
}

export function activityTier(place) {
  if (!place.recentUploads) return 'fria'
  if (place.recentUploads >= 5) return 'caliente'
  return 'tibia'
}

// --- Agrupación por localidad ----------------------------------------------

// Al alejar, 159 círculos son ruido. Las localidades son la división que ya usa
// la Registraduría y con la que se planea en campo, así que agrupar por ellas
// dice algo; agrupar por cercanía en pantalla, no.
export function groupByLocality(places) {
  return groupPlaces(places, (place) => cleanLocality(place.locality) || place.municipality || 'Sin localidad')
}

// Un nivel más arriba (punto 83, n.º 6): con puestos en varios municipios, al alejar más, una burbuja por municipio
export function groupByMunicipality(places) {
  return groupPlaces(places, (place) => (place.municipality ? cleanLocality(place.municipality) : 'Sin municipio'))
}

function groupPlaces(places, nameOf) {
  const groups = new Map()
  for (const place of places) {
    const name = nameOf(place)
    let group = groups.get(name)
    if (!group) {
      group = { name, count: 0, places: 0, latSum: 0, lngSum: 0 }
      groups.set(name, group)
    }
    group.count += place.count
    group.places += 1
    // Centroide ponderado: la burbuja se para donde está la gente, no en el
    // centro geométrico de los puestos.
    group.latSum += place.lat * place.count
    group.lngSum += place.lng * place.count
    // Sin gente (ej. con un filtro) se usa el centro de los puestos
    group.plainLat = (group.plainLat ?? 0) + place.lat
    group.plainLng = (group.plainLng ?? 0) + place.lng
  }

  return [...groups.values()]
    .map((g) => ({
      name: g.name,
      count: g.count,
      places: g.places,
      lat: g.count ? g.latSum / g.count : g.plainLat / g.places,
      lng: g.count ? g.lngSum / g.count : g.plainLng / g.places,
    }))
    .sort((a, b) => b.count - a.count)
}

// "LOCALIDAD NO.1 SUR OCCIDENTE" -> "Suroccidente". Los nombres vienen del DBF en
// mayúsculas, con una numeración que no aporta nada en una etiqueta del mapa y,
// en un caso, cortados: el campo del DBF tiene 30 caracteres y "NORTE CENTRO
// HISTORICO" no cabe. Se completa aquí porque "Norte Centro Hi" se lee como un error.
const TRUNCATED = { 'NORTE CENTRO HI': 'Norte Centro Histórico', 'NORTE CENTRO HISTORICO': 'Norte Centro Histórico' }

export function cleanLocality(raw) {
  if (!raw) return ''
  const text = String(raw)
    // «LOCALIDAD NO. 5 …», pero sin comerse el «NO» de «LOCALIDAD NORTE…»
    .replace(/LOCALIDAD\s*(NO\.?(?![A-Z]))?\s*\d*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return String(raw).trim()
  if (TRUNCATED[text.toUpperCase()]) return TRUNCATED[text.toUpperCase()]

  return text
    .toLowerCase()
    .replace(/^sur (occidente|oriente)$/, (_, side) => 'sur' + side)
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}
