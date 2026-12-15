// Formato único de dirección colombiana y de celular para todo lo que se
// digita a mano (Cargas → Manual, Editar desde la ficha, correcciones del
// Pedagogo): "CALLE 45B #23-10, APTO 301" y "3001234567". Las mismas reglas
// están en el servidor (backend-eve/src/shared/address-format.ts), que además
// las aplica a lo que llega por Excel — si se cambia una, cambiar la otra.

export const VIA_OPTIONS = [
  ['CALLE', 'Calle'],
  ['CARRERA', 'Carrera'],
  ['DIAGONAL', 'Diagonal'],
  ['TRANSVERSAL', 'Transversal'],
  ['AVENIDA', 'Avenida'],
  ['CIRCULAR', 'Circular'],
  ['AUTOPISTA', 'Autopista'],
]
export const OTHER = 'OTRA'

// Las abreviaturas de siempre (CL, KR, CRA, DG, TV, AV…). "K" sola solo si
// le sigue un número ("K 45"), para no confundirla con otra palabra.
const VIAS = [
  [/^(?:CALLE|CLL|CL|CALE)\.?(?=[\s\d]|$)/, 'CALLE'],
  [/^(?:CARRERA|CARERA|CARR|KRA|KR|CRA|CR)\.?(?=[\s\d]|$)|^K(?=\s*\d)/, 'CARRERA'],
  [/^(?:DIAGONAL|DIAG|DG)\.?(?=[\s\d]|$)/, 'DIAGONAL'],
  [/^(?:TRANSVERSAL|TRANSV|TRANS|TV|TR)\.?(?=[\s\d]|$)/, 'TRANSVERSAL'],
  [/^(?:AVENIDA|AVDA|AV)\.?(?=[\s\d]|$)/, 'AVENIDA'],
  [/^(?:CIRCULAR|CIRC)\.?(?=[\s\d]|$)/, 'CIRCULAR'],
  [/^(?:AUTOPISTA|AUTOP)\.?(?=[\s\d]|$)/, 'AUTOPISTA'],
]
// Vías que pueden tener nombre en vez de número ("AVENIDA CIRCUNVALAR #45-10").
const NAMED_VIAS = new Set(['AVENIDA', 'AUTOPISTA'])

// Un número de vía: 45, 45B, 7A BIS, 7A BIS B, 12 SUR. Sin la letra N, que
// casi siempre es "N°" (número) y no parte de la dirección.
const PIECE = String.raw`\d+(?:\s?-?[A-MO-Z](?![A-Z]))?(?:\s?BIS)?(?:\s?[A-MO-Z](?![A-Z]))?(?:\s(?:SUR|ESTE|NORTE|OESTE)\b)?`
const PLATE = String.raw`\d+(?:\s?[A-Z](?![A-Z0-9]))?`
const SEP = String.raw`\s*-?\s*(?:#|NO\.?(?=\s*\d)|NRO\.?|NUM\.?|NUMERO|N(?=\s*\d))?\s*`
const NUMBERED = new RegExp(`^(${PIECE})${SEP}(${PIECE})\\s*(?:-|\\s)\\s*(${PLATE})(?![0-9])(.*)$`)
const NAMED = new RegExp(`^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 ]*?)\\s*(?:#|NO\\.?|NRO\\.?)\\s*(${PIECE})\\s*(?:-|\\s)\\s*(${PLATE})(?![0-9])(.*)$`)
// Sin placa, una esquina: «CALLE 68 #72» (punto 70). Solo si no encaja con placa, y sin partir un número en dos
// («CALLE 68» no es «CALLE 6 #8»). El () vacío es el lugar de la placa.
const CORNER = new RegExp(`^(${PIECE})(?![0-9])${SEP}(${PIECE})(?![0-9])()(.*)$`)
const NAMED_CORNER = new RegExp(`^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 ]*?)\\s*(?:#|NO\\.?|NRO\\.?)\\s*(${PIECE})(?![0-9])()(.*)$`)

const squeeze = (s) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

// "45 b" → "45B", "7abis" → "7A BIS", "12   sur" → "12 SUR".
export function normalizePiece(raw) {
  return squeeze(String(raw ?? '').replace(/-/g, ' '))
    .replace(/(\d)\s+([A-Z])(?![A-Z])/g, '$1$2')
    .replace(/([0-9A-Z])BIS\b/g, '$1 BIS')
}

// La placa va pegada: "10 a" → "10A". Un guion no se quita: "10-20" no es una placa.
const normalizePlate = (raw) => squeeze(raw).replace(/\s/g, '')

const cleanComplement = (raw) =>
  squeeze(raw)
    .replace(/^[\s,.;:-]+/, '')
    .trim()

// Hasta dónde se intenta leer una dirección: con un texto muy largo las expresiones de arriba tardaban con el
// cuadrado del largo y la pantalla se quedaba pegada (hallazgos n.º 161 y 167). Mismo tope en el servidor
// (backend-eve/src/shared/address-format.ts).
export const ADDRESS_PARSE_MAX = 200

// De un texto ("CL 45 # 23-10 apto 301", "Kra 7a bis No 12-04") a sus partes;
// null si no se reconoce (ej. "MZ 4 LT 12", "CL 17 KR 8 ESQ").
export function parseAddress(raw) {
  const s = squeeze(raw).replace(/N[°º]\s*/g, '# ')
  if (s.length > ADDRESS_PARSE_MAX) return null
  for (const [pattern, via] of VIAS) {
    const m = s.match(pattern)
    if (!m) continue
    const rest = s.slice(m[0].length).trim()
    const named = NAMED_VIAS.has(via)
    const parts =
      rest.match(NUMBERED) ?? (named ? rest.match(NAMED) : null) ?? rest.match(CORNER) ?? (named ? rest.match(NAMED_CORNER) : null)
    if (!parts) return null
    return {
      via,
      n1: normalizePiece(parts[1]),
      n2: normalizePiece(parts[2]),
      n3: normalizePlate(parts[3]),
      complement: cleanComplement(parts[4]),
    }
  }
  return null
}

// Sin placa: «CALLE 68 #72» (una esquina)
export function formatAddress({ via, n1, n2, n3, complement }) {
  const plate = normalizePlate(n3)
  const base = `${via} ${normalizePiece(n1)} #${normalizePiece(n2)}${plate ? `-${plate}` : ''}`
  const extra = cleanComplement(complement)
  return extra ? `${base}, ${extra}` : base
}

// ---- Lo que usa el campo "Dirección" por partes ----

export const EMPTY_PARTS = { mode: 'via', via: 'CALLE', n1: '', n2: '', n3: '', complement: '', other: '' }

// Para editar: la dirección guardada, separada en partes; si no se reconoce,
// queda como texto libre ("Otra") para no perder nada.
export function partsFromText(text) {
  if (!squeeze(text)) return { ...EMPTY_PARTS }
  const parsed = parseAddress(text)
  return parsed ? { ...EMPTY_PARTS, ...parsed } : { ...EMPTY_PARTS, mode: 'other', other: squeeze(text) }
}

const PIECE_ONLY = new RegExp(`^${PIECE}$`)
const PLATE_ONLY = /^\d+[A-Z]?$/

// Qué le falta o qué está mal (null = bien, o vacía: la dirección no es obligatoria).
export function addressProblem(parts) {
  if (parts.mode === 'other') return null
  const n1 = normalizePiece(parts.n1)
  const n2 = normalizePiece(parts.n2)
  const n3 = normalizePlate(parts.n3)
  if (!n1 && !n2 && !n3 && !squeeze(parts.complement)) return null
  // La placa (después del -) es opcional: una esquina, «CALLE 68 #72» (punto 70)
  const missing = [!n1 && 'el N° de la vía', !n2 && 'el número después del #'].filter(Boolean)
  if (missing.length) return `Falta ${missing.join(', ')}`
  if (!NAMED_VIAS.has(parts.via) && !PIECE_ONLY.test(n1)) return `«${n1}» no parece un N° de vía (ej. 45, 45B, 7A BIS, 12 SUR)`
  if (!PIECE_ONLY.test(n2)) return `«${n2}» no parece un número (ej. 23, 23A, 23 BIS)`
  if (n3 && !PLATE_ONLY.test(n3)) return `«${n3}» no parece un número de placa (ej. 10, 10A)`
  return null
}

// El texto que se guarda: '' si está vacía o incompleta (el problema lo dice addressProblem).
export function addressText(parts) {
  if (parts.mode === 'other') return squeeze(parts.other)
  if (addressProblem(parts) || !parts.n1.trim()) return ''
  return formatAddress(parts)
}

// ---- Celular ----

// Quita espacios, puntos, guiones, paréntesis y el +57. Si trae otra cosa
// (ej. dos números con "/"), se deja como venía.
export function cleanPhone(raw) {
  const s = String(raw ?? '').trim()
  const compact = s.replace(/[\s.\-()]/g, '')
  if (!/^\+?\d+$/.test(compact)) return s
  const digits = compact.replace(/^\+/, '')
  return digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
}

export const isCellphone = (digits) => /^3\d{9}$/.test(digits)

export function cellphoneProblem(raw) {
  if (!String(raw ?? '').trim()) return null
  return isCellphone(cleanPhone(raw)) ? null : 'El celular debe tener 10 números y empezar por 3 (ej. 3001234567)'
}
