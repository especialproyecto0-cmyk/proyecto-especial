// Formato único de dirección colombiana ("CALLE 45B #23-10, APTO 301") y de
// celular ("3001234567"). Las mismas reglas están en el frontend
// (frontend-eve/src/utils/addressFormat.js), que arma la dirección por partes
// en los formularios; aquí se aplican al guardar — también a lo que llega por
// Excel, que no se puede obligar a venir bien. Si se cambia una, cambiar la otra.
//
// Nunca se pierde información: lo que no se reconoce como dirección
// (ej. "MZ 4 LT 12", "CL 17 KR 8 ESQ") o como celular (ej. dos números con
// "/") se guarda tal como venía, solo en mayúsculas y sin espacios de más.

import { clip, PERSON_PHONE_MAX } from './text-limits.js';

const VIAS: Array<[RegExp, string]> = [
  [/^(?:CALLE|CLL|CL|CALE)\.?(?=[\s\d]|$)/, 'CALLE'],
  [
    /^(?:CARRERA|CARERA|CARR|KRA|KR|CRA|CR)\.?(?=[\s\d]|$)|^K(?=\s*\d)/,
    'CARRERA',
  ],
  [/^(?:DIAGONAL|DIAG|DG)\.?(?=[\s\d]|$)/, 'DIAGONAL'],
  [/^(?:TRANSVERSAL|TRANSV|TRANS|TV|TR)\.?(?=[\s\d]|$)/, 'TRANSVERSAL'],
  [/^(?:AVENIDA|AVDA|AV)\.?(?=[\s\d]|$)/, 'AVENIDA'],
  [/^(?:CIRCULAR|CIRC)\.?(?=[\s\d]|$)/, 'CIRCULAR'],
  [/^(?:AUTOPISTA|AUTOP)\.?(?=[\s\d]|$)/, 'AUTOPISTA'],
];
const NAMED_VIAS = new Set(['AVENIDA', 'AUTOPISTA']);

const PIECE = String.raw`\d+(?:\s?-?[A-MO-Z](?![A-Z]))?(?:\s?BIS)?(?:\s?[A-MO-Z](?![A-Z]))?(?:\s(?:SUR|ESTE|NORTE|OESTE)\b)?`;
const PLATE = String.raw`\d+(?:\s?[A-Z](?![A-Z0-9]))?`;
const SEP = String.raw`\s*-?\s*(?:#|NO\.?(?=\s*\d)|NRO\.?|NUM\.?|NUMERO|N(?=\s*\d))?\s*`;
const NUMBERED = new RegExp(
  `^(${PIECE})${SEP}(${PIECE})\\s*(?:-|\\s)\\s*(${PLATE})(?![0-9])(.*)$`,
);
const NAMED = new RegExp(
  `^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 ]*?)\\s*(?:#|NO\\.?|NRO\\.?)\\s*(${PIECE})\\s*(?:-|\\s)\\s*(${PLATE})(?![0-9])(.*)$`,
);
// Sin placa, una esquina: «CALLE 68 #72» (punto 70). Solo si no encaja con placa, y sin partir un número en dos
// («CALLE 68» no es «CALLE 6 #8»). El () vacío es el lugar de la placa.
const CORNER = new RegExp(
  `^(${PIECE})(?![0-9])${SEP}(${PIECE})(?![0-9])()(.*)$`,
);
const NAMED_CORNER = new RegExp(
  `^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 ]*?)\\s*(?:#|NO\\.?|NRO\\.?)\\s*(${PIECE})(?![0-9])()(.*)$`,
);

const squeeze = (s: unknown) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

function normalizePiece(raw: string): string {
  return squeeze(raw.replace(/-/g, ' '))
    .replace(/(\d)\s+([A-Z])(?![A-Z])/g, '$1$2')
    .replace(/([0-9A-Z])BIS\b/g, '$1 BIS');
}

const cleanComplement = (raw: string) =>
  squeeze(raw)
    .replace(/^[\s,.;:-]+/, '')
    .trim();

export interface AddressParts {
  via: string;
  n1: string;
  n2: string;
  n3: string;
  complement: string;
}

// Hasta dónde se intenta leer una dirección. Las expresiones de arriba prueban muchas formas de partir los números:
// con un texto muy largo (ej. miles de dígitos seguidos) tardaban con el cuadrado del largo, y eso pasa al guardar y
// cada vez que se relee (hallazgos n.º 161 y 167). Una dirección de verdad, con su complemento, cabe de sobra; lo más
// largo se guarda tal como venía, igual que lo que no se reconoce. Mismo tope en frontend-eve/src/utils/addressFormat.js.
export const ADDRESS_PARSE_MAX = 200;

export function parseAddress(raw: unknown): AddressParts | null {
  const s = squeeze(raw).replace(/N[°º]\s*/g, '# ');
  if (s.length > ADDRESS_PARSE_MAX) return null;
  for (const [pattern, via] of VIAS) {
    const m = s.match(pattern);
    if (!m) continue;
    const rest = s.slice(m[0].length).trim();
    const parts =
      rest.match(NUMBERED) ??
      (NAMED_VIAS.has(via) ? rest.match(NAMED) : null) ??
      rest.match(CORNER) ??
      (NAMED_VIAS.has(via) ? rest.match(NAMED_CORNER) : null);
    if (!parts) return null;
    return {
      via,
      n1: normalizePiece(parts[1]),
      n2: normalizePiece(parts[2]),
      n3: normalizePiece(parts[3] ?? '').replace(/\s/g, ''),
      complement: cleanComplement(parts[4]),
    };
  }
  return null;
}

export function formatAddress(p: AddressParts): string {
  // Sin placa: «CALLE 68 #72» (una esquina)
  const base = `${p.via} ${p.n1} #${p.n2}${p.n3 ? `-${p.n3}` : ''}`;
  return p.complement ? `${base}, ${p.complement}` : base;
}

// Para guardar: en el formato único si se reconoce; si no, como venía (en
// mayúsculas). undefined si viene vacía — igual que normalizeUpper.
export function cleanAddress(value?: string | null): string | undefined {
  const text = squeeze(value);
  if (!text) return undefined;
  // Lo que pase del tope no se lee ni se guarda entero (tanda A2, n.º 175)
  if (text.length > ADDRESS_PARSE_MAX) return clip(text, ADDRESS_PARSE_MAX);
  const parts = parseAddress(text);
  return parts ? formatAddress(parts) : text;
}

// Quita espacios, puntos, guiones, paréntesis y el +57. Si trae otra cosa,
// se deja como venía. undefined si viene vacío.
export function cleanPhone(value?: string | number | null): string | undefined {
  const s = String(value ?? '').trim();
  if (!s) return undefined;
  const compact = s.replace(/[\s.\-()]/g, '');
  if (!/^\+?\d+$/.test(compact)) return clip(s, PERSON_PHONE_MAX);
  const digits = compact.replace(/^\+/, '');
  return clip(digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits, PERSON_PHONE_MAX);
}
