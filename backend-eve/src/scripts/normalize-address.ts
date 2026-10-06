// Convierte direcciones colombianas como vienen en divipol.DBF ("KR 31 #64-55",
// "CLL 57 No 30-23", "CL 70 B #27-36", "CL 17 KR 8 ESQ") a una forma que Nominatim
// entiende: "Carrera 31 64-55", "Calle 70B 27-36", "Calle 17 con Carrera 8".
// Todo lo que sobra después del número (ESQ, barrio, "BLOQUE 1") se descarta.

const VIA_TYPES: Array<[RegExp, string]> = [
  [/^(KR|KRA|CRA|CR|CARR|CARRERA|CARERA)\b\.?\s*/i, 'Carrera'],
  [/^(CL|CLL|CALLE|CALE)\b\.?\s*/i, 'Calle'],
  [/^(DG|DIAG|DIAGONAL)\b\.?\s*/i, 'Diagonal'],
  [/^(TV|TRANSV|TRANSVERSAL)\b\.?\s*/i, 'Transversal'],
  [/^(AV|AVDA|AVENIDA)\b\.?\s*/i, 'Avenida'],
];

// "70", "70B", "70 B", "25-B", "53-D-" -> "70B"; "7A BIS" -> "7A Bis". Se excluye la N para no confundirla con "No".
const VIA_ID = /^(\d+)(?:\s*-?\s*([A-MO-Z]))?(?:\s*(BIS))?(?=[\s#-]|$)\s*-?\s*/i;
const VIA_NAME = /^(.+?)\s+(?=#|N°|NRO\b|NO\b|N\b)/i;
const DIRECTION = /^(SUR|NORTE|ESTE|OESTE)\b\.?\s*/i;
const SEPARATOR = /^(#|N°|NRO\.?|NO\.?|N)\s*/i;
// "64-55", "2E-11", "51B - 37", "28 87", "2 sur 05", "39"
const NUMBER = /^(\d+)(?:\s*-?\s*([A-MO-Z]))?(?=[\s-]|$)\s*(SUR|NORTE)?\s*-?\s*(\d+)?/i;

const title = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();

function parseVia(text: string): { via: string; rest: string } | null {
  for (const [pattern, via] of VIA_TYPES) {
    if (pattern.test(text)) return { via, rest: text.replace(pattern, '') };
  }
  return null;
}

// Devuelve "Calle 70B" / "Carrera 5 Sur" / "Avenida MURILLO" y lo que queda de la dirección
function parseViaWithId(text: string): { street: string; rest: string } | null {
  const parsed = parseVia(text);
  if (!parsed) return null;
  const { via } = parsed;
  let { rest } = parsed;

  let id: string;
  const numeric = rest.match(VIA_ID);
  if (numeric) {
    id = numeric[1] + (numeric[2] ?? '').toUpperCase() + (numeric[3] ? ' Bis' : '');
    rest = rest.slice(numeric[0].length);
  } else {
    const named = rest.match(VIA_NAME);
    id = named ? named[1] : rest;
    rest = named ? rest.slice(named[0].length) : '';
  }

  const direction = rest.match(DIRECTION);
  if (direction) {
    id += ' ' + title(direction[1]);
    rest = rest.slice(direction[0].length);
  }

  return { street: `${via} ${id}`.trim(), rest };
}

export function normalizeAddress(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  const main = parseViaWithId(clean);
  if (!main) return clean;

  // "CL 17 KR 8 ESQ" -> intersección
  const cross = parseViaWithId(main.rest);
  if (cross) return `${main.street} con ${cross.street}`;

  const afterSeparator = main.rest.replace(SEPARATOR, '');
  const number = afterSeparator.match(NUMBER);
  if (!number) return main.street;

  const [, first, letter, direction, second] = number;
  const formatted =
    first + (letter ?? '').toUpperCase() + (direction ? ' ' + title(direction) : '') + (second ? '-' + second : '');
  return `${main.street} ${formatted}`;
}

// "Calle 70B 27-36" -> "Calle 70B"; "Calle 17 con Carrera 8" -> "Calle 17"
export function streetOnly(normalized: string): string {
  return normalized.split(' con ')[0].match(/^\S+ \S+(?: (?:Sur|Norte|Este|Oeste))?/)?.[0] ?? normalized;
}
