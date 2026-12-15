import { clip, PERSON_CITY_MAX } from './text-limits.js';
import { COLOMBIA_DEPARTMENTS, COLOMBIA_MUNICIPALITIES } from './colombia-municipalities.js';

// La ciudad de una persona: el nombre oficial de la lista de municipios (ver
// colombia-municipalities.ts), sin importar tildes, mayúsculas ni variantes
// comunes ("Bogota D.C.", "B/QUILLA", "Cartagena", "Soledad, Atlántico").
// Lo que no se reconoce se guarda igual, en mayúsculas, para no perder el
// dato (ej. algo guardado sin señal con una versión vieja de la app, o una
// carga por Excel), y aparece en Super Admin › Barrios y ciudades › Ciudades
// (CitiesService.review). Solo el Super Admin agrega ciudades a la lista
// (las «agregadas», ver loadAddedMunicipalities). Las pantallas no dejan
// escoger una que no esté (frontend utils/municipalities.js, que tiene esta
// misma lógica).

// Sin tildes, en mayúsculas, solo letras y números separados por un espacio
export function municipalityKey(text: unknown): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const BY_KEY = new Map(COLOMBIA_MUNICIPALITIES.map((name) => [municipalityKey(name), name]));
const OFFICIAL = new Set(COLOMBIA_MUNICIPALITIES);
const DEPARTMENT_KEYS = COLOMBIA_DEPARTMENTS.map(municipalityKey);

// Las que agregó el Super Admin (un municipio nuevo, o un lugar que no está en
// la lista oficial): cuentan igual que las de la lista. Las carga y las tiene
// al día CitiesService (cada réplica, cada minuto).
const ADDED_BY_KEY = new Map<string, string>();
const ADDED = new Set<string>();

export function loadAddedMunicipalities(names: readonly string[]): void {
  ADDED_BY_KEY.clear();
  ADDED.clear();
  for (const name of names) {
    ADDED_BY_KEY.set(municipalityKey(name), name);
    ADDED.add(name);
  }
}

export function addedMunicipalities(): string[] {
  return [...ADDED].sort((a, b) => a.localeCompare(b, 'es'));
}

// Nombres de uso común que no son el de la lista
const ALIASES = new Map<string, string>(
  [
    ['BOGOTA D C', 'BOGOTÁ'],
    ['SANTAFE DE BOGOTA', 'BOGOTÁ'],
    ['SANTA FE DE BOGOTA', 'BOGOTÁ'],
    ['B QUILLA', 'BARRANQUILLA'],
    ['BQUILLA', 'BARRANQUILLA'],
    ['BARRANQ', 'BARRANQUILLA'],
    ['CARTAGENA', 'CARTAGENA DE INDIAS'],
    ['C GENA', 'CARTAGENA DE INDIAS'],
    ['CTGENA', 'CARTAGENA DE INDIAS'],
    ['SANTIAGO DE CALI', 'CALI'],
    ['SAN JOSE DE CUCUTA', 'CÚCUTA'],
    ['MOMPOX', 'MOMPÓS'],
    ['SANTA CRUZ DE MOMPOX', 'MOMPÓS'],
    ['SANTIAGO DE TOLU', 'TOLÚ'],
    ['SAN ANDRES ISLA', 'SAN ANDRÉS'],
    ['SAN ANDRES ISLAS', 'SAN ANDRÉS'],
    ['SAN ANDRES DE TUMACO', 'TUMACO'],
  ].map(([alias, name]) => [municipalityKey(alias), name]),
);

// Hasta dónde se prueban las formas de leer una ciudad (el nombre oficial más largo, con su departamento, no llega a 60)
const CITY_READ_MAX = 100;

// Formas de leer lo escrito, de la más literal a la más libre
function readings(text: string): string[] {
  const key = municipalityKey(text);
  // Ninguna ciudad se llama así de largo: sin las lecturas de abajo, que con un texto largo armado a propósito tardaban
  // con el cuadrado del largo al guardar y cada vez que se relee (hallazgo n.º 168)
  if (key.length > CITY_READ_MAX) return [key];
  // Lo de antes de una coma, un guion o un paréntesis ("SOLEDAD, ATLÁNTICO")
  const head = municipalityKey(text.split(/[,(–-]/)[0]);
  const out = [key, head];
  for (const k of [key, head]) {
    // Abreviaturas al comienzo
    out.push(k.replace(/^PTO /, 'PUERTO ').replace(/^STA /, 'SANTA ').replace(/^STO /, 'SANTO ').replace(/^SN /, 'SAN '));
    // Sin «D.C.», «D.E.», «D.T. y C.», «Distrito Capital»… al final
    out.push(k.replace(/ (D( [A-Z])+|DC|DE|DT|DISTRITO( [A-Z]+)*)$/, ''));
    // Sin el departamento al final ("SOLEDAD ATLANTICO")
    for (const d of DEPARTMENT_KEYS) if (k.endsWith(` ${d}`)) out.push(k.slice(0, -d.length - 1));
  }
  return out;
}

// El nombre oficial, o undefined si no se reconoce (o está vacío)
export function officialMunicipality(text: unknown): string | undefined {
  if (text === null || text === undefined) return undefined;
  // Tal cual primero: CHIMA (Santander) y CHIMÁ (Córdoba) solo se distinguen por la tilde
  const exact = String(text).trim().toUpperCase().replace(/\s+/g, ' ');
  if (OFFICIAL.has(exact) || ADDED.has(exact)) return exact;
  for (const k of readings(String(text))) {
    if (!k) continue;
    const hit = BY_KEY.get(k) ?? ALIASES.get(k) ?? ADDED_BY_KEY.get(k);
    if (hit) return hit;
  }
  return undefined;
}

export function isOfficialMunicipality(name: string | null | undefined): boolean {
  return !!name && (OFFICIAL.has(name) || ADDED.has(name));
}

// Lo que se guarda: el nombre oficial, o lo escrito (en mayúsculas) si no se reconoce
export function municipalityValue(text: unknown): string | undefined {
  const raw = String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!raw) return undefined;
  return officialMunicipality(raw) ?? clip(raw.toUpperCase(), PERSON_CITY_MAX);
}

// Cuántas letras cambian de una a otra (se rinde pasado `max`)
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

// La ciudad oficial más parecida a lo escrito (para «¿Quisiste decir…?»):
// hasta 2 letras de diferencia (1 en nombres de 5 letras o menos)
export function suggestMunicipality(text: unknown): string | undefined {
  const official = officialMunicipality(text);
  if (official) return official;
  const key = municipalityKey(text);
  if (key.length < 3) return undefined;
  const max = key.length <= 5 ? 1 : 2;
  let best: string | undefined;
  let bestDistance = max + 1;
  for (const [k, name] of [...BY_KEY, ...ADDED_BY_KEY]) {
    const d = distance(k, key, max);
    if (d < bestDistance) {
      best = name;
      bestDistance = d;
    }
  }
  return best;
}

// Lo que decidió quien sube un Excel para cada ciudad que no es de la lista
// (en la revisión antes de subir: la más parecida, otra de la lista o sin
// ciudad). Llega como { "<llave de lo escrito>": "BARRANQUILLA" | null }; lo
// que no sea una ciudad de la lista se ignora.
export function parseCityChoices(input: unknown): Map<string, string | null> {
  let raw: unknown = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return new Map();
    }
  }
  const out = new Map<string, string | null>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [text, choice] of Object.entries(raw as Record<string, unknown>).slice(0, 5000)) {
    const key = municipalityKey(text);
    if (!key) continue;
    if (choice === null) out.set(key, null);
    else if (typeof choice === 'string' && isOfficialMunicipality(choice)) out.set(key, choice);
  }
  return out;
}

// La ciudad de una fila del Excel con esa decisión: si no es de la lista y se
// decidió algo, lo decidido (sin ciudad: undefined); si no, lo escrito
export function chosenMunicipality(text: string | undefined, choices: ReadonlyMap<string, string | null>): string | undefined {
  if (!text || officialMunicipality(text)) return text;
  const key = municipalityKey(text);
  return choices.has(key) ? (choices.get(key) ?? undefined) : text;
}
